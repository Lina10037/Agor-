-- =====================================================================
--  AGORÊ — Sistema de gestão para grêmios estudantis
--  Schema completo do Supabase (Postgres + RLS + funções + storage)
--
--  Como usar: Supabase > SQL Editor > New query > cole TUDO e clique Run.
--  Pode rodar de novo sem perder dados (o script é idempotente).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. TABELAS BASE
-- ---------------------------------------------------------------------
create table if not exists public.escolas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  codigo text not null unique check (codigo ~ '^[a-z0-9-]{3,40}$'),
  cidade text,
  responsavel text,
  telefone text,
  cor text default '#2f6fed',
  cota_mb int not null default 50,
  limite_aprovacao numeric(12,2) not null default 300,
  ativa boolean not null default true,
  created_at timestamptz not null default now()
);

-- Equipe da empresa Avaplix (administradores, técnicos, suporte, financeiro)
create table if not exists public.platform_admins (
  user_id uuid primary key,
  nome text,
  created_at timestamptz not null default now()
);
alter table public.platform_admins add column if not exists usuario text;
alter table public.platform_admins add column if not exists funcao text not null default 'admin';
alter table public.platform_admins add column if not exists permissoes text[] not null default '{escolas,acessar_escolas,suporte,cobranca,equipe}';
alter table public.platform_admins add column if not exists ativo boolean not null default true;

-- Planos que a Avaplix vende (espaço e quantidade de membros)
create table if not exists public.planos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cota_mb int not null,
  max_membros int not null,
  valor_mensal numeric(10,2) not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.planos (nome, cota_mb, max_membros, valor_mensal)
select * from (values ('Básico', 50, 30, 0::numeric), ('Plus', 150, 60, 29.90), ('Pro', 300, 150, 59.90)) v
where not exists (select 1 from public.planos);

alter table public.escolas add column if not exists responsavel_id uuid;
alter table public.escolas add column if not exists plano_id uuid references public.planos on delete set null;
alter table public.escolas add column if not exists max_membros int not null default 30;
alter table public.escolas add column if not exists valor_mensal numeric(10,2) not null default 0;
alter table public.escolas add column if not exists situacao_pagamento text not null default 'isento';
alter table public.escolas add column if not exists observacoes text;
alter table public.escolas drop constraint if exists escolas_codigo_reservado;
alter table public.escolas add constraint escolas_codigo_reservado check (codigo not in ('empresa','avaplix','admin'));

-- Técnico da Avaplix trabalhando dentro de uma escola
create table if not exists public.acesso_tecnico (
  user_id uuid primary key,
  escola_id uuid not null references public.escolas on delete cascade,
  motivo text,
  inicio timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. FUNÇÕES DE SEGURANÇA (usadas nas regras RLS)
-- ---------------------------------------------------------------------
-- Faz parte da equipe Avaplix (qualquer função)
create or replace function public.sou_superadm() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from platform_admins where user_id = auth.uid() and ativo);
end $$;

-- Permissão da equipe Avaplix: escolas, acessar_escolas, suporte, cobranca, equipe
create or replace function public.equipe_pode(p text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from platform_admins where user_id = auth.uid() and ativo and p = any(permissoes));
end $$;

-- Escola em que o técnico está trabalhando agora (modo técnico)
create or replace function public.escola_do_tecnico() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare r uuid;
begin
  select t.escola_id into r from acesso_tecnico t join platform_admins p on p.user_id = t.user_id
   where t.user_id = auth.uid() and p.ativo and 'acessar_escolas' = any(p.permissoes);
  return r;
end $$;

create or replace function public.minha_escola() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare r uuid;
begin
  select m.escola_id into r from membros m join escolas e on e.id = m.escola_id
   where m.id = auth.uid() and m.ativo and e.ativa;
  return coalesce(r, escola_do_tecnico());
end $$;

-- Responsável/ADM da escola — ou técnico da Avaplix em modo técnico
create or replace function public.sou_adm_escola() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from membros where id = auth.uid() and ativo and papel = 'adm_escola')
      or escola_do_tecnico() is not null;
end $$;

create or replace function public.meu_setor() returns text
language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  select c.setor into r from membros m join cargos c on c.id = m.cargo_id
   where m.id = auth.uid() and m.ativo;
  return r;
end $$;

-- Permissão do cargo. O cargo "substituto" (ex.: Vice) herda as permissões
-- do cargo titular (ex.: Presidente) enquanto o titular estiver marcado como ausente.
create or replace function public.tenho_perm(p text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from membros m join cargos c on c.id = m.cargo_id
              where m.id = auth.uid() and m.ativo and p = any(c.permissoes)) then
    return true;
  end if;
  return exists (
    select 1 from membros m
      join cargos c on c.id = m.cargo_id
      join cargos tit on tit.id = c.substitui
     where m.id = auth.uid() and m.ativo and p = any(tit.permissoes)
       and exists (select 1 from membros t where t.cargo_id = tit.id and t.ativo and t.ausente));
end $$;

-- Lista de permissões efetivas do usuário logado (usada pelo app para montar o menu)
create or replace function public.minhas_permissoes() returns text[]
language plpgsql stable security definer set search_path = public as $$
declare r text[];
begin
  select array(select distinct p from (
    select unnest(c.permissoes) p from membros m join cargos c on c.id = m.cargo_id
     where m.id = auth.uid() and m.ativo
    union
    select unnest(tit.permissoes) from membros m
      join cargos c on c.id = m.cargo_id join cargos tit on tit.id = c.substitui
     where m.id = auth.uid() and m.ativo
       and exists (select 1 from membros t where t.cargo_id = tit.id and t.ativo and t.ausente)) x) into r;
  return r;
end $$;

create or replace function public.posso_ver_sala(s uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (
    select 1 from salas sl
     where sl.id = s and sl.escola_id = minha_escola()
       and ( sl.tipo = 'geral'
          or (sl.tipo = 'setor' and sl.setor = meu_setor())
          or tenho_perm('ver_todas_salas')
          or sl.criado_por = auth.uid()
          or exists (select 1 from sala_membros sm where sm.sala_id = s and sm.membro_id = auth.uid())));
end $$;

-- ---------------------------------------------------------------------
-- 3. PESSOAS, CARGOS E SALAS
-- ---------------------------------------------------------------------
create table if not exists public.gestoes (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola() references public.escolas on delete cascade,
  nome text not null,
  inicio date not null default current_date,
  fim date,
  ativa boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.cargos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola() references public.escolas on delete cascade,
  nome text not null,
  setor text not null,
  ordem int not null default 100,
  titular boolean not null default true,
  substitui uuid references public.cargos on delete set null,
  permissoes text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.membros (
  id uuid primary key,                       -- = auth.users.id
  escola_id uuid not null references public.escolas on delete cascade,
  gestao_id uuid references public.gestoes on delete set null,
  cargo_id uuid references public.cargos on delete set null,
  nome text not null,
  usuario text not null,
  turma text,
  papel text not null default 'membro' check (papel in ('adm_escola','membro')),
  ativo boolean not null default true,
  ausente boolean not null default false,
  trocar_senha boolean not null default true,
  created_at timestamptz not null default now(),
  unique (escola_id, usuario)
);

create table if not exists public.salas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola() references public.escolas on delete cascade,
  nome text not null,
  tipo text not null check (tipo in ('setor','geral','evento')),
  setor text,
  descricao text,
  criado_por uuid default auth.uid(),
  arquivada boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.sala_membros (
  sala_id uuid references public.salas on delete cascade,
  membro_id uuid references public.membros on delete cascade,
  escola_id uuid not null default public.minha_escola(),
  primary key (sala_id, membro_id)
);

create table if not exists public.mensagens (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  sala_id uuid not null references public.salas on delete cascade,
  autor uuid not null default auth.uid() references public.membros on delete cascade,
  texto text not null check (length(texto) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists mensagens_sala_idx on public.mensagens (sala_id, created_at desc);

create table if not exists public.arquivos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  sala_id uuid not null references public.salas on delete cascade,
  privado_de uuid references public.membros on delete set null,  -- arquivo pessoal até transferir
  nome text not null,
  path text not null unique,
  tamanho bigint not null default 0,
  mime text,
  categoria text default 'geral',
  enviado_por uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.transferencias_arquivo (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null,
  arquivo_id uuid references public.arquivos on delete cascade,
  de_sala uuid, para_sala uuid, para_membro uuid,
  por uuid default auth.uid(),
  em timestamptz not null default now()
);

create table if not exists public.tarefas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  sala_id uuid not null references public.salas on delete cascade,
  titulo text not null,
  descricao text,
  responsavel uuid references public.membros on delete set null,
  prazo date,
  status text not null default 'a_fazer' check (status in ('a_fazer','fazendo','feito')),
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.registros (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  sala_id uuid not null references public.salas on delete cascade,
  tipo text not null,
  dados jsonb not null default '{}',
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists registros_idx on public.registros (sala_id, tipo, created_at desc);

-- ---------------------------------------------------------------------
-- 4. SECRETARIA E PRESIDÊNCIA
-- ---------------------------------------------------------------------
create table if not exists public.reunioes (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  titulo text not null,
  tipo text not null default 'reuniao' check (tipo in ('reuniao','assembleia','com_direcao')),
  data timestamptz not null,
  local text,
  pauta text,
  convocada_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.atas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  reuniao_id uuid references public.reunioes on delete set null,
  titulo text not null,
  texto text not null default '',
  presentes uuid[] not null default '{}',
  status text not null default 'rascunho' check (status in ('rascunho','aprovada')),
  versao int not null default 1,
  anterior uuid references public.atas on delete set null,
  aprovada_por uuid,
  aprovada_em timestamptz,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.avisos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  titulo text not null,
  texto text not null,
  fixado boolean not null default false,
  autor uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.demandas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  turma text,
  titulo text not null,
  descricao text,
  status text not null default 'recebida' check (status in ('recebida','em_analise','levada_direcao','resolvida','recusada')),
  resposta text,
  responsavel uuid references public.membros on delete set null,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 5. FINANCEIRO (o sistema NÃO recebe dinheiro: só registra)
-- ---------------------------------------------------------------------
create table if not exists public.lancamentos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  tipo text not null check (tipo in ('entrada','saida')),
  valor numeric(12,2) not null check (valor > 0),
  descricao text not null,
  categoria text default 'geral',
  data date not null default current_date,
  origem text not null default 'manual' check (origem in ('manual','pdv','doacao','compra','estorno')),
  ref_id uuid,
  nota_arquivo uuid references public.arquivos on delete set null,
  estornado boolean not null default false,
  estorno_de uuid references public.lancamentos,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists lanc_idx on public.lancamentos (escola_id, data desc);

create table if not exists public.produtos_pdv (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  nome text not null,
  preco numeric(10,2) not null check (preco >= 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.fechamentos_pdv (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null,
  evento text not null,
  total_sistema numeric(12,2) not null,
  total_contado numeric(12,2) not null,
  diferenca numeric(12,2) not null,
  qtd_vendas int not null,
  por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.vendas_pdv (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  evento text not null,
  itens jsonb not null default '[]',
  total numeric(12,2) not null check (total >= 0),
  forma text not null check (forma in ('dinheiro','pix')),
  confirmado boolean not null default false,
  fechamento_id uuid references public.fechamentos_pdv on delete set null,
  vendedor uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.campanhas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  nome text not null,
  descricao text,
  meta numeric(12,2),
  unidade text not null default 'R$',
  setor text,
  ativa boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.doacoes (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  campanha_id uuid references public.campanhas on delete set null,
  tipo text not null check (tipo in ('dinheiro','item')),
  valor numeric(12,2),
  item_desc text,
  quantidade numeric(12,2),
  doador text,
  anonimo boolean not null default false,
  confirmado boolean not null default false,
  registrado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.pix_config (
  escola_id uuid primary key references public.escolas on delete cascade,
  chave text, tipo text, nome_recebedor text, cidade text,
  pend_chave text, pend_tipo text, pend_nome text, pend_cidade text,
  pend_por uuid, pend_em timestamptz,
  aprovado_por uuid, aprovado_em timestamptz
);

-- ---------------------------------------------------------------------
-- 6. ALMOXARIFADO E REQUISIÇÕES
-- ---------------------------------------------------------------------
create table if not exists public.itens (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  nome text not null,
  categoria text not null default 'consumo' check (categoria in ('consumo','patrimonio')),
  unidade text not null default 'un',
  quantidade numeric(12,2) not null default 0,
  minimo numeric(12,2) not null default 0,
  local text,
  estado text not null default 'bom' check (estado in ('bom','gasto','quebrado')),
  created_at timestamptz not null default now()
);

create table if not exists public.movimentos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  item_id uuid not null references public.itens on delete cascade,
  tipo text not null check (tipo in ('entrada','saida','ajuste')),
  quantidade numeric(12,2) not null,
  motivo text,
  requisicao_id uuid,
  por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.emprestimos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  item_id uuid not null references public.itens on delete cascade,
  quantidade numeric(12,2) not null default 1,
  quem text not null,
  turma text,
  prazo timestamptz,
  devolvido_em timestamptz,
  registrado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.requisicoes (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  numero serial,
  tipo text not null check (tipo in ('material','compra')),
  setor text,
  titulo text not null,
  justificativa text,
  itens jsonb not null default '[]',   -- [{item_id, descricao, qtd, valor}]
  valor_total numeric(12,2) not null default 0,
  orcamento_arquivo uuid references public.arquivos on delete set null,
  status text not null default 'rascunho',
  solicitante uuid default auth.uid(),
  valor_pago numeric(12,2),
  created_at timestamptz not null default now()
);

create table if not exists public.aprovacoes (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null,
  requisicao_id uuid references public.requisicoes on delete cascade,
  etapa text not null,
  decisao text not null,
  comentario text,
  por uuid default auth.uid(),
  em timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 7. ESPORTES E EVENTOS
-- ---------------------------------------------------------------------
create table if not exists public.torneios (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  nome text not null,
  modalidade text not null,
  formato text not null default 'pontos' check (formato in ('pontos','mata_mata')),
  status text not null default 'inscricoes' check (status in ('inscricoes','andamento','encerrado')),
  created_at timestamptz not null default now()
);

create table if not exists public.times (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  torneio_id uuid not null references public.torneios on delete cascade,
  nome text not null,
  turma text,
  responsavel text
);

create table if not exists public.partidas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  torneio_id uuid not null references public.torneios on delete cascade,
  rodada int not null default 1,
  time_a uuid references public.times on delete cascade,
  time_b uuid references public.times on delete cascade,
  gols_a int, gols_b int,
  data timestamptz,
  local text,
  status text not null default 'agendada' check (status in ('agendada','ao_vivo','encerrada'))
);

create table if not exists public.eventos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  nome text not null,
  data timestamptz,
  local text,
  setor text,
  orcamento numeric(12,2),
  status text not null default 'planejando' check (status in ('planejando','confirmado','realizado','cancelado')),
  checklist jsonb not null default '[]',
  descricao text,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 8. SUPORTE E AUDITORIA
-- ---------------------------------------------------------------------
create table if not exists public.chamados (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  autor uuid default auth.uid(),
  assunto text not null,
  texto text not null,
  status text not null default 'aberto' check (status in ('aberto','respondido','fechado')),
  resposta text,
  created_at timestamptz not null default now()
);

alter table public.chamados add column if not exists tipo text not null default 'duvida';
alter table public.chamados add column if not exists prioridade text not null default 'normal';
alter table public.chamados add column if not exists atribuido_a uuid;
alter table public.chamados add column if not exists updated_at timestamptz not null default now();
alter table public.chamados drop constraint if exists chamados_status_check;
alter table public.chamados add constraint chamados_status_check check (status in ('aberto','em_atendimento','respondido','fechado'));

create table if not exists public.chamado_mensagens (
  id uuid primary key default gen_random_uuid(),
  chamado_id uuid not null references public.chamados on delete cascade,
  escola_id uuid not null,
  autor uuid default auth.uid(),
  da_equipe boolean not null default false,
  texto text not null check (length(texto) between 1 and 4000),
  created_at timestamptz not null default now()
);

-- Cobranças da Avaplix para as escolas (registro; o pagamento é feito fora do sistema)
create table if not exists public.cobrancas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null references public.escolas on delete cascade,
  descricao text not null,
  valor numeric(10,2) not null check (valor >= 0),
  vencimento date not null,
  status text not null default 'aberta' check (status in ('aberta','paga','cancelada')),
  pago_em date,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.log_acoes (
  id bigserial primary key,
  escola_id uuid,
  tabela text, operacao text, registro_id text,
  por uuid, em timestamptz not null default now()
);

-- Equipe antiga: preenche o usuário e o nome
update public.platform_admins p set usuario = split_part(u.email, '@', 1),
  nome = case when p.nome is null or p.nome = 'Empresa Agorê' then 'Administrador Avaplix' else p.nome end
from auth.users u where u.id = p.user_id and p.usuario is null;

-- Escolas antigas: o primeiro ADM vira o responsável oficial
update public.escolas e set responsavel_id = (
  select m.id from public.membros m where m.escola_id = e.id and m.papel = 'adm_escola' order by m.created_at limit 1)
where e.responsavel_id is null;

-- ---------------------------------------------------------------------
-- 9. SEMENTE: cargos e salas padrão de cada escola nova
-- ---------------------------------------------------------------------
create or replace function public.semear_escola() returns trigger
language plpgsql security definer set search_path = public as $$
declare pres uuid;
begin
  insert into cargos (escola_id, nome, setor, ordem, titular, permissoes) values
    (new.id, 'Presidente', 'presidencia', 1, true,
       '{ver_todas_salas,aprovar_presidencia,reunioes,demandas,avisos,eventos}')
    returning id into pres;
  insert into cargos (escola_id, nome, setor, ordem, titular, substitui, permissoes) values
    (new.id, 'Vice-Presidente', 'presidencia', 2, true, pres, '{ver_todas_salas,reunioes,demandas}'),
    (new.id, 'Secretário(a)-Geral', 'secretaria', 3, true, null, '{atas,aprovar_atas,avisos,reunioes}'),
    (new.id, '1º Secretário(a)', 'secretaria', 4, false, null, '{atas,avisos}'),
    (new.id, '2º Secretário(a)', 'secretaria', 5, false, null, '{atas,avisos}'),
    (new.id, 'Tesoureiro(a)-Geral', 'tesouraria', 6, true, null, '{caixa,aprovar_financeiro,pdv,almoxarifado,campanhas,pix}'),
    (new.id, '1º Tesoureiro(a)', 'tesouraria', 7, false, null, '{caixa,pdv,almoxarifado}'),
    (new.id, '2º Tesoureiro(a)', 'tesouraria', 8, false, null, '{caixa,pdv,almoxarifado}'),
    (new.id, 'Diretor(a) de Imprensa e Comunicação', 'imprensa', 10, true, null, '{avisos}'),
    (new.id, 'Diretor(a) de Cultura e Arte', 'cultura', 11, true, null, '{eventos,campanhas}'),
    (new.id, 'Diretor(a) de Esportes e Lazer', 'esportes', 12, true, null, '{esportes,almoxarifado}'),
    (new.id, 'Diretor(a) Social', 'social', 13, true, null, '{campanhas}'),
    (new.id, 'Diretor(a) de Meio Ambiente e Saúde', 'ambiente', 14, true, null, '{campanhas}'),
    (new.id, 'Diretor(a) de Eventos e Políticas Educacionais', 'eventos', 15, true, null, '{eventos,pdv}');

  insert into salas (escola_id, nome, tipo, setor, criado_por, descricao) values
    (new.id, 'Sala Geral', 'geral', null, null, 'Todos os membros do grêmio'),
    (new.id, 'Presidência', 'setor', 'presidencia', null, 'Presidente e Vice'),
    (new.id, 'Secretaria', 'setor', 'secretaria', null, 'Atas, ofícios e documentos'),
    (new.id, 'Tesouraria', 'setor', 'tesouraria', null, 'Caixa, notas e bens'),
    (new.id, 'Imprensa e Comunicação', 'setor', 'imprensa', null, 'Divulgação e redes'),
    (new.id, 'Cultura e Arte', 'setor', 'cultura', null, 'Mostras e oficinas'),
    (new.id, 'Esportes e Lazer', 'setor', 'esportes', null, 'Campeonatos e recreação'),
    (new.id, 'Social', 'setor', 'social', null, 'Campanhas e inclusão'),
    (new.id, 'Meio Ambiente e Saúde', 'setor', 'ambiente', null, 'Sustentabilidade e bem-estar'),
    (new.id, 'Eventos e Políticas Educacionais', 'setor', 'eventos', null, 'Festas e pautas pedagógicas');

  insert into pix_config (escola_id) values (new.id);
  insert into gestoes (escola_id, nome) values (new.id, 'Gestão ' || extract(year from now())::int);
  return new;
end $$;

drop trigger if exists escolas_semear on public.escolas;
create trigger escolas_semear after insert on public.escolas
  for each row execute function public.semear_escola();

-- Só o Super ADM muda código, cota e status da escola
create or replace function public.proteger_escola() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not (equipe_pode('escolas') or equipe_pode('cobranca')) and (new.codigo is distinct from old.codigo
     or new.cota_mb is distinct from old.cota_mb or new.ativa is distinct from old.ativa
     or new.max_membros is distinct from old.max_membros or new.plano_id is distinct from old.plano_id
     or new.valor_mensal is distinct from old.valor_mensal or new.situacao_pagamento is distinct from old.situacao_pagamento
     or new.responsavel_id is distinct from old.responsavel_id or new.responsavel is distinct from old.responsavel
     or new.observacoes is distinct from old.observacoes) then
    raise exception 'Só a Avaplix pode alterar plano, limites, cobrança, responsável ou status da escola';
  end if;
  return new;
end $$;
drop trigger if exists escolas_proteger on public.escolas;
create trigger escolas_proteger before update on public.escolas
  for each row execute function public.proteger_escola();

-- Só a Avaplix define quem é responsável (ADM) da escola
create or replace function public.proteger_membro() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if sou_superadm() then return new; end if;
  if new.papel is distinct from old.papel then
    raise exception 'Só a Avaplix pode definir o responsável da escola';
  end if;
  if old.id = (select responsavel_id from escolas where id = old.escola_id) and new.ativo is distinct from old.ativo then
    raise exception 'O responsável da escola só pode ser trocado pela Avaplix';
  end if;
  if new.escola_id is distinct from old.escola_id then raise exception 'Operação não permitida'; end if;
  return new;
end $$;
drop trigger if exists membros_proteger on public.membros;
create trigger membros_proteger before update on public.membros
  for each row execute function public.proteger_membro();

-- ---------------------------------------------------------------------
-- 10. GATILHOS DE REGRA DE NEGÓCIO
-- ---------------------------------------------------------------------
-- Atas aprovadas ficam travadas; só quem tem 'aprovar_atas' aprova
create or replace function public.regra_atas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'aprovada' then raise exception 'Ata aprovada não pode ser apagada'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'aprovada' then
    raise exception 'Ata aprovada está travada. Crie uma nova versão.';
  end if;
  if new.status = 'aprovada' then
    if not tenho_perm('aprovar_atas') then
      raise exception 'Somente o(a) Secretário(a)-Geral aprova atas';
    end if;
    new.aprovada_por := auth.uid();
    new.aprovada_em := now();
  end if;
  return new;
end $$;
drop trigger if exists atas_regra on public.atas;
create trigger atas_regra before insert or update or delete on public.atas
  for each row execute function public.regra_atas();

-- Movimento de estoque atualiza a quantidade do item
create or replace function public.aplicar_movimento() returns trigger
language plpgsql security definer set search_path = public as $$
declare q numeric;
begin
  select quantidade into q from itens where id = new.item_id for update;
  if new.tipo = 'entrada' then q := q + new.quantidade;
  elsif new.tipo = 'saida' then q := q - new.quantidade;
  else q := new.quantidade; end if;
  if q < 0 then raise exception 'Estoque insuficiente'; end if;
  update itens set quantidade = q where id = new.item_id;
  return new;
end $$;
drop trigger if exists movimentos_aplicar on public.movimentos;
create trigger movimentos_aplicar after insert on public.movimentos
  for each row execute function public.aplicar_movimento();

-- Nova requisição: status inicial, solicitante, setor e total
create or replace function public.nova_requisicao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.solicitante := auth.uid();
  new.setor := coalesce(new.setor, meu_setor());
  new.status := case new.tipo when 'material' then 'pendente_almox' else 'pendente_presidencia' end;
  new.valor_total := coalesce((select sum(coalesce((x->>'qtd')::numeric,0) * coalesce((x->>'valor')::numeric,0))
                                 from jsonb_array_elements(new.itens) x), 0);
  return new;
end $$;
drop trigger if exists requisicoes_nova on public.requisicoes;
create trigger requisicoes_nova before insert on public.requisicoes
  for each row execute function public.nova_requisicao();

-- Auditoria
create or replace function public.auditar() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into log_acoes (escola_id, tabela, operacao, registro_id, por)
  values ((r->>'escola_id')::uuid, tg_table_name, tg_op, r->>'id', auth.uid());
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['lancamentos','requisicoes','arquivos','atas','membros','itens','doacoes','vendas_pdv','cargos'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.auditar()', t || '_audit', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 11. FUNÇÕES (RPC) CHAMADAS PELO APP
-- ---------------------------------------------------------------------
-- Cria a conta de login direto no Supabase Auth (sem e-mail real, já confirmada).
-- O "e-mail" é interno: usuario@codigo-da-escola.agore.local
create or replace function public._criar_usuario_auth(p_email text, p_senha text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := gen_random_uuid();
begin
  if length(coalesce(p_senha,'')) < 6 then raise exception 'A senha precisa ter pelo menos 6 caracteres'; end if;
  if exists (select 1 from auth.users where email = p_email) then
    raise exception 'Este nome de usuário já existe nesta escola. Escolha outro.';
  end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', p_email,
    extensions.crypt(p_senha, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text,
    jsonb_build_object('sub', uid::text, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());
  return uid;
end $$;
revoke execute on function public._criar_usuario_auth(text, text) from public, anon, authenticated;

-- ADM da escola (ou a empresa) cria um membro com login e senha provisória
create or replace function public.criar_membro(p_escola uuid, p_nome text, p_usuario text, p_senha text,
  p_cargo uuid default null, p_papel text default 'membro', p_gestao uuid default null, p_turma text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare cod text; usr text := lower(trim(p_usuario)); uid uuid; lim int; qtd int;
begin
  if not (equipe_pode('escolas') or (sou_adm_escola() and p_escola = minha_escola())) then
    raise exception 'Sem permissão para criar membros nesta escola';
  end if;
  if p_papel not in ('membro','adm_escola') then raise exception 'Papel inválido'; end if;
  if p_papel = 'adm_escola' and not sou_superadm() then
    raise exception 'Só a Avaplix cria o responsável da escola';
  end if;
  select max_membros into lim from escolas where id = p_escola;
  select count(*) into qtd from membros where escola_id = p_escola and ativo;
  if qtd >= lim then
    raise exception 'Limite de % membros do plano atingido. Peça um plano maior à Avaplix pelo Suporte.', lim;
  end if;
  if usr !~ '^[a-z0-9._-]{3,40}$' then
    raise exception 'Usuário inválido: use 3 a 40 letras minúsculas, números, ponto ou traço';
  end if;
  select codigo into cod from escolas where id = p_escola;
  if cod is null then raise exception 'Escola não encontrada'; end if;
  if p_cargo is not null and not exists (select 1 from cargos where id = p_cargo and escola_id = p_escola) then
    raise exception 'Cargo inválido';
  end if;
  uid := _criar_usuario_auth(usr || '@' || cod || '.agore.local', p_senha);
  insert into membros (id, escola_id, nome, usuario, cargo_id, papel, gestao_id, turma)
  values (uid, p_escola, trim(p_nome), usr, p_cargo, p_papel,
          coalesce(p_gestao, (select id from gestoes where escola_id = p_escola and ativa order by created_at desc limit 1)),
          p_turma);
  if p_papel = 'adm_escola' then
    update escolas set responsavel_id = coalesce(responsavel_id, uid),
           responsavel = coalesce(responsavel, trim(p_nome)) where id = p_escola;
  end if;
  return uid;
end $$;

-- Cria o Super ADM (empresa). Só roda pelo SQL Editor do Supabase.
create or replace function public.criar_superadm(p_usuario text, p_senha text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  uid := _criar_usuario_auth(lower(trim(p_usuario)) || '@agore.local', p_senha);
  insert into platform_admins (user_id, nome, usuario, funcao) values (uid, 'Administrador Avaplix', lower(trim(p_usuario)), 'admin');
  return uid;
end $$;

-- Avaplix cadastra alguém da equipe (técnico, suporte, financeiro…)
create or replace function public.criar_membro_equipe(p_nome text, p_usuario text, p_senha text, p_funcao text, p_permissoes text[])
returns uuid language plpgsql security definer set search_path = public as $$
declare usr text := lower(trim(p_usuario)); uid uuid;
begin
  if not equipe_pode('equipe') then raise exception 'Só quem gerencia a equipe Avaplix pode fazer isso'; end if;
  if usr !~ '^[a-z0-9._-]{3,40}$' then raise exception 'Usuário inválido: use 3 a 40 letras minúsculas, números, ponto ou traço'; end if;
  uid := _criar_usuario_auth(usr || '@agore.local', p_senha);
  insert into platform_admins (user_id, nome, usuario, funcao, permissoes)
  values (uid, trim(p_nome), usr, p_funcao, coalesce(p_permissoes, '{}'));
  return uid;
end $$;

-- Técnico entra/sai de uma escola (fica registrado no histórico da escola)
create or replace function public.entrar_como_tecnico(p_escola uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not equipe_pode('acessar_escolas') then raise exception 'Você não tem permissão de acesso técnico'; end if;
  if coalesce(trim(p_motivo),'') = '' then raise exception 'Informe o motivo do acesso'; end if;
  insert into acesso_tecnico (user_id, escola_id, motivo) values (auth.uid(), p_escola, p_motivo)
  on conflict (user_id) do update set escola_id = excluded.escola_id, motivo = excluded.motivo, inicio = now();
  insert into log_acoes (escola_id, tabela, operacao, registro_id, por)
  values (p_escola, 'acesso_tecnico', 'ENTROU', left(p_motivo, 200), auth.uid());
end $$;

create or replace function public.sair_modo_tecnico() returns void
language plpgsql security definer set search_path = public as $$
declare esc uuid;
begin
  delete from acesso_tecnico where user_id = auth.uid() returning escola_id into esc;
  if esc is not null then
    insert into log_acoes (escola_id, tabela, operacao, registro_id, por) values (esc, 'acesso_tecnico', 'SAIU', null, auth.uid());
  end if;
end $$;

-- Avaplix troca o responsável da escola
create or replace function public.trocar_responsavel(p_escola uuid, p_novo uuid, p_desativar_antigo boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare antigo uuid; nome_novo text;
begin
  if not equipe_pode('escolas') then raise exception 'Sem permissão'; end if;
  select nome into nome_novo from membros where id = p_novo and escola_id = p_escola;
  if nome_novo is null then raise exception 'O novo responsável precisa ser membro desta escola'; end if;
  select responsavel_id into antigo from escolas where id = p_escola;
  update membros set papel = 'adm_escola', ativo = true where id = p_novo;
  if antigo is not null and antigo <> p_novo then
    update membros set papel = 'membro', ativo = case when p_desativar_antigo then false else ativo end where id = antigo;
  end if;
  update escolas set responsavel_id = p_novo, responsavel = nome_novo where id = p_escola;
  insert into log_acoes (escola_id, tabela, operacao, registro_id, por) values (p_escola, 'escolas', 'TROCA_RESPONSAVEL', p_novo::text, auth.uid());
end $$;

-- Aplica um plano à escola (cota, membros e valor)
create or replace function public.aplicar_plano(p_escola uuid, p_plano uuid) returns void
language plpgsql security definer set search_path = public as $$
declare pl planos;
begin
  if not (equipe_pode('cobranca') or equipe_pode('escolas')) then raise exception 'Sem permissão'; end if;
  select * into pl from planos where id = p_plano;
  if pl.id is null then raise exception 'Plano não encontrado'; end if;
  update escolas set plano_id = pl.id, cota_mb = pl.cota_mb, max_membros = pl.max_membros, valor_mensal = pl.valor_mensal
   where id = p_escola;
end $$;

-- Nova mensagem num chamado atualiza a situação dele
create or replace function public.mensagem_chamado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update chamados set status = case when new.da_equipe then 'respondido' else 'aberto' end, updated_at = now()
   where id = new.chamado_id and status <> 'fechado' or (id = new.chamado_id and not new.da_equipe);
  return new;
end $$;
drop trigger if exists chamado_mensagens_status on public.chamado_mensagens;
create trigger chamado_mensagens_status after insert on public.chamado_mensagens
  for each row execute function public.mensagem_chamado();

-- ADM da escola (ou Super ADM) define senha provisória de um membro
create or replace function public.redefinir_senha(p_uid uuid, p_senha text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare esc uuid;
begin
  if length(p_senha) < 6 then raise exception 'A senha precisa ter pelo menos 6 caracteres'; end if;
  if exists (select 1 from platform_admins where user_id = p_uid) then
    if not equipe_pode('equipe') then raise exception 'Sem permissão'; end if;
  else
    select escola_id into esc from membros where id = p_uid;
    if esc is null or not (equipe_pode('escolas') or (sou_adm_escola() and esc = minha_escola())) then
      raise exception 'Sem permissão';
    end if;
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_senha, extensions.gen_salt('bf')),
         updated_at = now() where id = p_uid;
  update membros set trocar_senha = true where id = p_uid;
end $$;

create or replace function public.senha_alterada() returns void
language plpgsql security definer set search_path = public as $$
begin update membros set trocar_senha = false where id = auth.uid(); end $$;

create or replace function public.definir_ausente(p boolean) returns void
language plpgsql security definer set search_path = public as $$
begin update membros set ausente = p where id = auth.uid(); end $$;

-- Encerra o mandato: desativa membros da gestão (o histórico fica com a escola)
create or replace function public.encerrar_gestao(p_gestao uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (sou_adm_escola() and exists (select 1 from gestoes where id = p_gestao and escola_id = minha_escola())) then
    raise exception 'Sem permissão';
  end if;
  update gestoes set ativa = false, fim = current_date where id = p_gestao;
  update membros set ativo = false where gestao_id = p_gestao and papel = 'membro';
end $$;

-- Transferir arquivo para outro setor e/ou para um colega
create or replace function public.transferir_arquivo(p_id uuid, p_sala uuid default null, p_para uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare a arquivos;
begin
  select * into a from arquivos where id = p_id;
  if a.id is null or not posso_ver_sala(a.sala_id) or (a.privado_de is not null and a.privado_de <> auth.uid()) then
    raise exception 'Arquivo não encontrado';
  end if;
  if p_sala is not null and not exists (select 1 from salas where id = p_sala and escola_id = a.escola_id) then
    raise exception 'Sala inválida';
  end if;
  if p_para is not null and not exists (select 1 from membros where id = p_para and escola_id = a.escola_id and ativo) then
    raise exception 'Membro inválido';
  end if;
  update arquivos set sala_id = coalesce(p_sala, sala_id), privado_de = p_para where id = p_id;
  insert into transferencias_arquivo (escola_id, arquivo_id, de_sala, para_sala, para_membro)
  values (a.escola_id, p_id, a.sala_id, coalesce(p_sala, a.sala_id), p_para);
end $$;

-- Requisições: aprovar / recusar conforme a etapa
create or replace function public.decidir_requisicao(p_id uuid, p_aprovar boolean, p_comentario text default null)
returns text language plpgsql security definer set search_path = public as $$
declare r requisicoes; novo text; lim numeric; x jsonb;
begin
  select * into r from requisicoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null then raise exception 'Requisição não encontrada'; end if;

  if r.status = 'pendente_almox' then
    if not tenho_perm('almoxarifado') then raise exception 'Só o almoxarifado decide esta etapa'; end if;
    if p_aprovar then
      for x in select * from jsonb_array_elements(r.itens) loop
        if x->>'item_id' is not null and x->>'item_id' <> '' then
          insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id)
          values (r.escola_id, (x->>'item_id')::uuid, 'saida', (x->>'qtd')::numeric, 'Requisição #' || r.numero, r.id);
        end if;
      end loop;
      novo := 'entregue';
    end if;
  elsif r.status = 'pendente_presidencia' then
    if not tenho_perm('aprovar_presidencia') then raise exception 'Só a Presidência decide esta etapa'; end if;
    novo := 'pendente_financeiro';
  elsif r.status = 'pendente_financeiro' then
    if not tenho_perm('aprovar_financeiro') then raise exception 'Só o(a) Tesoureiro(a)-Geral decide esta etapa'; end if;
    select limite_aprovacao into lim from escolas where id = r.escola_id;
    novo := case when r.valor_total > lim then 'pendente_escola' else 'aprovada' end;
  elsif r.status = 'pendente_escola' then
    if not sou_adm_escola() then raise exception 'Só o ADM da escola decide esta etapa'; end if;
    novo := 'aprovada';
  else
    raise exception 'Esta requisição não está aguardando aprovação';
  end if;

  if not p_aprovar then novo := 'recusada'; end if;
  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao, comentario)
  values (r.escola_id, r.id, r.status, case when p_aprovar then 'aprovada' else 'recusada' end, p_comentario);
  update requisicoes set status = novo where id = r.id;
  return novo;
end $$;

create or replace function public.cancelar_requisicao(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update requisicoes set status = 'cancelada'
   where id = p_id and solicitante = auth.uid() and status like 'pendente%';
  if not found then raise exception 'Não é possível cancelar'; end if;
end $$;

-- Compra aprovada → registra saída no caixa e entrada no almoxarifado
create or replace function public.registrar_compra(p_id uuid, p_valor numeric, p_nota uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare r requisicoes; x jsonb; novo_item uuid;
begin
  if not tenho_perm('caixa') then raise exception 'Só a Tesouraria registra compras'; end if;
  select * into r from requisicoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null or r.status <> 'aprovada' then raise exception 'A compra precisa estar aprovada'; end if;
  insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, ref_id, nota_arquivo)
  values (r.escola_id, 'saida', p_valor, 'Compra #' || r.numero || ' — ' || r.titulo, 'compras', 'compra', r.id, p_nota);
  for x in select * from jsonb_array_elements(r.itens) loop
    if x->>'item_id' is not null and x->>'item_id' <> '' then
      insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id)
      values (r.escola_id, (x->>'item_id')::uuid, 'entrada', (x->>'qtd')::numeric, 'Compra #' || r.numero, r.id);
    elsif coalesce(x->>'descricao','') <> '' then
      insert into itens (escola_id, nome, quantidade) values (r.escola_id, x->>'descricao', 0) returning id into novo_item;
      insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id)
      values (r.escola_id, novo_item, 'entrada', (x->>'qtd')::numeric, 'Compra #' || r.numero, r.id);
    end if;
  end loop;
  update requisicoes set status = 'comprada', valor_pago = p_valor where id = r.id;
end $$;

create or replace function public.estornar_lancamento(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare l lancamentos;
begin
  if not tenho_perm('caixa') then raise exception 'Sem permissão'; end if;
  select * into l from lancamentos where id = p_id and escola_id = minha_escola() for update;
  if l.id is null or l.estornado or l.origem = 'estorno' then raise exception 'Lançamento não pode ser estornado'; end if;
  if coalesce(trim(p_motivo),'') = '' then raise exception 'Informe o motivo'; end if;
  insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, estorno_de)
  values (l.escola_id, case l.tipo when 'entrada' then 'saida' else 'entrada' end, l.valor,
          'Estorno: ' || l.descricao || ' (' || p_motivo || ')', l.categoria, 'estorno', l.id);
  update lancamentos set estornado = true where id = l.id;
end $$;

create or replace function public.confirmar_doacao(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d doacoes; nome text;
begin
  if not tenho_perm('caixa') then raise exception 'Só a Tesouraria confirma doações'; end if;
  select * into d from doacoes where id = p_id and escola_id = minha_escola() for update;
  if d.id is null or d.confirmado then raise exception 'Doação inválida'; end if;
  update doacoes set confirmado = true where id = d.id;
  if d.tipo = 'dinheiro' and coalesce(d.valor,0) > 0 then
    select c.nome into nome from campanhas c where c.id = d.campanha_id;
    insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, ref_id)
    values (d.escola_id, 'entrada', d.valor,
            'Doação' || coalesce(' — ' || nome, '') || case when d.anonimo or d.doador is null then '' else ' (' || d.doador || ')' end,
            'doacoes', 'doacao', d.id);
  end if;
end $$;

create or replace function public.fechar_caixa_pdv(p_evento text, p_contado numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare esc uuid := minha_escola(); tot numeric; qtd int; fid uuid;
begin
  if not tenho_perm('pdv') then raise exception 'Sem permissão'; end if;
  select coalesce(sum(total),0), count(*) into tot, qtd from vendas_pdv
   where escola_id = esc and evento = p_evento and fechamento_id is null;
  if qtd = 0 then raise exception 'Nenhuma venda aberta neste evento'; end if;
  insert into fechamentos_pdv (escola_id, evento, total_sistema, total_contado, diferenca, qtd_vendas)
  values (esc, p_evento, tot, p_contado, p_contado - tot, qtd) returning id into fid;
  update vendas_pdv set fechamento_id = fid where escola_id = esc and evento = p_evento and fechamento_id is null;
  if p_contado > 0 then
    insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, ref_id)
    values (esc, 'entrada', p_contado, 'PDV — ' || p_evento || ' (' || qtd || ' vendas)', 'eventos', 'pdv', fid);
  end if;
  return fid;
end $$;

create or replace function public.propor_pix(p_chave text, p_tipo text, p_nome text, p_cidade text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not tenho_perm('pix') then raise exception 'Só o(a) Tesoureiro(a)-Geral cadastra a chave Pix'; end if;
  update pix_config set pend_chave = p_chave, pend_tipo = p_tipo, pend_nome = p_nome, pend_cidade = p_cidade,
         pend_por = auth.uid(), pend_em = now() where escola_id = minha_escola();
end $$;

create or replace function public.decidir_pix(p_aprovar boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not sou_adm_escola() then raise exception 'Só o ADM da escola aprova a chave Pix'; end if;
  if p_aprovar then
    update pix_config set chave = pend_chave, tipo = pend_tipo, nome_recebedor = pend_nome, cidade = pend_cidade,
           aprovado_por = auth.uid(), aprovado_em = now()
     where escola_id = minha_escola() and pend_chave is not null;
  end if;
  update pix_config set pend_chave = null, pend_tipo = null, pend_nome = null, pend_cidade = null, pend_por = null, pend_em = null
   where escola_id = minha_escola();
end $$;

-- ADM cria uma diretoria nova (ex.: Tecnologia) com sala própria
create or replace function public.criar_setor(p_setor text, p_nome text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not sou_adm_escola() then raise exception 'Só o ADM da escola cria diretorias'; end if;
  if p_setor !~ '^[a-z0-9_]{3,30}$' then raise exception 'Código do setor inválido'; end if;
  if exists (select 1 from salas where escola_id = minha_escola() and setor = p_setor) then
    raise exception 'Esse setor já existe';
  end if;
  insert into salas (escola_id, nome, tipo, setor, criado_por) values (minha_escola(), p_nome, 'setor', p_setor, null);
end $$;

-- Setores existentes na escola (código + nome da sala)
create or replace function public.setores_da_escola() returns table (setor text, nome text)
language sql stable security definer set search_path = public as $$
  select s.setor, s.nome from salas s where s.escola_id = minha_escola() and s.tipo = 'setor' order by s.nome;
$$;

-- Nomes de todas as salas da escola (para escolher o destino de uma transferência)
create or replace function public.salas_da_escola() returns table (id uuid, nome text, tipo text)
language sql stable security definer set search_path = public as $$
  select s.id, s.nome, s.tipo from salas s
   where s.escola_id = minha_escola() and not s.arquivada order by s.tipo, s.nome;
$$;

-- Uso de armazenamento da escola (para respeitar a cota)
create or replace function public.uso_escola() returns json
language plpgsql stable security definer set search_path = public as $$
declare esc uuid := minha_escola();
begin
  return json_build_object(
    'bytes', (select coalesce(sum(tamanho),0) from arquivos where escola_id = esc),
    'cota_mb', (select cota_mb from escolas where id = esc),
    'max_membros', (select max_membros from escolas where id = esc),
    'membros', (select count(*) from membros where escola_id = esc and ativo),
    'plano', (select p.nome from escolas e join planos p on p.id = e.plano_id where e.id = esc));
end $$;

-- Painel da empresa (Super ADM)
create or replace function public.painel_plataforma() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not sou_superadm() then raise exception 'Sem permissão'; end if;
  return json_build_object(
    'db_bytes', pg_database_size(current_database()),
    'arquivos_bytes', (select coalesce(sum(tamanho),0) from arquivos),
    'escolas', (select coalesce(json_agg(x order by x.nome), '[]'::json) from (
       select e.id, e.nome, e.codigo, e.cidade, e.ativa, e.cota_mb, e.max_membros, e.valor_mensal, e.situacao_pagamento,
              e.responsavel, e.responsavel_id, e.telefone, e.plano_id, e.observacoes,
              (select p.nome from planos p where p.id = e.plano_id) as plano,
              (select count(*) from membros m where m.escola_id = e.id and m.ativo) as membros,
              (select coalesce(sum(tamanho),0) from arquivos a where a.escola_id = e.id) as bytes,
              (select count(*) from mensagens g where g.escola_id = e.id) as mensagens,
              (select count(*) from chamados c where c.escola_id = e.id and c.status in ('aberto','em_atendimento')) as chamados,
              (select count(*) from cobrancas b where b.escola_id = e.id and b.status = 'aberta' and b.vencimento < current_date) as cobrancas_atrasadas
         from escolas e) x));
end $$;

-- Limpeza para economizar espaço: apaga mensagens de chat com mais de N dias
create or replace function public.limpar_mensagens_antigas(p_dias int default 365) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not equipe_pode('escolas') then raise exception 'Sem permissão'; end if;
  delete from mensagens where created_at < now() - make_interval(days => p_dias);
  get diagnostics n = row_count;
  delete from log_acoes where em < now() - make_interval(days => p_dias);
  return n;
end $$;

-- Mantém o projeto acordado (chamado pelo GitHub Actions a cada 3 dias)
create or replace function public.ping() returns text language sql stable as $$ select 'ok'::text $$;

-- ---------------------------------------------------------------------
-- 12. REGRAS DE ACESSO (RLS)
-- ---------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['escolas','platform_admins','gestoes','cargos','membros','salas','sala_membros','mensagens',
    'arquivos','transferencias_arquivo','tarefas','registros','reunioes','atas','avisos','demandas','lancamentos',
    'produtos_pdv','fechamentos_pdv','vendas_pdv','campanhas','doacoes','pix_config','itens','movimentos','emprestimos',
    'requisicoes','aprovacoes','torneios','times','partidas','eventos','chamados','log_acoes',
    'planos','acesso_tecnico','chamado_mensagens','cobrancas'] loop
    execute format('alter table public.%I enable row level security', t);
    -- remove políticas antigas para recriar
    execute (select coalesce(string_agg(format('drop policy if exists %I on public.%I;', policyname, t), ' '), 'select 1')
               from pg_policies where schemaname = 'public' and tablename = t);
  end loop;
end $$;

-- Tabelas simples: todo membro da escola lê; quem tem a permissão escreve
do $$ declare r record; t text; begin
  for r in select * from (values
      ('reunioes','reunioes'), ('avisos','avisos'), ('produtos_pdv','pdv'), ('itens','almoxarifado'),
      ('emprestimos','almoxarifado'), ('torneios','esportes'), ('times','esportes'), ('partidas','esportes'),
      ('eventos','eventos'), ('campanhas','campanhas')) v(t, p) loop
    execute format('create policy ler on public.%I for select using (escola_id = public.minha_escola())', r.t);
    execute format('create policy escrever on public.%I for all using (escola_id = public.minha_escola() and public.tenho_perm(%L)) with check (escola_id = public.minha_escola() and public.tenho_perm(%L))', r.t, r.p, r.p);
  end loop;
  -- só leitura (escrita via funções)
  foreach t in array array['fechamentos_pdv','aprovacoes','transferencias_arquivo','requisicoes','pix_config','gestoes','cargos','lancamentos','doacoes','movimentos','vendas_pdv','atas','demandas'] loop
    execute format('create policy ler on public.%I for select using (escola_id = public.minha_escola())', t);
  end loop;
end $$;

-- extras de escrita
create policy escrever_adm on public.gestoes for all using (escola_id = minha_escola() and sou_adm_escola()) with check (escola_id = minha_escola() and sou_adm_escola());
create policy escrever_adm on public.cargos for all using (escola_id = minha_escola() and sou_adm_escola()) with check (escola_id = minha_escola() and sou_adm_escola());
create policy escrever_adm_eventos on public.eventos for all using (escola_id = minha_escola() and (sou_adm_escola() or tenho_perm('reunioes'))) with check (escola_id = minha_escola() and (sou_adm_escola() or tenho_perm('reunioes')));
create policy caixa_campanhas on public.campanhas for all using (escola_id = minha_escola() and tenho_perm('caixa')) with check (escola_id = minha_escola() and tenho_perm('caixa'));
create policy inserir on public.requisicoes for insert with check (escola_id = minha_escola());
create policy inserir on public.lancamentos for insert with check (escola_id = minha_escola() and tenho_perm('caixa') and origem = 'manual');
create policy inserir on public.doacoes for insert with check (escola_id = minha_escola() and (tenho_perm('campanhas') or tenho_perm('caixa')) and confirmado = false);
create policy inserir on public.movimentos for insert with check (escola_id = minha_escola() and tenho_perm('almoxarifado'));
create policy inserir on public.vendas_pdv for insert with check (escola_id = minha_escola() and tenho_perm('pdv') and fechamento_id is null);
create policy atualizar on public.vendas_pdv for update using (escola_id = minha_escola() and tenho_perm('pdv') and fechamento_id is null) with check (escola_id = minha_escola() and fechamento_id is null);
create policy apagar on public.vendas_pdv for delete using (escola_id = minha_escola() and tenho_perm('pdv') and fechamento_id is null);
create policy escrever on public.atas for all using (escola_id = minha_escola() and tenho_perm('atas')) with check (escola_id = minha_escola() and tenho_perm('atas'));
create policy inserir on public.demandas for insert with check (escola_id = minha_escola());
create policy atualizar on public.demandas for update using (escola_id = minha_escola() and tenho_perm('demandas')) with check (escola_id = minha_escola());

-- escolas
create policy ler on public.escolas for select using (sou_superadm() or id = minha_escola());
create policy avaplix on public.escolas for all using (equipe_pode('escolas') or equipe_pode('cobranca')) with check (equipe_pode('escolas') or equipe_pode('cobranca'));
create policy adm_atualiza on public.escolas for update using (sou_adm_escola() and id = minha_escola()) with check (id = minha_escola());

create policy ler on public.platform_admins for select using (user_id = auth.uid() or sou_superadm());
create policy gerir on public.platform_admins for update using (equipe_pode('equipe')) with check (equipe_pode('equipe'));
create policy ler on public.planos for select using (true);
create policy gerir on public.planos for all using (equipe_pode('cobranca')) with check (equipe_pode('cobranca'));
create policy ler on public.acesso_tecnico for select using (user_id = auth.uid() or sou_superadm());
create policy ler on public.cobrancas for select using (escola_id = minha_escola() or equipe_pode('cobranca') or equipe_pode('escolas'));
create policy gerir on public.cobrancas for all using (equipe_pode('cobranca')) with check (equipe_pode('cobranca'));

-- membros (criação só pela função criar_membro)
create policy ler on public.membros for select using (escola_id = minha_escola() or sou_superadm());
create policy adm_atualiza on public.membros for update using ((sou_adm_escola() and escola_id = minha_escola()) or equipe_pode('escolas')) with check ((sou_adm_escola() and escola_id = minha_escola()) or equipe_pode('escolas'));

-- salas
create policy ler on public.salas for select using (posso_ver_sala(id));
create policy criar on public.salas for insert with check (escola_id = minha_escola() and tipo = 'evento' and (sou_adm_escola() or tenho_perm('reunioes') or tenho_perm('eventos')));
create policy editar on public.salas for update using (escola_id = minha_escola() and (sou_adm_escola() or criado_por = auth.uid())) with check (escola_id = minha_escola());
create policy ler on public.sala_membros for select using (escola_id = minha_escola());
create policy editar on public.sala_membros for all
  using (escola_id = minha_escola() and (sou_adm_escola() or exists (select 1 from salas s where s.id = sala_id and s.criado_por = auth.uid())))
  with check (escola_id = minha_escola() and (sou_adm_escola() or exists (select 1 from salas s where s.id = sala_id and s.criado_por = auth.uid())));

-- conteúdo das salas
create policy ler on public.mensagens for select using (posso_ver_sala(sala_id));
create policy enviar on public.mensagens for insert with check (posso_ver_sala(sala_id) and autor = auth.uid() and escola_id = minha_escola());
create policy apagar on public.mensagens for delete using (autor = auth.uid());

create policy ler on public.arquivos for select using (posso_ver_sala(sala_id) and (privado_de is null or privado_de = auth.uid()));
create policy enviar on public.arquivos for insert with check (posso_ver_sala(sala_id) and enviado_por = auth.uid() and escola_id = minha_escola() and (privado_de is null or privado_de = auth.uid()));
create policy apagar on public.arquivos for delete using (posso_ver_sala(sala_id) and (enviado_por = auth.uid() or privado_de = auth.uid()));

create policy sala on public.tarefas for all using (posso_ver_sala(sala_id)) with check (posso_ver_sala(sala_id) and escola_id = minha_escola());
create policy sala on public.registros for all using (posso_ver_sala(sala_id)) with check (posso_ver_sala(sala_id) and escola_id = minha_escola());

-- suporte e auditoria
create policy ler on public.chamados for select using (escola_id = minha_escola() or equipe_pode('suporte'));
create policy abrir on public.chamados for insert with check (escola_id = minha_escola() and autor = auth.uid());
create policy responder on public.chamados for update using (equipe_pode('suporte')) with check (equipe_pode('suporte'));
create policy ler on public.chamado_mensagens for select using (escola_id = minha_escola() or equipe_pode('suporte'));
create policy escola_escreve on public.chamado_mensagens for insert with check (escola_id = minha_escola() and not da_equipe and autor = auth.uid()
  and exists (select 1 from chamados c where c.id = chamado_id and c.escola_id = minha_escola()));
create policy equipe_escreve on public.chamado_mensagens for insert with check (equipe_pode('suporte') and da_equipe and autor = auth.uid());
create policy ler on public.log_acoes for select using ((escola_id = minha_escola() and sou_adm_escola()) or sou_superadm());

-- ---------------------------------------------------------------------
-- 13. ARMAZENAMENTO DE ARQUIVOS (bucket privado "arquivos", até 3 MB por arquivo)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('arquivos', 'arquivos', false, 3145728)
on conflict (id) do update set public = false, file_size_limit = 3145728;

drop policy if exists agore_ler on storage.objects;
drop policy if exists agore_enviar on storage.objects;
drop policy if exists agore_apagar on storage.objects;
create policy agore_ler on storage.objects for select using (
  bucket_id = 'arquivos' and exists (
    select 1 from public.arquivos a where a.path = name
      and public.posso_ver_sala(a.sala_id) and (a.privado_de is null or a.privado_de = auth.uid())));
create policy agore_enviar on storage.objects for insert with check (
  bucket_id = 'arquivos' and (storage.foldername(name))[1] = public.minha_escola()::text);
create policy agore_apagar on storage.objects for delete using (
  bucket_id = 'arquivos' and exists (
    select 1 from public.arquivos a where a.path = name and public.posso_ver_sala(a.sala_id)
      and (a.enviado_por = auth.uid() or a.privado_de = auth.uid())));

-- ---------------------------------------------------------------------
-- 14. TEMPO REAL (chat e placar)
-- ---------------------------------------------------------------------
do $$ begin
  begin alter publication supabase_realtime add table public.mensagens; exception when others then null; end;
  begin alter publication supabase_realtime add table public.partidas; exception when others then null; end;
end $$;

-- ---------------------------------------------------------------------
-- 15. PERMISSÕES DE EXECUÇÃO
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.limpar_mensagens_antigas(int) from anon;
revoke execute on function public._criar_usuario_auth(text, text) from public, anon, authenticated;
revoke execute on function public.criar_superadm(text, text) from public, anon, authenticated;
grant execute on function public.ping() to anon;

-- =====================================================================
--  FIM. Depois de rodar, siga o passo "Criar o Super ADM" do README.
-- =====================================================================
