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
       '{ver_todas_salas,aprovar_presidencia,reunioes,demandas,avisos,eventos,patrimonio,manutencao,portaria,socios,espacos,faltas,ficha_medica}')
    returning id into pres;
  insert into cargos (escola_id, nome, setor, ordem, titular, substitui, permissoes) values
    (new.id, 'Vice-Presidente', 'presidencia', 2, true, pres, '{ver_todas_salas,reunioes,demandas,portaria}'),
    (new.id, 'Secretário(a)-Geral', 'secretaria', 3, true, null, '{atas,aprovar_atas,avisos,reunioes,socios,portaria,faltas,ficha_medica}'),
    (new.id, '1º Secretário(a)', 'secretaria', 4, false, null, '{atas,avisos,socios,portaria}'),
    (new.id, '2º Secretário(a)', 'secretaria', 5, false, null, '{atas,avisos,socios,portaria}'),
    (new.id, 'Tesoureiro(a)-Geral', 'tesouraria', 6, true, null, '{caixa,aprovar_financeiro,pdv,almoxarifado,ferramentas,campanhas,pix,patrimonio}'),
    (new.id, '1º Tesoureiro(a)', 'tesouraria', 7, false, null, '{caixa,pdv,almoxarifado,patrimonio}'),
    (new.id, '2º Tesoureiro(a)', 'tesouraria', 8, false, null, '{caixa,pdv,almoxarifado,patrimonio}'),
    (new.id, 'Diretor(a) de Imprensa e Comunicação', 'imprensa', 10, true, null, '{avisos}'),
    (new.id, 'Diretor(a) de Cultura e Arte', 'cultura', 11, true, null, '{eventos,campanhas}'),
    (new.id, 'Diretor(a) de Esportes e Lazer', 'esportes', 12, true, null, '{esportes,almoxarifado,manutencao,ficha_medica,portaria}'),
    (new.id, 'Diretor(a) Social', 'social', 13, true, null, '{campanhas,ficha_medica}'),
    (new.id, 'Diretor(a) de Meio Ambiente e Saúde', 'ambiente', 14, true, null, '{campanhas}'),
    (new.id, 'Diretor(a) de Eventos e Políticas Educacionais', 'eventos', 15, true, null, '{eventos,pdv,espacos,portaria}');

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
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token, is_sso_user, is_anonymous)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', p_email,
    extensions.crypt(p_senha, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '',
    '', '', '', '', false, false);
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text,
    jsonb_build_object('sub', uid::text, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());
  return uid;
end $$;
revoke execute on function public._criar_usuario_auth(text, text) from public, anon, authenticated;

-- Conserta contas criadas antes (campos vazios que impedem o login)
do $$ begin
  update auth.users set confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
    email_change_token_new = coalesce(email_change_token_new, ''), email_change = coalesce(email_change, ''),
    email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
    phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, ''),
    email_confirmed_at = coalesce(email_confirmed_at, now())
  where email like '%agore.local';
exception when others then null; end $$;

-- Teste rápido: no SQL Editor rode  select diagnostico_agore();
create or replace function public.diagnostico_agore() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare r text := '';
begin
  begin
    perform _criar_usuario_auth('diagnostico.teste@agore.local', 'Teste12345');
    delete from auth.identities where user_id in (select id from auth.users where email = 'diagnostico.teste@agore.local');
    delete from auth.users where email = 'diagnostico.teste@agore.local';
    r := 'OK: o banco consegue criar usuários.';
  exception when others then
    r := 'ERRO ao criar usuário: ' || sqlerrm;
  end;
  r := r || ' | Equipe Avaplix: ' || (select count(*) from platform_admins)::text
         || ' | Escolas: ' || (select count(*) from escolas)::text
         || ' | Membros: ' || (select count(*) from membros)::text;
  return r;
end $$;
revoke execute on function public.diagnostico_agore() from public, anon, authenticated;

-- ADM da escola (ou a Avaplix) cria um membro com login e senha
drop function if exists public.criar_membro(uuid, text, text, text, uuid, text, uuid, text);
create or replace function public.criar_membro(p_escola uuid, p_nome text, p_usuario text, p_senha text,
  p_cargo uuid default null, p_papel text default 'membro', p_gestao uuid default null, p_turma text default null,
  p_trocar_senha boolean default true)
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
  insert into membros (id, escola_id, nome, usuario, cargo_id, papel, gestao_id, turma, trocar_senha)
  values (uid, p_escola, trim(p_nome), usr, p_cargo, p_papel,
          coalesce(p_gestao, (select id from gestoes where escola_id = p_escola and ativa order by created_at desc limit 1)),
          p_turma, coalesce(p_trocar_senha, true));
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

-- ADM da escola (ou a Avaplix) define a senha de um membro
drop function if exists public.redefinir_senha(uuid, text);
create or replace function public.redefinir_senha(p_uid uuid, p_senha text, p_trocar boolean default true)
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
  update membros set trocar_senha = coalesce(p_trocar, true) where id = p_uid;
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
      -- aprovar = atender tudo de uma vez
      return atender_requisicao(p_id, array(select coalesce((it->>'qtd')::numeric, 0) from jsonb_array_elements(r.itens) it));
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
-- 16. MÓDULOS v3: cadastro e carteirinhas, portaria, documentos,
--     formulários, chat privado, patrimônio, solicitações, espaços,
--     faltas, ordens de serviço e compromissos
-- ---------------------------------------------------------------------

-- ajustes em tabelas existentes
alter table public.salas drop constraint if exists salas_tipo_check;
alter table public.salas add constraint salas_tipo_check check (tipo in ('setor','geral','evento','privada'));
alter table public.itens drop constraint if exists itens_categoria_check;
alter table public.itens add constraint itens_categoria_check check (categoria in ('consumo','material','materia_prima','ferramenta','patrimonio'));
alter table public.emprestimos add column if not exists membro_id uuid references public.membros on delete set null;
alter table public.emprestimos add column if not exists devolvido_por text;
alter table public.emprestimos add column if not exists recebido_por uuid;
alter table public.emprestimos add column if not exists estado_devolucao text;
alter table public.lancamentos drop constraint if exists lancamentos_origem_check;
alter table public.lancamentos add constraint lancamentos_origem_check check (origem in ('manual','pdv','doacao','compra','estorno','despesa','os','patrimonio'));
alter table public.tarefas alter column sala_id drop not null;
alter table public.tarefas add column if not exists setor text;

-- cargos padrão das escolas que já existiam ganham as permissões novas
update public.cargos c set permissoes = array(select distinct unnest(c.permissoes || x.novas))
from (values ('Presidente', '{patrimonio,manutencao,portaria,socios,espacos,faltas}'::text[]),
             ('Vice-Presidente', '{portaria}'::text[]),
             ('Secretário(a)-Geral', '{socios,portaria,faltas}'::text[]),
             ('1º Secretário(a)', '{socios,portaria}'::text[]), ('2º Secretário(a)', '{socios,portaria}'::text[]),
             ('Tesoureiro(a)-Geral', '{patrimonio}'::text[]),
             ('1º Tesoureiro(a)', '{patrimonio}'::text[]), ('2º Tesoureiro(a)', '{patrimonio}'::text[]),
             ('Diretor(a) de Esportes e Lazer', '{manutencao}'::text[]),
             ('Diretor(a) de Eventos e Políticas Educacionais', '{espacos,portaria}'::text[])) x(nome, novas)
where c.nome = x.nome and not (c.permissoes @> x.novas);

-- conversa privada: nem quem vê todas as salas enxerga
create or replace function public.posso_ver_sala(s uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (
    select 1 from salas sl
     where sl.id = s and sl.escola_id = minha_escola()
       and ( sl.tipo = 'geral'
          or (sl.tipo = 'setor' and sl.setor = meu_setor())
          or (tenho_perm('ver_todas_salas') and sl.tipo <> 'privada')
          or sl.criado_por = auth.uid()
          or exists (select 1 from sala_membros sm where sm.sala_id = s and sm.membro_id = auth.uid())));
end $$;

-- ===== Cadastro (sócios/alunos) e carteirinha digital =====
create table if not exists public.socios (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola() references public.escolas on delete cascade,
  nome text not null,
  tipo text not null default 'aluno' check (tipo in ('aluno','membro','professor','funcionario','outro')),
  matricula text,
  turma text,
  turno text,
  membro_id uuid references public.membros on delete set null,
  foto_arquivo uuid references public.arquivos on delete set null,
  codigo text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  validade date,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

-- portaria: presença em reuniões e eventos (QR da carteirinha ou busca por nome)
create table if not exists public.presencas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  reuniao_id uuid references public.reunioes on delete cascade,
  evento_id uuid references public.eventos on delete cascade,
  socio_id uuid not null references public.socios on delete cascade,
  metodo text not null default 'manual' check (metodo in ('qr','manual')),
  registrado_por uuid default auth.uid(),
  em timestamptz not null default now(),
  unique (reuniao_id, socio_id),
  unique (evento_id, socio_id)
);

-- página pública da carteirinha (portal do sócio): só dados básicos, sem foto
create or replace function public.carteirinha_publica(p_codigo text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('nome', s.nome, 'tipo', s.tipo, 'turma', s.turma, 'turno', s.turno, 'matricula', s.matricula,
    'validade', s.validade, 'ativo', s.ativo and e.ativa and (s.validade is null or s.validade >= current_date),
    'escola', e.nome, 'cor', e.cor, 'codigo', s.codigo)
  from socios s join escolas e on e.id = s.escola_id where s.codigo = p_codigo;
$$;

-- portaria: registra presença pelo código do QR
create or replace function public.registrar_presenca(p_codigo text, p_reuniao uuid default null, p_evento uuid default null, p_metodo text default 'qr')
returns json language plpgsql security definer set search_path = public as $$
declare so socios; ja boolean;
begin
  if not tenho_perm('portaria') and not sou_adm_escola() then raise exception 'Você não é responsável pela portaria'; end if;
  if (p_reuniao is null) = (p_evento is null) then raise exception 'Escolha uma reunião ou um evento'; end if;
  select * into so from socios where (codigo = p_codigo or id::text = p_codigo) and escola_id = minha_escola();
  if so.id is null then raise exception 'Carteirinha não encontrada nesta escola'; end if;
  if not so.ativo or (so.validade is not null and so.validade < current_date) then
    return json_build_object('ok', false, 'nome', so.nome, 'motivo', 'Carteirinha inativa ou vencida');
  end if;
  select exists (select 1 from presencas where socio_id = so.id and (reuniao_id = p_reuniao or evento_id = p_evento)) into ja;
  if not ja then
    insert into presencas (escola_id, reuniao_id, evento_id, socio_id, metodo) values (so.escola_id, p_reuniao, p_evento, so.id, p_metodo);
  end if;
  return json_build_object('ok', true, 'nome', so.nome, 'turma', so.turma, 'repetido', ja);
end $$;

-- ===== Documentos (criados no sistema ou importados) =====
create table if not exists public.documentos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  numero serial,
  tipo text not null default 'documento' check (tipo in ('ata','oficio','relatorio','declaracao','comunicado','projeto','documento')),
  titulo text not null,
  conteudo text not null default '',
  setor text,
  visibilidade text not null default 'todos' check (visibilidade in ('todos','setor')),
  status text not null default 'rascunho' check (status in ('rascunho','final')),
  arquivo_origem uuid references public.arquivos on delete set null,
  criado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create or replace function public.posso_ver_documento(d documentos) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return d.escola_id = minha_escola() and (d.visibilidade = 'todos' or d.criado_por = auth.uid()
    or d.setor = meu_setor() or tenho_perm('ver_todas_salas') or sou_adm_escola());
end $$;

create or replace function public.regra_documentos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.criado_por := auth.uid(); new.setor := coalesce(new.setor, meu_setor()); return new;
  end if;
  if old.status = 'final' and not (new.status = 'rascunho' and (old.criado_por = auth.uid() or tenho_perm('atas'))) then
    raise exception 'Documento finalizado está travado. Reabra como rascunho (autor ou Secretaria) para editar.';
  end if;
  new.atualizado_em := now();
  return new;
end $$;
drop trigger if exists documentos_regra on public.documentos;
create trigger documentos_regra before insert or update on public.documentos
  for each row execute function public.regra_documentos();

-- ===== Formulários internos =====
create table if not exists public.formularios (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  titulo text not null,
  descricao text,
  campos jsonb not null default '[]',       -- [{id, label, tipo, opcoes[], obrigatorio}]
  para_todos boolean not null default false,
  destino_setores text[] not null default '{}',
  destino_membros uuid[] not null default '{}',
  prazo date,
  ativo boolean not null default true,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.respostas_formulario (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  formulario_id uuid not null references public.formularios on delete cascade,
  membro_id uuid not null default auth.uid(),
  respostas jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (formulario_id, membro_id)
);
create or replace function public.formulario_para_mim(f uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from formularios x where x.id = f and x.escola_id = minha_escola()
    and (x.para_todos or meu_setor() = any(x.destino_setores) or auth.uid() = any(x.destino_membros)));
end $$;

-- ===== Chat privado entre dois membros =====
create or replace function public.abrir_conversa(p_membro uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; esc uuid := minha_escola();
begin
  if p_membro = auth.uid() then raise exception 'Escolha outra pessoa'; end if;
  if not exists (select 1 from membros where id = p_membro and escola_id = esc and ativo) then raise exception 'Membro inválido'; end if;
  select s.id into sid from salas s
   where s.escola_id = esc and s.tipo = 'privada'
     and exists (select 1 from sala_membros a where a.sala_id = s.id and a.membro_id = auth.uid())
     and exists (select 1 from sala_membros b where b.sala_id = s.id and b.membro_id = p_membro)
   limit 1;
  if sid is null then
    insert into salas (escola_id, nome, tipo, criado_por) values (esc, 'Conversa privada', 'privada', auth.uid()) returning id into sid;
    insert into sala_membros (sala_id, membro_id, escola_id) values (sid, auth.uid(), esc), (sid, p_membro, esc);
  end if;
  return sid;
end $$;

-- ===== Patrimônio =====
create table if not exists public.bens (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  plaqueta text,
  nome text not null,
  descricao text,
  categoria text,
  numero_serie text,
  valor numeric(12,2),
  data_aquisicao date,
  local text,
  responsavel uuid references public.membros on delete set null,
  estado text not null default 'bom' check (estado in ('bom','regular','ruim','em_manutencao','baixado')),
  foto_arquivo uuid references public.arquivos on delete set null,
  nota_arquivo uuid references public.arquivos on delete set null,
  baixa_motivo text,
  baixado_em date,
  created_at timestamptz not null default now()
);
create table if not exists public.bens_historico (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null,
  bem_id uuid not null references public.bens on delete cascade,
  tipo text not null,
  descricao text,
  custo numeric(12,2),
  por uuid default auth.uid(),
  em timestamptz not null default now()
);
create or replace function public.historico_bem() returns trigger
language plpgsql security definer set search_path = public as $$
declare txt text := '';
begin
  if tg_op = 'INSERT' then
    insert into bens_historico (escola_id, bem_id, tipo, descricao, custo)
    values (new.escola_id, new.id, 'aquisicao', 'Cadastrado' || coalesce(' em ' || new.local, ''), new.valor);
    return new;
  end if;
  if new.local is distinct from old.local then txt := txt || 'Local: ' || coalesce(old.local,'—') || ' → ' || coalesce(new.local,'—') || '. '; end if;
  if new.responsavel is distinct from old.responsavel then
    txt := txt || 'Responsável: ' || coalesce((select nome from membros where id = old.responsavel),'—') || ' → '
               || coalesce((select nome from membros where id = new.responsavel),'—') || '. ';
  end if;
  if txt <> '' then insert into bens_historico (escola_id, bem_id, tipo, descricao) values (new.escola_id, new.id, 'transferencia', txt); end if;
  if new.estado = 'baixado' and old.estado <> 'baixado' then
    new.baixado_em := coalesce(new.baixado_em, current_date);
    insert into bens_historico (escola_id, bem_id, tipo, descricao) values (new.escola_id, new.id, 'baixa', coalesce(new.baixa_motivo, 'Baixa'));
  elsif new.estado is distinct from old.estado then
    insert into bens_historico (escola_id, bem_id, tipo, descricao) values (new.escola_id, new.id, 'estado', 'Estado: ' || old.estado || ' → ' || new.estado);
  end if;
  return new;
end $$;
drop trigger if exists bens_hist_ins on public.bens;
drop trigger if exists bens_hist_upd on public.bens;
create trigger bens_hist_ins after insert on public.bens for each row execute function public.historico_bem();
create trigger bens_hist_upd before update on public.bens for each row execute function public.historico_bem();

-- ===== Espaços e solicitações (orçamento, despesa, projeto, reserva) =====
create table if not exists public.espacos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  nome text not null,
  descricao text,
  capacidade int,
  ativo boolean not null default true
);
create table if not exists public.solicitacoes (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  numero serial,
  tipo text not null check (tipo in ('orcamento','despesa','projeto','reserva')),
  titulo text not null,
  descricao text,
  dados jsonb not null default '{}',
  valor numeric(12,2),
  espaco_id uuid references public.espacos on delete set null,
  inicio timestamptz,
  fim timestamptz,
  anexo uuid references public.arquivos on delete set null,
  etapas text[] not null default '{}',
  etapa int not null default 0,
  status text not null default 'pendente' check (status in ('pendente','aprovada','recusada','cancelada')),
  solicitante uuid default auth.uid(),
  setor text,
  created_at timestamptz not null default now()
);
create table if not exists public.solicitacao_historico (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null,
  solicitacao_id uuid not null references public.solicitacoes on delete cascade,
  etapa text, decisao text, comentario text,
  por uuid default auth.uid(),
  em timestamptz not null default now()
);

create or replace function public.reserva_conflita(p_espaco uuid, p_ini timestamptz, p_fim timestamptz, p_ignorar uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from solicitacoes s where s.tipo = 'reserva' and s.status = 'aprovada'
    and s.espaco_id = p_espaco and s.id is distinct from p_ignorar and s.inicio < p_fim and s.fim > p_ini);
$$;

create or replace function public.nova_solicitacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.solicitante := auth.uid();
  new.setor := coalesce(new.setor, meu_setor());
  new.status := 'pendente'; new.etapa := 0;
  new.etapas := case new.tipo
    when 'orcamento' then '{presidencia,financeiro}'::text[]
    when 'despesa' then '{presidencia,financeiro}'::text[]
    when 'projeto' then '{presidencia,escola}'::text[]
    else '{espacos}'::text[] end;
  if new.tipo = 'reserva' then
    if new.espaco_id is null or new.inicio is null or new.fim is null or new.fim <= new.inicio then
      raise exception 'Informe o espaço, o início e o fim da reserva';
    end if;
    if reserva_conflita(new.espaco_id, new.inicio, new.fim) then raise exception 'Este espaço já está reservado nesse horário'; end if;
  end if;
  if new.tipo = 'despesa' and coalesce(new.valor, 0) <= 0 then raise exception 'Informe o valor da despesa'; end if;
  return new;
end $$;
drop trigger if exists solicitacoes_nova on public.solicitacoes;
create trigger solicitacoes_nova before insert on public.solicitacoes for each row execute function public.nova_solicitacao();

create or replace function public.decidir_solicitacao(p_id uuid, p_aprovar boolean, p_comentario text default null)
returns text language plpgsql security definer set search_path = public as $$
declare r solicitacoes; et text; novo text;
begin
  select * into r from solicitacoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null or r.status <> 'pendente' then raise exception 'Esta solicitação não está aguardando decisão'; end if;
  et := r.etapas[r.etapa + 1];
  if (et = 'presidencia' and not tenho_perm('aprovar_presidencia'))
     or (et = 'financeiro' and not tenho_perm('aprovar_financeiro'))
     or (et = 'escola' and not sou_adm_escola())
     or (et = 'espacos' and not (tenho_perm('espacos') or sou_adm_escola())) then
    raise exception 'Você não decide esta etapa';
  end if;
  if not p_aprovar and coalesce(trim(p_comentario),'') = '' then raise exception 'Informe o motivo da recusa'; end if;
  insert into solicitacao_historico (escola_id, solicitacao_id, etapa, decisao, comentario)
  values (r.escola_id, r.id, et, case when p_aprovar then 'aprovada' else 'recusada' end, p_comentario);
  if not p_aprovar then
    update solicitacoes set status = 'recusada' where id = r.id; return 'recusada';
  end if;
  if r.etapa + 1 >= array_length(r.etapas, 1) then
    if r.tipo = 'reserva' and reserva_conflita(r.espaco_id, r.inicio, r.fim, r.id) then
      raise exception 'Já existe uma reserva aprovada nesse horário';
    end if;
    update solicitacoes set status = 'aprovada', etapa = etapa + 1 where id = r.id;
    if r.tipo = 'despesa' then
      insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, ref_id, nota_arquivo)
      values (r.escola_id, 'saida', r.valor, 'Despesa #' || r.numero || ' — ' || r.titulo, 'despesas', 'despesa', r.id,
              (select id from arquivos where id = r.anexo));
    end if;
    novo := 'aprovada';
  else
    update solicitacoes set etapa = etapa + 1 where id = r.id; novo := 'pendente';
  end if;
  return novo;
end $$;

create or replace function public.cancelar_solicitacao(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update solicitacoes set status = 'cancelada' where id = p_id and solicitante = auth.uid() and status in ('pendente','aprovada');
  if not found then raise exception 'Não é possível cancelar'; end if;
end $$;

-- ===== Faltas (aviso prévio e justificativa) =====
create table if not exists public.faltas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  membro_id uuid not null default auth.uid() references public.membros on delete cascade,
  tipo text not null check (tipo in ('aviso','justificativa')),
  contexto text not null default 'reuniao' check (contexto in ('escola','reuniao','evento','outro')),
  reuniao_id uuid references public.reunioes on delete set null,
  data date not null,
  motivo text not null,
  atestado uuid references public.arquivos on delete set null,
  status text not null default 'enviada' check (status in ('enviada','aceita','recusada')),
  analisado_por uuid,
  analise text,
  created_at timestamptz not null default now()
);

-- ===== Ordens de serviço (manutenção e internas) =====
create table if not exists public.ordens_servico (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  numero serial,
  tipo text not null default 'manutencao' check (tipo in ('manutencao','interna')),
  alvo text not null default 'outro' check (alvo in ('espaco','ferramenta','patrimonio','outro')),
  bem_id uuid references public.bens on delete set null,
  item_id uuid references public.itens on delete set null,
  espaco_id uuid references public.espacos on delete set null,
  alvo_desc text,
  titulo text not null,
  descricao text,
  servico_previsto text,
  orcamento numeric(12,2),
  prioridade text not null default 'normal' check (prioridade in ('baixa','normal','alta','urgente')),
  setor text,
  solicitante uuid default auth.uid(),
  responsavel uuid references public.membros on delete set null,
  prazo date,
  anexo uuid references public.arquivos on delete set null,
  status text not null default 'aberta' check (status in ('aberta','em_andamento','concluida','cancelada')),
  servico_realizado text,
  custo_final numeric(12,2),
  executor_nome text,
  executor_membro uuid references public.membros on delete set null,
  executor_setor text,
  concluida_em timestamptz,
  created_at timestamptz not null default now()
);
create or replace function public.nova_os() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.solicitante := auth.uid(); new.setor := coalesce(new.setor, meu_setor()); new.status := 'aberta';
  if new.bem_id is not null and new.tipo = 'manutencao' then
    update bens set estado = 'em_manutencao' where id = new.bem_id and estado <> 'baixado';
  end if;
  return new;
end $$;
drop trigger if exists os_nova on public.ordens_servico;
create trigger os_nova before insert on public.ordens_servico for each row execute function public.nova_os();


-- ===== Compromissos (agenda) =====
create table if not exists public.compromissos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  titulo text not null,
  descricao text,
  inicio timestamptz not null,
  fim timestamptz,
  local text,
  visibilidade text not null default 'pessoal' check (visibilidade in ('pessoal','setor','todos')),
  setor text,
  participantes uuid[] not null default '{}',
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- quem pode ver um arquivo (sala, anexos de solicitações, atestados, notas, fotos)
create or replace function public.pode_ver_arquivo(p_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare a arquivos; esc uuid := minha_escola();
begin
  select * into a from arquivos where id = p_id;
  if a.id is null or a.escola_id is distinct from esc then return false; end if;
  if posso_ver_sala(a.sala_id) and (a.privado_de is null or a.privado_de = auth.uid()) then return true; end if;
  if a.privado_de = auth.uid() or a.enviado_por = auth.uid() then return true; end if;
  return exists (select 1 from faltas f where f.atestado = p_id and (f.membro_id = auth.uid() or tenho_perm('faltas') or sou_adm_escola()))
      or exists (select 1 from requisicoes r where r.orcamento_arquivo = p_id)
      or exists (select 1 from solicitacoes s where s.anexo = p_id)
      or exists (select 1 from ordens_servico o where o.anexo = p_id)
      or exists (select 1 from lancamentos l where l.nota_arquivo = p_id)
      or exists (select 1 from bens b where b.foto_arquivo = p_id or b.nota_arquivo = p_id)
      or exists (select 1 from documentos d where d.arquivo_origem = p_id and posso_ver_documento(d))
      or (exists (select 1 from socios so where so.foto_arquivo = p_id) and (tenho_perm('socios') or tenho_perm('portaria') or sou_adm_escola()));
end $$;

-- ===== Regras de acesso dos módulos v3 =====
do $$ declare t text; begin
  foreach t in array array['socios','presencas','documentos','formularios','respostas_formulario','bens','bens_historico',
    'espacos','solicitacoes','solicitacao_historico','faltas','ordens_servico','compromissos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute (select coalesce(string_agg(format('drop policy if exists %I on public.%I;', policyname, t), ' '), 'select 1')
               from pg_policies where schemaname = 'public' and tablename = t);
  end loop;
end $$;

drop policy if exists ler on public.arquivos;
create policy ler on public.arquivos for select using (pode_ver_arquivo(id));
drop policy if exists sala on public.tarefas;
create policy sala on public.tarefas for all
  using (escola_id = minha_escola() and ((sala_id is not null and posso_ver_sala(sala_id)) or responsavel = auth.uid() or criado_por = auth.uid()))
  with check (escola_id = minha_escola() and ((sala_id is not null and posso_ver_sala(sala_id)) or responsavel = auth.uid() or criado_por = auth.uid()));
drop policy if exists agore_ler on storage.objects;
create policy agore_ler on storage.objects for select using (
  bucket_id = 'arquivos' and exists (select 1 from public.arquivos a where a.path = name and public.pode_ver_arquivo(a.id)));

create policy ler on public.socios for select using (escola_id = minha_escola());
create policy gerir on public.socios for all using (escola_id = minha_escola() and (tenho_perm('socios') or sou_adm_escola()))
  with check (escola_id = minha_escola() and (tenho_perm('socios') or sou_adm_escola()));
create policy ler on public.presencas for select using (escola_id = minha_escola());
create policy apagar on public.presencas for delete using (escola_id = minha_escola() and (tenho_perm('portaria') or sou_adm_escola()));

create policy ler on public.documentos for select using (posso_ver_documento(documentos));
create policy criar on public.documentos for insert with check (escola_id = minha_escola());
create policy editar on public.documentos for update using (escola_id = minha_escola() and (criado_por = auth.uid() or setor = meu_setor() or tenho_perm('atas') or sou_adm_escola()))
  with check (escola_id = minha_escola());
create policy apagar on public.documentos for delete using (escola_id = minha_escola() and status = 'rascunho' and (criado_por = auth.uid() or tenho_perm('atas')));

create policy ler on public.formularios for select using (escola_id = minha_escola() and (criado_por = auth.uid() or formulario_para_mim(id) or tenho_perm('ver_todas_salas') or sou_adm_escola()));
create policy criar on public.formularios for insert with check (escola_id = minha_escola() and criado_por = auth.uid());
create policy editar on public.formularios for update using (criado_por = auth.uid()) with check (escola_id = minha_escola());
create policy apagar on public.formularios for delete using (criado_por = auth.uid());
create policy ler on public.respostas_formulario for select using (escola_id = minha_escola() and (membro_id = auth.uid()
  or exists (select 1 from formularios f where f.id = formulario_id and f.criado_por = auth.uid()) or tenho_perm('ver_todas_salas')));
create policy responder on public.respostas_formulario for insert with check (escola_id = minha_escola() and membro_id = auth.uid()
  and formulario_para_mim(formulario_id) and exists (select 1 from formularios f where f.id = formulario_id and f.ativo));
create policy corrigir on public.respostas_formulario for update using (membro_id = auth.uid()) with check (membro_id = auth.uid());

create policy ler on public.bens for select using (escola_id = minha_escola());
create policy gerir on public.bens for all using (escola_id = minha_escola() and tenho_perm('patrimonio')) with check (escola_id = minha_escola() and tenho_perm('patrimonio'));
create policy ler on public.bens_historico for select using (escola_id = minha_escola());

create policy ler on public.espacos for select using (escola_id = minha_escola());
create policy gerir on public.espacos for all using (escola_id = minha_escola() and (tenho_perm('espacos') or sou_adm_escola()))
  with check (escola_id = minha_escola() and (tenho_perm('espacos') or sou_adm_escola()));
create policy ler on public.solicitacoes for select using (escola_id = minha_escola());
create policy criar on public.solicitacoes for insert with check (escola_id = minha_escola());
create policy ler on public.solicitacao_historico for select using (escola_id = minha_escola());

create policy ler on public.faltas for select using (escola_id = minha_escola() and (membro_id = auth.uid() or tenho_perm('faltas') or tenho_perm('ver_todas_salas') or sou_adm_escola()));
create policy criar on public.faltas for insert with check (escola_id = minha_escola() and membro_id = auth.uid() and status = 'enviada');
create policy analisar on public.faltas for update using (escola_id = minha_escola() and (tenho_perm('faltas') or sou_adm_escola())) with check (escola_id = minha_escola());

create policy ler on public.ordens_servico for select using (escola_id = minha_escola());
create policy criar on public.ordens_servico for insert with check (escola_id = minha_escola());
create policy editar on public.ordens_servico for update using (escola_id = minha_escola() and status in ('aberta','em_andamento')
  and (tenho_perm('manutencao') or responsavel = auth.uid() or solicitante = auth.uid() or sou_adm_escola())) with check (escola_id = minha_escola() and status <> 'concluida');

create policy ler on public.compromissos for select using (escola_id = minha_escola() and (visibilidade = 'todos' or criado_por = auth.uid()
  or auth.uid() = any(participantes) or (visibilidade = 'setor' and setor = meu_setor())));
create policy criar on public.compromissos for insert with check (escola_id = minha_escola() and criado_por = auth.uid());
create policy editar on public.compromissos for update using (criado_por = auth.uid()) with check (escola_id = minha_escola());
create policy apagar on public.compromissos for delete using (criado_por = auth.uid());

do $$ begin
  begin alter publication supabase_realtime add table public.presencas; exception when others then null; end;
end $$;

grant execute on function public.carteirinha_publica(text) to anon;

-- ---------------------------------------------------------------------
-- 17. MÓDULOS v4: O.S. completa, manutenção preventiva, controle de
--     acesso, financeiro por centro de custo, ficha médica, modelos de
--     documentos, pautas e votações
-- ---------------------------------------------------------------------

-- ===== Ordem de serviço completa =====
alter table public.ordens_servico add column if not exists execucao text not null default 'interna';
alter table public.ordens_servico add column if not exists origem text not null default 'solicitacao';
alter table public.ordens_servico add column if not exists fornecedor text;
alter table public.ordens_servico add column if not exists requisitante text;
alter table public.ordens_servico add column if not exists complemento text;
alter table public.ordens_servico add column if not exists problemas text;
alter table public.ordens_servico add column if not exists etapa_servico text;
alter table public.ordens_servico add column if not exists defeitos jsonb not null default '[]';   -- [{grupo, defeito, solucao}]
alter table public.ordens_servico add column if not exists itens jsonb not null default '[]';      -- [{tipo, descricao, qtd, valor}]
alter table public.ordens_servico add column if not exists deslocamento numeric(12,2) not null default 0;
alter table public.ordens_servico add column if not exists desconto numeric(12,2) not null default 0;
alter table public.ordens_servico add column if not exists prazo2 date;
alter table public.ordens_servico add column if not exists retorno_programado timestamptz;
alter table public.ordens_servico add column if not exists aberta_em timestamptz not null default now();
alter table public.ordens_servico add column if not exists data_aprovacao timestamptz;
alter table public.ordens_servico add column if not exists aprovada_por uuid;
alter table public.ordens_servico add column if not exists entrega_em timestamptz;
alter table public.ordens_servico add column if not exists reaberturas int not null default 0;
alter table public.ordens_servico add column if not exists plano_id uuid;
alter table public.ordens_servico drop constraint if exists ordens_servico_status_check;
alter table public.ordens_servico add constraint ordens_servico_status_check check (status in
  ('aberta','aguardando_aprovacao','aprovada','em_andamento','aguardando_material','concluida','cancelada','reaberta'));
alter table public.ordens_servico drop constraint if exists ordens_servico_execucao_check;
alter table public.ordens_servico add constraint ordens_servico_execucao_check check (execucao in ('interna','externa'));

create table if not exists public.os_historico (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null,
  os_id uuid not null references public.ordens_servico on delete cascade,
  acao text not null,
  detalhe text,
  por uuid default auth.uid(),
  em timestamptz not null default now()
);

create or replace function public.total_os(o ordens_servico) returns numeric
language sql immutable as $$
  select coalesce((select sum(coalesce((x->>'qtd')::numeric,0) * coalesce((x->>'valor')::numeric,0)) from jsonb_array_elements(o.itens) x), 0)
       + coalesce(o.deslocamento, 0) - coalesce(o.desconto, 0);
$$;

create or replace function public.hist_os() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into os_historico (escola_id, os_id, acao, detalhe) values (new.escola_id, new.id, 'aberta', 'O.S. #' || new.numero || ' aberta');
  elsif new.status is distinct from old.status then
    insert into os_historico (escola_id, os_id, acao, detalhe) values (new.escola_id, new.id, new.status, coalesce(new.etapa_servico, ''));
  elsif row(new.titulo, new.descricao, new.itens, new.defeitos, new.servico_previsto, new.problemas, new.etapa_servico)
        is distinct from row(old.titulo, old.descricao, old.itens, old.defeitos, old.servico_previsto, old.problemas, old.etapa_servico) then
    insert into os_historico (escola_id, os_id, acao, detalhe) values (new.escola_id, new.id, 'editada', null);
  end if;
  return null;
end $$;
drop trigger if exists os_hist on public.ordens_servico;
create trigger os_hist after insert or update on public.ordens_servico for each row execute function public.hist_os();

-- aprovar orçamento da O.S.
create or replace function public.aprovar_os(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (tenho_perm('manutencao') or tenho_perm('aprovar_presidencia') or sou_adm_escola()) then raise exception 'Sem permissão para aprovar O.S.'; end if;
  update ordens_servico set status = 'aprovada', data_aprovacao = now(), aprovada_por = auth.uid()
   where id = p_id and escola_id = minha_escola() and status in ('aberta','aguardando_aprovacao','reaberta');
  if not found then raise exception 'A O.S. não está aguardando aprovação'; end if;
end $$;

-- reabrir uma O.S. concluída ou cancelada (só assim ela pode ser editada ou excluída)
create or replace function public.reabrir_os(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare o ordens_servico;
begin
  if not (tenho_perm('manutencao') or sou_adm_escola()) then raise exception 'Só quem gerencia as O.S. pode reabrir'; end if;
  if coalesce(trim(p_motivo),'') = '' then raise exception 'Informe o motivo da reabertura'; end if;
  select * into o from ordens_servico where id = p_id and escola_id = minha_escola() for update;
  if o.id is null or o.status not in ('concluida','cancelada') then raise exception 'Só O.S. concluída ou cancelada pode ser reaberta'; end if;
  update ordens_servico set status = 'reaberta', reaberturas = reaberturas + 1, concluida_em = null where id = p_id;
  insert into os_historico (escola_id, os_id, acao, detalhe) values (o.escola_id, o.id, 'reaberta_motivo', p_motivo);
end $$;

-- ===== Manutenção preventiva (planos por patrimônio/espaço) =====
alter table public.bens add column if not exists medida_atual numeric(14,2);
alter table public.bens add column if not exists unidade_medida text;   -- horas de uso, km, usos…
create table if not exists public.manut_planos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  bem_id uuid references public.bens on delete cascade,
  espaco_id uuid references public.espacos on delete cascade,
  descricao text not null,
  atividade text not null default 'preventiva' check (atividade in ('corretiva','preventiva','preditiva','limpeza','inspecao')),
  modalidade text not null default 'recorrente' check (modalidade in ('unico','recorrente')),
  tipo text not null default 'data' check (tipo in ('data','uso')),
  frequencia numeric(14,2),            -- dias (tipo data) ou unidades de uso (tipo uso)
  antecedencia numeric(14,2) not null default 7,
  proxima_data date,
  proxima_medida numeric(14,2),
  ultima_execucao date,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.ordens_servico drop constraint if exists ordens_servico_plano_fk;
alter table public.ordens_servico add constraint ordens_servico_plano_fk foreign key (plano_id) references public.manut_planos on delete set null;

-- fechar O.S. (substitui a versão anterior): atualiza patrimônio, plano preventivo e caixa
drop function if exists public.concluir_os(uuid, text, numeric, text, uuid, text, boolean);
create or replace function public.concluir_os(p_id uuid, p_realizado text, p_custo numeric, p_executor_nome text,
  p_executor_membro uuid, p_executor_setor text, p_lancar boolean default false, p_medida numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare o ordens_servico; pl manut_planos; custo numeric;
begin
  select * into o from ordens_servico where id = p_id and escola_id = minha_escola() for update;
  if o.id is null or o.status in ('concluida','cancelada') then raise exception 'O.S. não está aberta'; end if;
  if not (tenho_perm('manutencao') or o.responsavel = auth.uid() or sou_adm_escola()) then raise exception 'Sem permissão para fechar esta O.S.'; end if;
  if coalesce(trim(p_realizado),'') = '' then raise exception 'Descreva o que foi feito'; end if;
  if coalesce(trim(p_executor_nome),'') = '' and p_executor_membro is null then raise exception 'Informe quem fez o serviço'; end if;
  if coalesce(trim(p_executor_setor),'') = '' then raise exception 'Informe o setor de quem fez o serviço'; end if;
  custo := coalesce(p_custo, total_os(o));
  update ordens_servico set status = 'concluida', servico_realizado = p_realizado, custo_final = custo,
    executor_nome = coalesce(nullif(trim(p_executor_nome),''), (select nome from membros where id = p_executor_membro)),
    executor_membro = p_executor_membro, executor_setor = p_executor_setor, concluida_em = now(), entrega_em = coalesce(entrega_em, now())
   where id = p_id;
  if o.bem_id is not null then
    insert into bens_historico (escola_id, bem_id, tipo, descricao, custo)
    values (o.escola_id, o.bem_id, 'manutencao', 'O.S. #' || o.numero || ': ' || p_realizado, custo);
    update bens set estado = 'bom', medida_atual = coalesce(p_medida, medida_atual) where id = o.bem_id and estado in ('em_manutencao','bom','regular','ruim');
  end if;
  if o.plano_id is not null then
    select * into pl from manut_planos where id = o.plano_id;
    if pl.modalidade = 'unico' then
      update manut_planos set ativo = false, ultima_execucao = current_date where id = pl.id;
    elsif pl.tipo = 'data' then
      update manut_planos set ultima_execucao = current_date, proxima_data = current_date + coalesce(pl.frequencia, 30)::int where id = pl.id;
    else
      update manut_planos set ultima_execucao = current_date,
        proxima_medida = coalesce(p_medida, (select medida_atual from bens where id = pl.bem_id), pl.proxima_medida, 0) + coalesce(pl.frequencia, 0)
       where id = pl.id;
    end if;
  end if;
  if p_lancar and custo > 0 then
    if not tenho_perm('caixa') then raise exception 'Só a Tesouraria lança o custo no caixa (feche sem lançar e avise a Tesouraria)'; end if;
    insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, ref_id, centro_custo)
    values (o.escola_id, 'saida', custo, 'O.S. #' || o.numero || ' — ' || o.titulo, 'manutencao', 'os', o.id, o.setor);
  end if;
end $$;

-- ===== Controle de acesso (portaria) =====
alter table public.socios add column if not exists bloqueado boolean not null default false;
alter table public.socios add column if not exists bloqueio_motivo text;
create table if not exists public.pontos_acesso (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  nome text not null,
  tipos_permitidos text[] not null default '{aluno,membro,professor,funcionario,outro}',
  dias int[] not null default '{0,1,2,3,4,5,6}',          -- 0 = domingo
  hora_inicio time,
  hora_fim time,
  ativo boolean not null default true
);
create table if not exists public.acessos (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null,
  ponto_id uuid references public.pontos_acesso on delete set null,
  socio_id uuid references public.socios on delete set null,
  codigo text,
  liberado boolean not null,
  motivo text,
  por uuid default auth.uid(),
  em timestamptz not null default now()
);
create index if not exists acessos_idx on public.acessos (escola_id, em desc);

create or replace function public.validar_acesso(p_codigo text, p_ponto uuid) returns json
language plpgsql security definer set search_path = public as $$
declare pt pontos_acesso; so socios; agora timestamp := now() at time zone 'America/Sao_Paulo'; mot text := null;
begin
  if not (tenho_perm('portaria') or sou_adm_escola()) then raise exception 'Você não é responsável pela portaria'; end if;
  select * into pt from pontos_acesso where id = p_ponto and escola_id = minha_escola();
  if pt.id is null then raise exception 'Escolha o ponto de acesso'; end if;
  select * into so from socios where (codigo = p_codigo or id::text = p_codigo) and escola_id = minha_escola();
  if so.id is null then mot := 'Carteirinha não encontrada nesta escola';
  elsif not so.ativo then mot := 'Carteirinha inativa';
  elsif so.bloqueado then mot := 'Bloqueado: ' || coalesce(so.bloqueio_motivo, 'sem motivo informado');
  elsif so.validade is not null and so.validade < agora::date then mot := 'Carteirinha vencida em ' || to_char(so.validade, 'DD/MM/YYYY');
  elsif not pt.ativo then mot := 'Ponto de acesso desativado';
  elsif not (so.tipo = any(pt.tipos_permitidos)) then mot := 'Entrada não permitida para ' || so.tipo || ' neste ponto';
  elsif not (extract(dow from agora)::int = any(pt.dias)) then mot := 'Fora dos dias permitidos';
  elsif pt.hora_inicio is not null and agora::time < pt.hora_inicio then mot := 'Antes do horário (abre às ' || to_char(pt.hora_inicio, 'HH24:MI') || ')';
  elsif pt.hora_fim is not null and agora::time > pt.hora_fim then mot := 'Depois do horário (fecha às ' || to_char(pt.hora_fim, 'HH24:MI') || ')';
  end if;
  insert into acessos (escola_id, ponto_id, socio_id, codigo, liberado, motivo)
  values (minha_escola(), pt.id, so.id, left(p_codigo, 80), mot is null, coalesce(mot, 'Liberado'));
  return json_build_object('liberado', mot is null, 'motivo', coalesce(mot, 'Entrada liberada'),
    'nome', so.nome, 'tipo', so.tipo, 'turma', so.turma, 'foto', so.foto_arquivo);
end $$;

-- ===== Financeiro por centro de custo e competência =====
alter table public.lancamentos add column if not exists centro_custo text;
alter table public.lancamentos add column if not exists competencia date;
alter table public.lancamentos add column if not exists fornecedor text;

-- ===== Ficha médica (dados sensíveis: só quem tem permissão; todo acesso fica registrado) =====
alter table public.socios drop column if exists ficha_token;
-- link secreto da ficha (fica numa tabela à parte: membros comuns não enxergam)
create table if not exists public.ficha_links (
  socio_id uuid primary key references public.socios on delete cascade,
  escola_id uuid not null,
  token text not null unique default substr(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 1, 32),
  criado_em timestamptz not null default now()
);
create table if not exists public.fichas_medicas (
  socio_id uuid primary key references public.socios on delete cascade,
  escola_id uuid not null,
  tipo_sanguineo text, alergias text, medicamentos text, condicoes text,
  contato_nome text, contato_telefone text, contato_parentesco text,
  plano_saude text, plano_numero text, observacoes text,
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
create table if not exists public.fichas_acessos (
  id bigserial primary key,
  escola_id uuid, socio_id uuid, por uuid default auth.uid(), acao text, em timestamptz not null default now()
);

create or replace function public.ver_ficha(p_socio uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r json; esc uuid;
begin
  select escola_id into esc from socios where id = p_socio;
  if esc is distinct from minha_escola() or not (tenho_perm('ficha_medica') or sou_adm_escola()) then
    raise exception 'Você não tem permissão para ver fichas médicas';
  end if;
  insert into fichas_acessos (escola_id, socio_id, acao) values (esc, p_socio, 'visualizou');
  select row_to_json(f) into r from fichas_medicas f where socio_id = p_socio;
  return r;
end $$;

create or replace function public.salvar_ficha(p_socio uuid, p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare esc uuid;
begin
  select escola_id into esc from socios where id = p_socio;
  if esc is distinct from minha_escola() or not (tenho_perm('ficha_medica') or sou_adm_escola()) then
    raise exception 'Você não tem permissão para editar fichas médicas';
  end if;
  insert into fichas_medicas (socio_id, escola_id) values (p_socio, esc) on conflict (socio_id) do nothing;
  update fichas_medicas set tipo_sanguineo = p_dados->>'tipo_sanguineo', alergias = p_dados->>'alergias', medicamentos = p_dados->>'medicamentos',
    condicoes = p_dados->>'condicoes', contato_nome = p_dados->>'contato_nome', contato_telefone = p_dados->>'contato_telefone',
    contato_parentesco = p_dados->>'contato_parentesco', plano_saude = p_dados->>'plano_saude', plano_numero = p_dados->>'plano_numero',
    observacoes = p_dados->>'observacoes', atualizado_em = now(), atualizado_por = (select nome from membros where id = auth.uid())
   where socio_id = p_socio;
  insert into fichas_acessos (escola_id, socio_id, acao) values (esc, p_socio, 'editou');
end $$;

-- portal: o próprio sócio (ou responsável) abre pelo link secreto da ficha
create or replace function public.ficha_portal(p_token text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('nome', s.nome, 'turma', s.turma, 'escola', e.nome, 'cor', e.cor, 'ficha', (select row_to_json(f) from fichas_medicas f where f.socio_id = s.id))
  from ficha_links l join socios s on s.id = l.socio_id join escolas e on e.id = s.escola_id where l.token = p_token and length(p_token) >= 20;
$$;
create or replace function public.salvar_ficha_portal(p_token text, p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare so socios;
begin
  select s.* into so from ficha_links l join socios s on s.id = l.socio_id where l.token = p_token and length(p_token) >= 20;
  if so.id is null then raise exception 'Link inválido'; end if;
  insert into fichas_medicas (socio_id, escola_id) values (so.id, so.escola_id) on conflict (socio_id) do nothing;
  update fichas_medicas set tipo_sanguineo = left(p_dados->>'tipo_sanguineo', 10), alergias = left(p_dados->>'alergias', 1000),
    medicamentos = left(p_dados->>'medicamentos', 1000), condicoes = left(p_dados->>'condicoes', 1000),
    contato_nome = left(p_dados->>'contato_nome', 120), contato_telefone = left(p_dados->>'contato_telefone', 40),
    contato_parentesco = left(p_dados->>'contato_parentesco', 60), plano_saude = left(p_dados->>'plano_saude', 120),
    plano_numero = left(p_dados->>'plano_numero', 60), observacoes = left(p_dados->>'observacoes', 1000),
    atualizado_em = now(), atualizado_por = 'Portal do sócio'
   where socio_id = so.id;
  insert into fichas_acessos (escola_id, socio_id, por, acao) values (so.escola_id, so.id, null, 'editou pelo portal');
end $$;

create or replace function public.link_ficha(p_socio uuid, p_novo boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare t text; esc uuid;
begin
  if not (tenho_perm('ficha_medica') or sou_adm_escola()) then raise exception 'Sem permissão'; end if;
  select escola_id into esc from socios where id = p_socio;
  if esc is distinct from minha_escola() then raise exception 'Cadastro não encontrado'; end if;
  if p_novo then delete from ficha_links where socio_id = p_socio; end if;
  insert into ficha_links (socio_id, escola_id) values (p_socio, esc) on conflict (socio_id) do nothing;
  select token into t from ficha_links where socio_id = p_socio;
  return t;
end $$;
drop function if exists public.novo_link_ficha(uuid);

-- ===== Documentos: modelos, emissão para sócios e acervo institucional =====
alter table public.documentos drop constraint if exists documentos_tipo_check;
alter table public.documentos add constraint documentos_tipo_check check (tipo in
  ('ata','oficio','relatorio','declaracao','comunicado','projeto','documento','certidao','autorizacao','carta','estatuto','regimento','contrato','alvara'));
alter table public.documentos add column if not exists modelo boolean not null default false;
alter table public.documentos add column if not exists modelo_id uuid references public.documentos on delete set null;
alter table public.documentos add column if not exists socio_id uuid references public.socios on delete set null;
alter table public.documentos add column if not exists acervo boolean not null default false;
alter table public.documentos add column if not exists versao int not null default 1;
alter table public.documentos add column if not exists anterior uuid references public.documentos on delete set null;

-- ===== Pautas e votações =====
create table if not exists public.pautas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  reuniao_id uuid references public.reunioes on delete set null,
  titulo text not null,
  descricao text,
  ordem int not null default 100,
  status text not null default 'proposta' check (status in ('proposta','aceita','em_discussao','deliberada','rejeitada','adiada')),
  deliberacao text,
  proposto_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.votacoes (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  titulo text not null,
  descricao text,
  pauta_id uuid references public.pautas on delete set null,
  solicitacao_id uuid references public.solicitacoes on delete set null,
  secreta boolean not null default false,
  opcoes text[] not null default '{Sim,Não,Abstenção}',
  para_todos boolean not null default true,
  destino_setores text[] not null default '{}',
  fecha_em timestamptz,
  quorum int,
  status text not null default 'aberta' check (status in ('aberta','encerrada')),
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.votos (
  votacao_id uuid not null references public.votacoes on delete cascade,
  membro_id uuid not null default auth.uid() references public.membros on delete cascade,
  escola_id uuid not null default public.minha_escola(),
  opcao text not null,
  em timestamptz not null default now(),
  primary key (votacao_id, membro_id)
);

create or replace function public.votar(p_votacao uuid, p_opcao text) returns void
language plpgsql security definer set search_path = public as $$
declare v votacoes;
begin
  select * into v from votacoes where id = p_votacao and escola_id = minha_escola();
  if v.id is null then raise exception 'Votação não encontrada'; end if;
  if v.status <> 'aberta' or (v.fecha_em is not null and v.fecha_em < now()) then raise exception 'Votação encerrada'; end if;
  if not (p_opcao = any(v.opcoes)) then raise exception 'Opção inválida'; end if;
  if not exists (select 1 from membros where id = auth.uid() and ativo) then raise exception 'Só membros do grêmio votam'; end if;
  if not v.para_todos and not (meu_setor() = any(v.destino_setores)) then raise exception 'Você não participa desta votação'; end if;
  insert into votos (votacao_id, membro_id, escola_id, opcao) values (v.id, auth.uid(), v.escola_id, p_opcao)
  on conflict (votacao_id, membro_id) do update set opcao = excluded.opcao, em = now();
end $$;

create or replace function public.resultado_votacao(p_votacao uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare v votacoes;
begin
  select * into v from votacoes where id = p_votacao and escola_id = minha_escola();
  if v.id is null then raise exception 'Votação não encontrada'; end if;
  return json_build_object(
    'total', (select count(*) from votos where votacao_id = v.id),
    'eleitores', (select count(*) from membros m left join cargos c on c.id = m.cargo_id where m.escola_id = v.escola_id and m.ativo
                    and (v.para_todos or c.setor = any(v.destino_setores))),
    'contagem', (select coalesce(json_object_agg(opcao, n), '{}'::json) from (select opcao, count(*) n from votos where votacao_id = v.id group by opcao) x),
    'meu_voto', (select opcao from votos where votacao_id = v.id and membro_id = auth.uid()),
    'nominal', case when v.secreta then null else
      (select coalesce(json_agg(json_build_object('nome', m.nome, 'opcao', o.opcao) order by m.nome), '[]'::json)
         from votos o join membros m on m.id = o.membro_id where o.votacao_id = v.id) end);
end $$;

-- ===== Regras de acesso v4 =====
do $$ declare t text; begin
  foreach t in array array['os_historico','manut_planos','pontos_acesso','acessos','fichas_medicas','fichas_acessos','pautas','votacoes','votos','ficha_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute (select coalesce(string_agg(format('drop policy if exists %I on public.%I;', policyname, t), ' '), 'select 1')
               from pg_policies where schemaname = 'public' and tablename = t);
  end loop;
end $$;

drop policy if exists editar on public.ordens_servico;
drop policy if exists apagar on public.ordens_servico;
create policy editar on public.ordens_servico for update using (escola_id = minha_escola() and status not in ('concluida','cancelada')
  and (tenho_perm('manutencao') or responsavel = auth.uid() or solicitante = auth.uid() or sou_adm_escola()))
  with check (escola_id = minha_escola() and status not in ('concluida'));
create policy apagar on public.ordens_servico for delete using (escola_id = minha_escola() and status in ('aberta','aguardando_aprovacao','reaberta','cancelada')
  and (tenho_perm('manutencao') or solicitante = auth.uid() or sou_adm_escola()));
create policy ler on public.os_historico for select using (escola_id = minha_escola());

create policy ler on public.manut_planos for select using (escola_id = minha_escola());
create policy gerir on public.manut_planos for all using (escola_id = minha_escola() and (tenho_perm('manutencao') or tenho_perm('patrimonio') or sou_adm_escola()))
  with check (escola_id = minha_escola() and (tenho_perm('manutencao') or tenho_perm('patrimonio') or sou_adm_escola()));

create policy ler on public.pontos_acesso for select using (escola_id = minha_escola());
create policy gerir on public.pontos_acesso for all using (escola_id = minha_escola() and (tenho_perm('portaria') or sou_adm_escola()))
  with check (escola_id = minha_escola() and (tenho_perm('portaria') or sou_adm_escola()));
create policy ler on public.acessos for select using (escola_id = minha_escola() and (tenho_perm('portaria') or tenho_perm('ver_todas_salas') or sou_adm_escola()));

create policy ler on public.fichas_acessos for select using (escola_id = minha_escola() and (tenho_perm('ficha_medica') or sou_adm_escola()));
-- fichas_medicas: sem política de leitura direta; só pelas funções ver_ficha / salvar_ficha

create policy ler on public.pautas for select using (escola_id = minha_escola());
create policy propor on public.pautas for insert with check (escola_id = minha_escola() and proposto_por = auth.uid());
create policy gerir on public.pautas for update using (escola_id = minha_escola() and (tenho_perm('reunioes') or proposto_por = auth.uid()))
  with check (escola_id = minha_escola());
create policy apagar on public.pautas for delete using (escola_id = minha_escola() and (tenho_perm('reunioes') or (proposto_por = auth.uid() and status = 'proposta')));

create policy ler on public.votacoes for select using (escola_id = minha_escola());
create policy criar on public.votacoes for insert with check (escola_id = minha_escola() and criado_por = auth.uid() and (tenho_perm('reunioes') or sou_adm_escola()));
create policy gerir on public.votacoes for update using (escola_id = minha_escola() and (criado_por = auth.uid() or tenho_perm('reunioes'))) with check (escola_id = minha_escola());
create policy apagar on public.votacoes for delete using (escola_id = minha_escola() and criado_por = auth.uid());
create policy ler on public.votos for select using (membro_id = auth.uid());

-- novas permissões nos cargos padrão
update public.cargos c set permissoes = array(select distinct unnest(c.permissoes || x.novas))
from (values ('Presidente', '{ficha_medica}'::text[]), ('Secretário(a)-Geral', '{ficha_medica}'::text[]),
             ('Diretor(a) Social', '{ficha_medica}'::text[]), ('Diretor(a) de Esportes e Lazer', '{ficha_medica,portaria}'::text[])) x(nome, novas)
where c.nome = x.nome and not (c.permissoes @> x.novas);

grant execute on function public.ficha_portal(text) to anon;
grant execute on function public.salvar_ficha_portal(text, jsonb) to anon;

-- ---------------------------------------------------------------------
-- 18. MÓDULOS v5: responsável com acesso total, responsáveis por área,
--     catálogo de defeitos/produtos/serviços, requisição de material
--     completa, controle de ferramentas, O.S. de suporte (técnico),
--     notificações e pop-ups
-- ---------------------------------------------------------------------

-- ===== Responsáveis por área (almoxarifado, ferramentas, patrimônio, manutenção, portaria…) =====
create table if not exists public.responsaveis_area (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  area text not null,
  setor text,
  membro_id uuid references public.membros on delete cascade,
  check (setor is not null or membro_id is not null)
);
alter table public.membros add column if not exists matricula text;
alter table public.salas add column if not exists atribuicoes text;

-- O responsável da escola pode tudo no grêmio; o técnico em atendimento também (menos ficha médica).
-- Quem foi designado responsável por uma área ganha a permissão daquela área.
create or replace function public.tenho_perm(p text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare esc uuid;
begin
  if exists (select 1 from membros where id = auth.uid() and ativo and papel = 'adm_escola') then return true; end if;
  if escola_do_tecnico() is not null then return p <> 'ficha_medica'; end if;
  if exists (select 1 from membros m join cargos c on c.id = m.cargo_id
              where m.id = auth.uid() and m.ativo and p = any(c.permissoes)) then
    return true;
  end if;
  if exists (
    select 1 from membros m
      join cargos c on c.id = m.cargo_id
      join cargos tit on tit.id = c.substitui
     where m.id = auth.uid() and m.ativo and p = any(tit.permissoes)
       and exists (select 1 from membros t where t.cargo_id = tit.id and t.ativo and t.ausente)) then
    return true;
  end if;
  esc := minha_escola();
  return exists (select 1 from responsaveis_area r where r.escola_id = esc and r.area = p
                   and (r.membro_id = auth.uid() or (r.setor is not null and r.setor = meu_setor())));
end $$;

create or replace function public.minhas_permissoes() returns text[]
language plpgsql stable security definer set search_path = public as $$
declare todas text[] := '{ver_todas_salas,aprovar_presidencia,aprovar_financeiro,caixa,pdv,almoxarifado,ferramentas,atas,aprovar_atas,avisos,reunioes,demandas,esportes,eventos,campanhas,pix,patrimonio,manutencao,portaria,socios,espacos,faltas,ficha_medica}';
begin
  return array(select x from unnest(todas) x where tenho_perm(x));
end $$;

-- ===== Catálogo (grupos de defeito, defeitos, soluções, produtos e serviços pré-definidos) =====
create table if not exists public.catalogo (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  tipo text not null check (tipo in ('grupo_defeito','defeito','solucao','produto','servico')),
  nome text not null,
  grupo text,
  valor numeric(12,2),
  unidade text,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

-- ===== Requisição de material completa (atendimento parcial, devolução, sucata, fechamento) =====
alter table public.requisicoes add column if not exists os_id uuid references public.ordens_servico on delete set null;
alter table public.requisicoes add column if not exists centro_custo text;
alter table public.requisicoes add column if not exists motivo text;
alter table public.requisicoes add column if not exists atendido_por uuid;
alter table public.requisicoes add column if not exists fechada_em timestamptz;

create or replace function public.atender_requisicao(p_id uuid, p_qtds numeric[]) returns text
language plpgsql security definer set search_path = public as $$
declare r requisicoes; novos jsonb := '[]'; x jsonb; i int := 0; q numeric; sol numeric; ate numeric; tudo boolean := true; st text;
begin
  if not tenho_perm('almoxarifado') then raise exception 'Só o almoxarifado atende requisições'; end if;
  select * into r from requisicoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null or r.tipo <> 'material' or r.status not in ('pendente_almox','parcial') then raise exception 'Requisição não está aguardando atendimento'; end if;
  for x in select * from jsonb_array_elements(r.itens) loop
    i := i + 1;
    sol := coalesce((x->>'qtd')::numeric, 0); ate := coalesce((x->>'atendida')::numeric, 0);
    q := least(greatest(coalesce(p_qtds[i], 0), 0), sol - ate);
    if q > 0 and coalesce(x->>'item_id','') <> '' then
      insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id)
      values (r.escola_id, (x->>'item_id')::uuid, 'saida', q, 'Requisição #' || r.numero, r.id);
      ate := ate + q;
    end if;
    if ate < sol then tudo := false; end if;
    novos := novos || jsonb_build_array(x || jsonb_build_object('atendida', ate));
  end loop;
  st := case when tudo then 'entregue' else 'parcial' end;
  update requisicoes set itens = novos, status = st, atendido_por = auth.uid() where id = r.id;
  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao) values (r.escola_id, r.id, 'pendente_almox', case when tudo then 'atendida' else 'atendida parcialmente' end);
  return st;
end $$;

create or replace function public.devolver_requisicao(p_id uuid, p_idx int, p_qtd numeric, p_sucata boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare r requisicoes; x jsonb; ate numeric; dev numeric;
begin
  if not tenho_perm('almoxarifado') then raise exception 'Só o almoxarifado registra devoluções'; end if;
  select * into r from requisicoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null then raise exception 'Requisição não encontrada'; end if;
  x := r.itens -> (p_idx - 1);
  ate := coalesce((x->>'atendida')::numeric, 0); dev := coalesce((x->>'devolvida')::numeric, 0);
  if p_qtd <= 0 or p_qtd > ate - dev then raise exception 'Quantidade de devolução inválida (máximo %)', ate - dev; end if;
  if not p_sucata and coalesce(x->>'item_id','') <> '' then
    insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id)
    values (r.escola_id, (x->>'item_id')::uuid, 'entrada', p_qtd, 'Devolução da requisição #' || r.numero, r.id);
  end if;
  x := x || jsonb_build_object('devolvida', dev + p_qtd,
         'sucata', coalesce((x->>'sucata')::numeric, 0) + case when p_sucata then p_qtd else 0 end);
  update requisicoes set itens = jsonb_set(itens, array[(p_idx - 1)::text], x) where id = r.id;
  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao, comentario)
  values (r.escola_id, r.id, 'devolucao', case when p_sucata then 'retornou como sucata' else 'devolvido ao estoque' end, (x->>'descricao') || ': ' || p_qtd);
end $$;

create or replace function public.fechar_requisicao(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update requisicoes set status = 'fechada', fechada_em = now()
   where id = p_id and escola_id = minha_escola() and tipo = 'material' and status in ('entregue','parcial')
     and (tenho_perm('almoxarifado') or solicitante = auth.uid());
  if not found then raise exception 'Não foi possível fechar esta requisição'; end if;
end $$;

-- ===== Controle de ferramentas (entrega e retorno juntos) =====
create table if not exists public.controles_ferramentas (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  numero serial,
  membro_id uuid references public.membros on delete set null,
  pessoa_nome text not null,
  setor text,
  itens jsonb not null default '[]',      -- [{item_id, nome, qtd}]
  entrega_em timestamptz not null default now(),
  entregue_por uuid default auth.uid(),
  conserto boolean not null default false,
  obs_entrega text,
  retorno_em timestamptz,
  recebido_por uuid,
  estado_retorno text check (estado_retorno in ('bom','danificada')),
  obs_retorno text,
  status text not null default 'em_uso' check (status in ('em_uso','devolvido')),
  created_at timestamptz not null default now()
);
create or replace function public.devolver_ferramentas(p_id uuid, p_estado text, p_obs text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (tenho_perm('ferramentas') or tenho_perm('almoxarifado')) then raise exception 'Só o responsável pelas ferramentas registra o retorno'; end if;
  update controles_ferramentas set status = 'devolvido', retorno_em = now(), recebido_por = auth.uid(), estado_retorno = p_estado, obs_retorno = p_obs
   where id = p_id and escola_id = minha_escola() and status = 'em_uso';
  if not found then raise exception 'Controle não está em uso'; end if;
end $$;

-- ===== Departamentos com descrição do que fazem =====
drop function if exists public.criar_setor(text, text);
create or replace function public.criar_setor(p_setor text, p_nome text, p_atribuicoes text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not sou_adm_escola() then raise exception 'Só o responsável da escola cria departamentos'; end if;
  if p_setor !~ '^[a-z0-9_]{3,30}$' then raise exception 'Código do departamento inválido'; end if;
  if exists (select 1 from salas where escola_id = minha_escola() and setor = p_setor) then raise exception 'Esse departamento já existe'; end if;
  insert into salas (escola_id, nome, tipo, setor, criado_por, descricao, atribuicoes)
  values (minha_escola(), p_nome, 'setor', p_setor, null, left(p_atribuicoes, 140), p_atribuicoes);
end $$;
do $$ begin if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'setores_da_escola' and pg_get_function_result(p.oid) not like '%atribuicoes%') then drop function public.setores_da_escola(); end if; end $$;
create or replace function public.setores_da_escola() returns table (setor text, nome text, atribuicoes text, sala_id uuid)
language sql stable security definer set search_path = public as $$
  select s.setor, s.nome, s.atribuicoes, s.id from salas s where s.escola_id = minha_escola() and s.tipo = 'setor' order by s.nome;
$$;
create or replace function public.editar_setor(p_setor text, p_nome text, p_atribuicoes text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not sou_adm_escola() then raise exception 'Sem permissão'; end if;
  update salas set nome = p_nome, atribuicoes = p_atribuicoes, descricao = left(p_atribuicoes, 140)
   where escola_id = minha_escola() and tipo = 'setor' and setor = p_setor;
end $$;

-- ===== Notificações internas =====
create table if not exists public.notificacoes (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid,
  para uuid not null,
  titulo text not null,
  texto text,
  link text,
  tipo text not null default 'info',
  lida boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notificacoes_para_idx on public.notificacoes (para, lida, created_at desc);
create or replace function public.notificar(p_escola uuid, p_para uuid, p_titulo text, p_texto text, p_link text default null, p_tipo text default 'info', p_so_responsavel boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_para is not null then
    insert into notificacoes (escola_id, para, titulo, texto, link, tipo) values (p_escola, p_para, p_titulo, p_texto, p_link, p_tipo);
  else
    insert into notificacoes (escola_id, para, titulo, texto, link, tipo)
    select p_escola, m.id, p_titulo, p_texto, p_link, p_tipo from membros m
     where m.escola_id = p_escola and m.ativo and (not p_so_responsavel or m.papel = 'adm_escola');
  end if;
end $$;
revoke execute on function public.notificar(uuid, uuid, text, text, text, text, boolean) from public, anon, authenticated;

-- ===== O.S. de suporte (Avaplix) e acesso técnico vinculado à O.S. =====
create table if not exists public.os_suporte (
  id uuid primary key default gen_random_uuid(),
  numero serial,
  escola_id uuid not null references public.escolas on delete cascade,
  chamado_id uuid references public.chamados on delete set null,
  tipo text not null default 'defeito' check (tipo in ('defeito','duvida','cadastro','treinamento','configuracao','outro')),
  titulo text not null,
  descricao text,
  status text not null default 'aberta' check (status in ('aberta','em_atendimento','concluida','cancelada')),
  aberta_por uuid default auth.uid(),
  tecnico uuid,
  solucao text,
  inicio_atendimento timestamptz,
  concluida_em timestamptz,
  created_at timestamptz not null default now()
);
alter table public.acesso_tecnico add column if not exists os_id uuid references public.os_suporte on delete set null;

-- chamado de problema/defeito abre O.S. de suporte automaticamente; dúvida e sugestão não
alter table public.chamados drop constraint if exists chamados_tipo_check;
create or replace function public.chamado_gera_os() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if new.tipo in ('problema','defeito') then
    insert into os_suporte (escola_id, chamado_id, tipo, titulo, descricao, aberta_por)
    values (new.escola_id, new.id, 'defeito', new.assunto, new.texto, new.autor) returning numero into n;
    insert into chamado_mensagens (chamado_id, escola_id, autor, da_equipe, texto)
    values (new.id, new.escola_id, null, true, 'O.S. de suporte nº ' || n || ' aberta automaticamente. Um técnico da Avaplix vai atender.');
  end if;
  return new;
end $$;
drop trigger if exists chamados_os on public.chamados;
create trigger chamados_os after insert on public.chamados for each row execute function public.chamado_gera_os();

create or replace function public.abrir_os_suporte(p_escola uuid, p_tipo text, p_titulo text, p_descricao text, p_chamado uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (equipe_pode('suporte') or equipe_pode('acessar_escolas')) then raise exception 'Só a equipe Avaplix abre O.S. de suporte'; end if;
  insert into os_suporte (escola_id, chamado_id, tipo, titulo, descricao) values (p_escola, p_chamado, p_tipo, p_titulo, p_descricao) returning numero into n;
  if p_chamado is not null then
    insert into chamado_mensagens (chamado_id, escola_id, autor, da_equipe, texto) values (p_chamado, p_escola, auth.uid(), true, 'O.S. de suporte nº ' || n || ' aberta.');
  end if;
  return n;
end $$;

drop function if exists public.entrar_como_tecnico(uuid, text);
create or replace function public.entrar_como_tecnico(p_escola uuid, p_os int) returns void
language plpgsql security definer set search_path = public as $$
declare o os_suporte; nome text;
begin
  if not equipe_pode('acessar_escolas') then raise exception 'Você não tem permissão de acesso técnico'; end if;
  select * into o from os_suporte where numero = p_os and escola_id = p_escola;
  if o.id is null then raise exception 'O.S. de suporte nº % não existe para esta escola', p_os; end if;
  if o.status not in ('aberta','em_atendimento') then raise exception 'A O.S. nº % está %', p_os, o.status; end if;
  select p.nome into nome from platform_admins p where p.user_id = auth.uid();
  insert into acesso_tecnico (user_id, escola_id, motivo, os_id) values (auth.uid(), p_escola, 'O.S. nº ' || p_os || ' — ' || o.titulo, o.id)
  on conflict (user_id) do update set escola_id = excluded.escola_id, motivo = excluded.motivo, os_id = excluded.os_id, inicio = now();
  update os_suporte set status = 'em_atendimento', tecnico = auth.uid(), inicio_atendimento = coalesce(inicio_atendimento, now()) where id = o.id;
  insert into log_acoes (escola_id, tabela, operacao, registro_id, por) values (p_escola, 'acesso_tecnico', 'ENTROU', 'O.S. ' || p_os, auth.uid());
  perform notificar(p_escola, null, 'Técnico Avaplix na sua escola',
    nome || ' entrou no sistema da escola para atender a O.S. de suporte nº ' || p_os || ' (' || o.titulo || ').', '#/suporte', 'tecnico', true);
end $$;

create or replace function public.sair_modo_tecnico() returns void
language plpgsql security definer set search_path = public as $$
declare esc uuid; nome text;
begin
  delete from acesso_tecnico where user_id = auth.uid() returning escola_id into esc;
  if esc is not null then
    select p.nome into nome from platform_admins p where p.user_id = auth.uid();
    insert into log_acoes (escola_id, tabela, operacao, registro_id, por) values (esc, 'acesso_tecnico', 'SAIU', null, auth.uid());
    perform notificar(esc, null, 'Técnico Avaplix saiu', nome || ' encerrou o acesso técnico à escola.', null, 'tecnico', true);
  end if;
end $$;

create or replace function public.tecnicos_presentes() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('nome', p.nome, 'os', o.numero, 'titulo', o.titulo, 'desde', t.inicio)), '[]'::json)
  from acesso_tecnico t join platform_admins p on p.user_id = t.user_id left join os_suporte o on o.id = t.os_id
  where t.escola_id = minha_escola() and t.user_id <> auth.uid();
$$;

create or replace function public.concluir_os_suporte(p_id uuid, p_solucao text) returns void
language plpgsql security definer set search_path = public as $$
declare o os_suporte;
begin
  if not (equipe_pode('suporte') or equipe_pode('acessar_escolas')) then raise exception 'Sem permissão'; end if;
  if coalesce(trim(p_solucao),'') = '' then raise exception 'Descreva a solução'; end if;
  update os_suporte set status = 'concluida', solucao = p_solucao, concluida_em = now(), tecnico = coalesce(tecnico, auth.uid())
   where id = p_id and status in ('aberta','em_atendimento') returning * into o;
  if o.id is null then raise exception 'O.S. não está aberta'; end if;
  if o.chamado_id is not null then
    insert into chamado_mensagens (chamado_id, escola_id, autor, da_equipe, texto)
    values (o.chamado_id, o.escola_id, auth.uid(), true, 'O.S. de suporte nº ' || o.numero || ' concluída: ' || p_solucao);
  end if;
  perform notificar(o.escola_id, null, 'Suporte concluído', 'O.S. de suporte nº ' || o.numero || ' foi concluída.', '#/suporte', 'info', true);
end $$;

-- avisa quem abriu o chamado quando a Avaplix responde
create or replace function public.avisar_resposta_chamado() returns trigger
language plpgsql security definer set search_path = public as $$
declare c chamados;
begin
  if new.da_equipe and new.autor is not null then
    select * into c from chamados where id = new.chamado_id;
    if c.autor is not null then perform notificar(c.escola_id, c.autor, 'Resposta do suporte', c.assunto, '#/suporte/' || c.id, 'suporte'); end if;
  end if;
  return new;
end $$;
drop trigger if exists chamado_msg_aviso on public.chamado_mensagens;
create trigger chamado_msg_aviso after insert on public.chamado_mensagens for each row execute function public.avisar_resposta_chamado();

-- ===== Pop-ups da Avaplix (manutenção, aviso, cobrança, notificação, atualização…) =====
create table if not exists public.popups (
  id uuid primary key default gen_random_uuid(),
  tipo text not null default 'aviso' check (tipo in ('manutencao','aviso','cobranca','notificacao','atualizacao','outro')),
  titulo text not null,
  mensagem text not null,
  para_todas boolean not null default true,
  escola_id uuid references public.escolas on delete cascade,
  so_responsavel boolean not null default false,
  inicio timestamptz not null default now(),
  fim timestamptz,
  bloqueante boolean not null default false,
  link text,
  ativo boolean not null default true,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.popup_lidos (
  popup_id uuid references public.popups on delete cascade,
  user_id uuid not null default auth.uid(),
  em timestamptz not null default now(),
  primary key (popup_id, user_id)
);

-- ===== Regras de acesso v5 =====
do $$ declare t text; begin
  foreach t in array array['responsaveis_area','catalogo','controles_ferramentas','notificacoes','os_suporte','popups','popup_lidos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute (select coalesce(string_agg(format('drop policy if exists %I on public.%I;', policyname, t), ' '), 'select 1')
               from pg_policies where schemaname = 'public' and tablename = t);
  end loop;
end $$;

create policy ler on public.responsaveis_area for select using (escola_id = minha_escola());
create policy gerir on public.responsaveis_area for all using (escola_id = minha_escola() and sou_adm_escola()) with check (escola_id = minha_escola() and sou_adm_escola());

create policy ler on public.catalogo for select using (escola_id = minha_escola());
create policy gerir on public.catalogo for all using (escola_id = minha_escola() and (tenho_perm('manutencao') or tenho_perm('almoxarifado')))
  with check (escola_id = minha_escola() and (tenho_perm('manutencao') or tenho_perm('almoxarifado')));

create policy ler on public.controles_ferramentas for select using (escola_id = minha_escola());
create policy entregar on public.controles_ferramentas for insert with check (escola_id = minha_escola() and (tenho_perm('ferramentas') or tenho_perm('almoxarifado')) and status = 'em_uso');
create policy editar on public.controles_ferramentas for update using (escola_id = minha_escola() and status = 'em_uso' and (tenho_perm('ferramentas') or tenho_perm('almoxarifado')))
  with check (escola_id = minha_escola());
create policy apagar on public.controles_ferramentas for delete using (escola_id = minha_escola() and status = 'em_uso' and (tenho_perm('ferramentas') or tenho_perm('almoxarifado')));

create policy ler on public.notificacoes for select using (para = auth.uid());
create policy marcar on public.notificacoes for update using (para = auth.uid()) with check (para = auth.uid());
create policy apagar on public.notificacoes for delete using (para = auth.uid());

create policy ler on public.os_suporte for select using (escola_id = minha_escola() or sou_superadm());
create policy editar on public.os_suporte for update using (equipe_pode('suporte') or equipe_pode('acessar_escolas'))
  with check (equipe_pode('suporte') or equipe_pode('acessar_escolas'));

create policy ler on public.popups for select using (sou_superadm() or (ativo and inicio <= now() and (fim is null or fim > now())
  and (para_todas or escola_id = minha_escola()) and (not so_responsavel or sou_adm_escola())));
create policy gerir on public.popups for all using (equipe_pode('suporte') or equipe_pode('escolas')) with check (equipe_pode('suporte') or equipe_pode('escolas'));
create policy ler on public.popup_lidos for select using (user_id = auth.uid());
create policy marcar on public.popup_lidos for insert with check (user_id = auth.uid());

-- quem cuida do almoxarifado também cuida das ferramentas
update public.cargos set permissoes = permissoes || '{ferramentas}'::text[]
 where 'almoxarifado' = any(permissoes) and not ('ferramentas' = any(permissoes));

-- =====================================================================
-- v6: COMPRAS COMPLETAS, FORNECEDORES, LOTES, UNIDADES, ASSINATURAS
-- =====================================================================

-- ===== Assinatura de cada membro (desenhada no Perfil) =====
alter table public.membros add column if not exists assinatura_img text;
create or replace function public.salvar_assinatura(p_img text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_img is not null and (p_img not like 'data:image/%' or length(p_img) > 80000) then
    raise exception 'Assinatura inválida (imagem muito grande)';
  end if;
  update membros set assinatura_img = p_img where id = auth.uid();
end $$;

-- toda aprovação/decisão guarda quem assinou, o cargo, a imagem da assinatura e um código de conferência
alter table public.aprovacoes add column if not exists assinante_nome text;
alter table public.aprovacoes add column if not exists assinante_cargo text;
alter table public.aprovacoes add column if not exists assinatura text;
alter table public.aprovacoes add column if not exists codigo text;
alter table public.solicitacao_historico add column if not exists assinante_nome text;
alter table public.solicitacao_historico add column if not exists assinante_cargo text;
alter table public.solicitacao_historico add column if not exists assinatura text;
alter table public.solicitacao_historico add column if not exists codigo text;

create or replace function public.assinar() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  select mb.nome, mb.assinatura_img, coalesce(c.nome, case when mb.papel = 'adm_escola' then 'Responsável da escola' end) as cargo
    into m from membros mb left join cargos c on c.id = mb.cargo_id where mb.id = auth.uid();
  if m.nome is null then
    select pa.nome, null::text as assinatura_img, 'Técnico Avaplix' as cargo into m from platform_admins pa where pa.user_id = auth.uid();
  end if;
  new.assinante_nome := m.nome;
  new.assinante_cargo := m.cargo;
  new.assinatura := m.assinatura_img;
  new.codigo := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  return new;
end $$;
drop trigger if exists aprovacoes_assinar on public.aprovacoes;
create trigger aprovacoes_assinar before insert on public.aprovacoes for each row execute function public.assinar();
drop trigger if exists solhist_assinar on public.solicitacao_historico;
create trigger solhist_assinar before insert on public.solicitacao_historico for each row execute function public.assinar();

-- ===== Fornecedores (cadastro completo, loja física e/ou online) =====
create table if not exists public.fornecedores (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  nome text not null,
  razao_social text,
  tipo_pessoa text not null default 'pj' check (tipo_pessoa in ('pj','pf')),
  documento text,
  inscricao_estadual text,
  canal text not null default 'fisica' check (canal in ('fisica','online','ambos')),
  plataforma text,
  url text,
  telefone text, whatsapp text, email text, contato text,
  cep text, logradouro text, numero text, complemento text, bairro text, cidade text, uf text,
  horario text, pix text, categorias text, obs text,
  saldo_credito numeric(12,2) not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

-- preço atual de cada material em cada fornecedor (o último pago ou alterado)
create table if not exists public.precos_fornecedor (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  item_id uuid not null references public.itens on delete cascade,
  fornecedor_id uuid not null references public.fornecedores on delete cascade,
  valor numeric(12,4) not null,
  unidade text,
  atualizado_em timestamptz not null default now(),
  por uuid default auth.uid(),
  unique (item_id, fornecedor_id)
);

-- ===== Material completo: código, marca, foto, unidades de baixa, exige O.S. =====
alter table public.itens add column if not exists codigo text;
alter table public.itens add column if not exists descricao text;
alter table public.itens add column if not exists marca text;
alter table public.itens add column if not exists modelo text;
alter table public.itens add column if not exists foto_arquivo uuid references public.arquivos on delete set null;
alter table public.itens add column if not exists conversoes jsonb not null default '[]'; -- [{unidade:'saco', fator:50}] 1 saco = 50 da unidade de estoque
alter table public.itens add column if not exists unidade_baixa text;   -- padrão na requisição de material
alter table public.itens add column if not exists unidade_compra text;  -- padrão na compra
alter table public.itens add column if not exists exige_os boolean not null default false;
alter table public.itens add column if not exists fornecedor_padrao uuid references public.fornecedores on delete set null;
alter table public.itens add column if not exists ativo boolean not null default true;

-- fator de uma unidade do item (1 para a unidade de estoque)
create or replace function public.fator_unidade(p_item uuid, p_unidade text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select case when p_unidade is null or p_unidade = i.unidade then 1
                 else (select (c->>'fator')::numeric from jsonb_array_elements(i.conversoes) c where c->>'unidade' = p_unidade limit 1) end
       from itens i where i.id = p_item), 1);
$$;

-- ===== Lotes: cada compra recebida vira um lote com seu preço (o preço antigo não muda) =====
create table if not exists public.lotes (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  item_id uuid not null references public.itens on delete cascade,
  pedido_id uuid,
  fornecedor_id uuid references public.fornecedores on delete set null,
  marca text,
  valor_unit numeric(12,4) not null default 0,   -- por unidade de estoque
  qtd_inicial numeric(12,2) not null,
  saldo numeric(12,2) not null,
  origem text,
  entrada_em timestamptz not null default now()
);
create index if not exists lotes_item_idx on public.lotes (item_id, entrada_em);
alter table public.movimentos add column if not exists lote_id uuid references public.lotes on delete set null;
alter table public.movimentos add column if not exists valor_unit numeric(12,4);

create or replace function public.aplicar_movimento() returns trigger
language plpgsql security definer set search_path = public as $$
declare q numeric; resta numeric; l record; usa numeric;
begin
  select quantidade into q from itens where id = new.item_id for update;
  if new.tipo = 'entrada' then q := q + new.quantidade;
  elsif new.tipo = 'saida' then q := q - new.quantidade;
  else q := new.quantidade; end if;
  if q < 0 then raise exception 'Estoque insuficiente'; end if;
  update itens set quantidade = q where id = new.item_id;

  if new.lote_id is not null then
    if new.tipo = 'entrada' then update lotes set saldo = saldo + new.quantidade where id = new.lote_id;
    elsif new.tipo = 'saida' then
      update lotes set saldo = saldo - new.quantidade where id = new.lote_id and saldo >= new.quantidade;
      if not found then raise exception 'O lote escolhido não tem saldo suficiente'; end if;
    end if;
  elsif new.tipo = 'saida' then
    -- sem lote escolhido: sai do mais antigo primeiro
    resta := new.quantidade;
    for l in select id, saldo from lotes where item_id = new.item_id and saldo > 0 order by entrada_em for update loop
      exit when resta <= 0;
      usa := least(l.saldo, resta);
      update lotes set saldo = saldo - usa where id = l.id;
      resta := resta - usa;
    end loop;
  elsif new.tipo = 'ajuste' then
    -- contagem real menor que o somado nos lotes: tira dos mais antigos
    resta := coalesce((select sum(saldo) from lotes where item_id = new.item_id), 0) - q;
    for l in select id, saldo from lotes where item_id = new.item_id and saldo > 0 order by entrada_em for update loop
      exit when resta <= 0;
      usa := least(l.saldo, resta);
      update lotes set saldo = saldo - usa where id = l.id;
      resta := resta - usa;
    end loop;
  end if;
  return new;
end $$;

-- ===== Requisição de compra completa =====
alter table public.requisicoes add column if not exists destino text;          -- material, patrimonio, ferramenta, materia_prima, projeto, outro
alter table public.requisicoes add column if not exists projeto text;
alter table public.requisicoes add column if not exists solicitacao_id uuid references public.solicitacoes on delete set null;
alter table public.requisicoes add column if not exists necessario_ate date;
alter table public.requisicoes add column if not exists prioridade text not null default 'normal';
alter table public.requisicoes add column if not exists precisa_escola boolean not null default false;

create table if not exists public.pedidos_compra (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  requisicao_id uuid not null references public.requisicoes on delete cascade,
  fornecedor_id uuid references public.fornecedores on delete set null,
  fornecedor_nome text,
  numero_pedido text,
  data_compra date not null default current_date,
  forma_pagamento text not null default 'pix' check (forma_pagamento in ('dinheiro','pix','cartao_credito','cartao_debito','boleto','transferencia','credito_loja','outros')),
  pagamento_obs text,
  recurso text not null default 'caixa' check (recurso in ('caixa','verba','doacao','patrocinio','outros')),
  recurso_obs text,
  modalidade text not null check (modalidade in ('presencial','retirada','entrega')),
  valor_itens numeric(12,2) not null default 0,
  frete numeric(12,2) not null default 0,
  desconto numeric(12,2) not null default 0,
  valor_total numeric(12,2) not null default 0,
  prazo_entrega date,
  local_retirada text,
  rastreio text,
  status text not null default 'aguardando_entrega' check (status in ('aguardando_retirada','aguardando_entrega','recebido_parcial','recebido','cancelado')),
  nf_numero text,
  nf_arquivo uuid references public.arquivos on delete set null,
  sem_nf boolean not null default false,
  recebido_por text,
  recebido_em date,
  conferido text check (conferido in ('completo','incompleto')),
  obs_recebimento text,
  avaliacao int check (avaliacao between 1 and 5),
  lancamento_id uuid,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.compra_itens (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  pedido_id uuid not null references public.pedidos_compra on delete cascade,
  requisicao_id uuid not null references public.requisicoes on delete cascade,
  idx int not null,                -- posição do item na requisição (1, 2, 3…)
  item_id uuid references public.itens on delete set null,
  descricao text not null,
  marca text,
  unidade text,
  fator numeric(12,4) not null default 1,
  qtd numeric(12,2) not null,
  valor_unit numeric(12,4) not null default 0,
  recebida numeric(12,2) not null default 0,
  devolvida numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists compra_itens_item_idx on public.compra_itens (item_id, created_at desc);

create table if not exists public.devolucoes_fornecedor (
  id uuid primary key default gen_random_uuid(),
  escola_id uuid not null default public.minha_escola(),
  pedido_id uuid not null references public.pedidos_compra on delete cascade,
  compra_item_id uuid not null references public.compra_itens on delete cascade,
  qtd numeric(12,2) not null,
  motivo text not null,
  reembolso text not null check (reembolso in ('dinheiro','credito_loja','troca','nenhum')),
  valor numeric(12,2) not null default 0,
  previsto_em date,
  status text not null default 'aguardando' check (status in ('aguardando','concluida')),
  concluida_em timestamptz,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.lancamentos add column if not exists recurso text;

-- quem pode comprar: Financeiro / Tesouraria
create or replace function public.posso_comprar() returns boolean
language sql stable security definer set search_path = public as $$
  select tenho_perm('aprovar_financeiro') or tenho_perm('caixa');
$$;

-- avisa quem decide a próxima etapa
create or replace function public.avisar_etapa_requisicao(r requisicoes) returns void
language plpgsql security definer set search_path = public as $$
declare perm text; m record; tit text := 'Requisição de compra nº ' || r.numero; lk text := '#/requisicoes/' || r.id;
begin
  perm := case r.status when 'pendente_presidencia' then 'aprovar_presidencia' when 'pendente_financeiro' then 'aprovar_financeiro'
                        when 'aprovada' then 'aprovar_financeiro' else null end;
  if r.status = 'pendente_escola' then
    perform notificar(r.escola_id, null, tit || ' aguarda sua aprovação', r.titulo, lk, 'compra', true);
  elsif perm is not null then
    for m in select mb.id from membros mb where mb.escola_id = r.escola_id and mb.ativo loop
      if exists (select 1 from membros x join cargos c on c.id = x.cargo_id where x.id = m.id and perm = any(c.permissoes))
         or exists (select 1 from responsaveis_area ra where ra.escola_id = r.escola_id and ra.area = perm and ra.membro_id = m.id) then
        perform notificar(r.escola_id, m.id, case when r.status = 'aprovada' then tit || ' aprovada — pode comprar' else tit || ' aguarda sua aprovação' end, r.titulo, lk, 'compra');
      end if;
    end loop;
  end if;
  if r.solicitante is not null and r.solicitante <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000') then
    perform notificar(r.escola_id, r.solicitante, tit || ': ' || r.status, r.titulo, lk, 'compra');
  end if;
end $$;
revoke execute on function public.avisar_etapa_requisicao(requisicoes) from public, anon, authenticated;

-- Nova requisição: material exige O.S. quando algum item pede; compra começa na Presidência
create or replace function public.nova_requisicao() returns trigger
language plpgsql security definer set search_path = public as $$
declare nomes text;
begin
  new.solicitante := auth.uid();
  new.setor := coalesce(new.setor, meu_setor());
  new.status := case new.tipo when 'material' then 'pendente_almox' else 'pendente_presidencia' end;
  new.precisa_escola := false;
  if new.tipo = 'material' then
    -- fator de cada item conforme a unidade escolhida
    new.itens := coalesce((select jsonb_agg(x || jsonb_build_object('fator', fator_unidade(nullif(x->>'item_id','')::uuid, x->>'unidade')))
                             from jsonb_array_elements(new.itens) x), '[]');
    select string_agg(i.nome, ', ') into nomes from itens i
     where i.exige_os and i.id in (select nullif(x->>'item_id','')::uuid from jsonb_array_elements(new.itens) x);
    if nomes is not null and new.os_id is null then
      raise exception 'Estes materiais só saem com ordem de serviço: %. Informe a O.S.', nomes;
    end if;
  end if;
  new.valor_total := coalesce((select sum(coalesce((x->>'qtd')::numeric,0) * coalesce((x->>'valor')::numeric,0))
                                 from jsonb_array_elements(new.itens) x), 0);
  return new;
end $$;

create or replace function public.requisicao_criada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'compra' then perform avisar_etapa_requisicao(new); end if;
  return new;
end $$;
drop trigger if exists requisicoes_criada on public.requisicoes;
create trigger requisicoes_criada after insert on public.requisicoes for each row execute function public.requisicao_criada();

-- Aprovar / recusar. O Financeiro pode mandar para o responsável da escola mesmo abaixo do limite.
drop function if exists public.decidir_requisicao(uuid, boolean, text);
create or replace function public.decidir_requisicao(p_id uuid, p_aprovar boolean, p_comentario text default null, p_enviar_escola boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare r requisicoes; novo text; lim numeric;
begin
  select * into r from requisicoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null then raise exception 'Requisição não encontrada'; end if;
  if not p_aprovar and coalesce(trim(p_comentario),'') = '' then raise exception 'Informe o motivo da recusa'; end if;

  if r.status = 'pendente_almox' then
    if not tenho_perm('almoxarifado') then raise exception 'Só o almoxarifado decide esta etapa'; end if;
    if p_aprovar then
      return atender_requisicao(p_id, array(select coalesce((it->>'qtd')::numeric, 0) from jsonb_array_elements(r.itens) it));
    end if;
  elsif r.status = 'pendente_presidencia' then
    if not tenho_perm('aprovar_presidencia') then raise exception 'Só a Presidência decide esta etapa'; end if;
    novo := 'pendente_financeiro';
  elsif r.status = 'pendente_financeiro' then
    if not tenho_perm('aprovar_financeiro') then raise exception 'Só o Financeiro decide esta etapa'; end if;
    select limite_aprovacao into lim from escolas where id = r.escola_id;
    novo := case when r.valor_total > lim or p_enviar_escola then 'pendente_escola' else 'aprovada' end;
    if p_enviar_escola then update requisicoes set precisa_escola = true where id = r.id; end if;
  elsif r.status = 'pendente_escola' then
    if not sou_adm_escola() then raise exception 'Só o responsável da escola decide esta etapa'; end if;
    novo := 'aprovada';
  else
    raise exception 'Esta requisição não está aguardando aprovação';
  end if;

  if not p_aprovar then novo := 'recusada'; end if;
  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao, comentario)
  values (r.escola_id, r.id, r.status, case when p_aprovar then 'aprovada' else 'recusada' end, p_comentario);
  update requisicoes set status = novo where id = r.id returning * into r;
  perform avisar_etapa_requisicao(r);
  return novo;
end $$;

-- Financeiro ajusta itens/valores antes de comprar (cotação). Só enquanto aprovada.
create or replace function public.cotar_requisicao(p_id uuid, p_itens jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r requisicoes;
begin
  if not posso_comprar() then raise exception 'Só o Financeiro/Tesouraria faz a cotação'; end if;
  select * into r from requisicoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null or r.tipo <> 'compra' or r.status not in ('aprovada','em_compra') then raise exception 'A requisição precisa estar aprovada'; end if;
  if jsonb_array_length(p_itens) <> jsonb_array_length(r.itens) then raise exception 'Não é permitido incluir ou tirar itens depois de aprovada'; end if;
  update requisicoes set itens = p_itens where id = r.id;
end $$;

-- Atualiza (ou cria) o preço de um material num fornecedor
create or replace function public.atualizar_preco(p_item uuid, p_fornecedor uuid, p_valor numeric, p_unidade text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (posso_comprar() or tenho_perm('almoxarifado')) then raise exception 'Sem permissão'; end if;
  insert into precos_fornecedor (escola_id, item_id, fornecedor_id, valor, unidade)
  values (minha_escola(), p_item, p_fornecedor, p_valor, p_unidade)
  on conflict (item_id, fornecedor_id) do update set valor = excluded.valor, unidade = excluded.unidade, atualizado_em = now(), por = auth.uid();
end $$;

-- Recebe itens de um pedido: cria um lote por item (com o preço desta compra) e dá entrada no estoque
create or replace function public._receber_itens(p_pedido uuid, p_qtds numeric[]) returns boolean
language plpgsql security definer set search_path = public as $$
declare p pedidos_compra; ci record; k int := 0; q numeric; lid uuid; tudo boolean := true;
begin
  select * into p from pedidos_compra where id = p_pedido;
  for ci in select * from compra_itens where pedido_id = p_pedido order by idx loop
    k := k + 1;
    q := least(greatest(coalesce(p_qtds[k], 0), 0), ci.qtd - ci.recebida);
    if q > 0 then
      if ci.item_id is not null then
        insert into lotes (escola_id, item_id, pedido_id, fornecedor_id, marca, valor_unit, qtd_inicial, saldo, origem)
        values (p.escola_id, ci.item_id, p.id, p.fornecedor_id, ci.marca, ci.valor_unit / nullif(ci.fator, 0), q * ci.fator, 0,
                'Pedido ' || coalesce(p.numero_pedido, '') || ' — ' || coalesce(p.fornecedor_nome, ''))
        returning id into lid;
        insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id, lote_id, valor_unit)
        values (p.escola_id, ci.item_id, 'entrada', q * ci.fator,
                'Compra recebida — req. nº ' || (select numero from requisicoes where id = p.requisicao_id), p.requisicao_id, lid, ci.valor_unit / nullif(ci.fator, 0));
      end if;
      update compra_itens set recebida = recebida + q where id = ci.id;
    end if;
    if ci.recebida + q < ci.qtd then tudo := false; end if;
  end loop;
  return tudo;
end $$;
revoke execute on function public._receber_itens(uuid, numeric[]) from public, anon, authenticated;

-- status da requisição conforme os pedidos
create or replace function public._status_compra(p_req uuid) returns text
language plpgsql security definer set search_path = public as $$
declare r requisicoes; n int; comprados int; st text;
begin
  select * into r from requisicoes where id = p_req;
  n := jsonb_array_length(r.itens);
  select count(distinct ci.idx) into comprados from compra_itens ci join pedidos_compra p on p.id = ci.pedido_id
   where ci.requisicao_id = p_req and p.status <> 'cancelado';
  if comprados = 0 then st := 'aprovada';
  elsif comprados < n then st := 'em_compra';
  elsif exists (select 1 from pedidos_compra where requisicao_id = p_req and status in ('aguardando_retirada','aguardando_entrega','recebido_parcial')) then st := 'comprada';
  else st := 'recebida'; end if;
  update requisicoes set status = st,
    valor_pago = (select sum(valor_total) from pedidos_compra where requisicao_id = p_req and status <> 'cancelado')
   where id = p_req;
  return st;
end $$;
revoke execute on function public._status_compra(uuid) from public, anon, authenticated;

-- Registrar uma compra (um pedido de um fornecedor com parte ou todos os itens da requisição)
-- p_dados: fornecedor_id, fornecedor_nome, numero_pedido, data_compra, forma_pagamento, pagamento_obs, recurso, recurso_obs,
--          modalidade, frete, desconto, prazo_entrega, local_retirada, rastreio, nf_numero, nf_arquivo, sem_nf, recebido_por
-- p_itens: [{idx, item_id, descricao, marca, unidade, qtd, valor_unit, atualizar_preco}]
create or replace function public.registrar_pedido(p_req uuid, p_dados jsonb, p_itens jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare r requisicoes; p pedidos_compra; x jsonb; v_item uuid; v_fator numeric; tot numeric := 0; forn fornecedores; lanc uuid; cat text; tudo boolean;
begin
  if not posso_comprar() then raise exception 'Só o Financeiro/Tesouraria registra compras'; end if;
  select * into r from requisicoes where id = p_req and escola_id = minha_escola() for update;
  if r.id is null or r.tipo <> 'compra' or r.status not in ('aprovada','em_compra') then raise exception 'A requisição precisa estar aprovada para comprar'; end if;
  if jsonb_array_length(coalesce(p_itens, '[]')) = 0 then raise exception 'Escolha pelo menos um item para este pedido'; end if;
  if coalesce(p_dados->>'modalidade','') not in ('presencial','retirada','entrega') then raise exception 'Informe se foi compra presencial, retirada ou entrega'; end if;
  if (p_dados->>'modalidade') = 'presencial' and coalesce(p_dados->>'nf_numero','') = '' and not coalesce((p_dados->>'sem_nf')::boolean, false) then
    raise exception 'Compra presencial: informe o número da nota fiscal (ou marque "sem nota fiscal")';
  end if;
  if (p_dados->>'modalidade') = 'entrega' and coalesce(p_dados->>'prazo_entrega','') = '' then raise exception 'Informe o prazo de entrega'; end if;

  if nullif(p_dados->>'fornecedor_id','') is not null then
    select * into forn from fornecedores where id = (p_dados->>'fornecedor_id')::uuid and escola_id = r.escola_id;
    if forn.id is null then raise exception 'Fornecedor inválido'; end if;
  elsif coalesce(trim(p_dados->>'fornecedor_nome'),'') = '' then
    raise exception 'Informe o fornecedor (cadastrado ou não)';
  end if;

  insert into pedidos_compra (escola_id, requisicao_id, fornecedor_id, fornecedor_nome, numero_pedido, data_compra, forma_pagamento, pagamento_obs,
     recurso, recurso_obs, modalidade, frete, desconto, prazo_entrega, local_retirada, rastreio, nf_numero, nf_arquivo, sem_nf, status)
  values (r.escola_id, r.id, forn.id, coalesce(forn.nome, trim(p_dados->>'fornecedor_nome')), nullif(trim(p_dados->>'numero_pedido'),''),
     coalesce(nullif(p_dados->>'data_compra','')::date, current_date), coalesce(nullif(p_dados->>'forma_pagamento',''), 'pix'), nullif(p_dados->>'pagamento_obs',''),
     coalesce(nullif(p_dados->>'recurso',''), 'caixa'), nullif(p_dados->>'recurso_obs',''), p_dados->>'modalidade',
     coalesce(nullif(p_dados->>'frete','')::numeric, 0), coalesce(nullif(p_dados->>'desconto','')::numeric, 0),
     nullif(p_dados->>'prazo_entrega','')::date,
     coalesce(nullif(p_dados->>'local_retirada',''), case when forn.id is not null then concat_ws(', ', nullif(concat_ws(' ', forn.logradouro, forn.numero), ''), forn.bairro, forn.cidade) end),
     nullif(p_dados->>'rastreio',''), nullif(p_dados->>'nf_numero',''), nullif(p_dados->>'nf_arquivo','')::uuid, coalesce((p_dados->>'sem_nf')::boolean, false),
     case p_dados->>'modalidade' when 'retirada' then 'aguardando_retirada' else 'aguardando_entrega' end)
  returning * into p;

  cat := case when r.destino in ('patrimonio','ferramenta','materia_prima') then r.destino else 'material' end;
  for x in select * from jsonb_array_elements(p_itens) loop
    if (x->>'idx')::int < 1 or (x->>'idx')::int > jsonb_array_length(r.itens) then raise exception 'Item inválido'; end if;
    if exists (select 1 from compra_itens ci join pedidos_compra pp on pp.id = ci.pedido_id
                where ci.requisicao_id = r.id and ci.idx = (x->>'idx')::int and pp.status <> 'cancelado' and pp.id <> p.id) then
      raise exception 'O item "%" já está em outro pedido', x->>'descricao';
    end if;
    if coalesce((x->>'qtd')::numeric, 0) <= 0 then raise exception 'Quantidade inválida em "%"', x->>'descricao'; end if;
    v_item := nullif(x->>'item_id','')::uuid;
    if v_item is null then
      -- material novo: já entra no cadastro (estoque zero até chegar)
      insert into itens (escola_id, nome, categoria, unidade, marca, fornecedor_padrao)
      values (r.escola_id, x->>'descricao', cat, coalesce(nullif(x->>'unidade',''), 'un'), nullif(x->>'marca',''), forn.id)
      returning id into v_item;
      v_fator := 1;
    else
      v_fator := fator_unidade(v_item, nullif(x->>'unidade',''));
    end if;
    insert into compra_itens (escola_id, pedido_id, requisicao_id, idx, item_id, descricao, marca, unidade, fator, qtd, valor_unit)
    values (r.escola_id, p.id, r.id, (x->>'idx')::int, v_item, x->>'descricao', nullif(x->>'marca',''), nullif(x->>'unidade',''), v_fator,
            (x->>'qtd')::numeric, coalesce((x->>'valor_unit')::numeric, 0));
    tot := tot + (x->>'qtd')::numeric * coalesce((x->>'valor_unit')::numeric, 0);
    if forn.id is not null and coalesce((x->>'atualizar_preco')::boolean, true) then
      insert into precos_fornecedor (escola_id, item_id, fornecedor_id, valor, unidade)
      values (r.escola_id, v_item, forn.id, coalesce((x->>'valor_unit')::numeric, 0), nullif(x->>'unidade',''))
      on conflict (item_id, fornecedor_id) do update set valor = excluded.valor, unidade = excluded.unidade, atualizado_em = now(), por = auth.uid();
    end if;
    -- marca o item da requisição com o pedido
    update requisicoes set itens = jsonb_set(itens, array[((x->>'idx')::int - 1)::text],
        (itens -> ((x->>'idx')::int - 1)) || jsonb_build_object('pedido_id', p.id, 'item_id', v_item)) where id = r.id;
  end loop;

  update pedidos_compra set valor_itens = tot, valor_total = tot + frete - desconto where id = p.id returning * into p;

  -- pagamento: crédito na loja não sai do caixa
  if p.forma_pagamento = 'credito_loja' then
    if forn.id is null or forn.saldo_credito < p.valor_total then raise exception 'Saldo de crédito na loja insuficiente'; end if;
    update fornecedores set saldo_credito = saldo_credito - p.valor_total where id = forn.id;
  elsif p.valor_total > 0 then
    insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, ref_id, nota_arquivo, fornecedor, centro_custo, recurso)
    values (r.escola_id, 'saida', p.valor_total, 'Compra req. nº ' || r.numero || ' — pedido ' || coalesce(p.numero_pedido, 's/ nº') || ' (' || p.fornecedor_nome || ')',
            'compras', 'compra', r.id, p.nf_arquivo, p.fornecedor_nome, coalesce(r.setor, 'tesouraria'), p.recurso)
    returning id into lanc;
    update pedidos_compra set lancamento_id = lanc where id = p.id;
  end if;

  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao, comentario)
  values (r.escola_id, r.id, 'compra', 'compra registrada',
          'Pedido ' || coalesce(p.numero_pedido, 's/ nº') || ' — ' || p.fornecedor_nome || ' — ' || to_char(p.valor_total, 'FM999G999G990D00'));

  -- presencial: já chega com a nota → entra no estoque na hora
  if p.modalidade = 'presencial' then
    tudo := _receber_itens(p.id, array(select qtd from compra_itens where pedido_id = p.id order by idx));
    update pedidos_compra set status = 'recebido', recebido_em = p.data_compra, conferido = 'completo',
           recebido_por = coalesce(nullif(p_dados->>'recebido_por',''), (select nome from membros where id = auth.uid())) where id = p.id;
  end if;
  perform _status_compra(r.id);
  return p.id;
end $$;

-- Recebimento (retirada ou entrega). Nota fiscal é obrigatória, a menos que marque "sem nota fiscal".
-- p_dados: recebido_por, recebido_em, nf_numero, nf_arquivo, sem_nf, conferido, obs, avaliacao
create or replace function public.receber_pedido(p_pedido uuid, p_dados jsonb, p_qtds numeric[]) returns text
language plpgsql security definer set search_path = public as $$
declare p pedidos_compra; tudo boolean; st text;
begin
  if not (posso_comprar() or tenho_perm('almoxarifado')) then raise exception 'Só Financeiro, Tesouraria ou almoxarifado recebem compras'; end if;
  select * into p from pedidos_compra where id = p_pedido and escola_id = minha_escola() for update;
  if p.id is null or p.status not in ('aguardando_retirada','aguardando_entrega','recebido_parcial') then raise exception 'Este pedido não está aguardando recebimento'; end if;
  if coalesce(p_dados->>'recebido_por','') = '' then raise exception 'Informe quem recebeu / buscou'; end if;
  if not coalesce((p_dados->>'sem_nf')::boolean, false) and coalesce(p_dados->>'nf_numero', p.nf_numero, '') = '' then
    raise exception 'Informe o número da nota fiscal (ou marque "sem nota fiscal")';
  end if;
  if not coalesce((p_dados->>'sem_nf')::boolean, false) and nullif(p_dados->>'nf_arquivo','') is null and p.nf_arquivo is null then
    raise exception 'Envie a foto da nota fiscal (ou marque "sem nota fiscal")';
  end if;
  tudo := _receber_itens(p.id, p_qtds);
  st := case when tudo then 'recebido' else 'recebido_parcial' end;
  update pedidos_compra set status = st,
    recebido_por = p_dados->>'recebido_por',
    recebido_em = coalesce(nullif(p_dados->>'recebido_em','')::date, current_date),
    nf_numero = coalesce(nullif(p_dados->>'nf_numero',''), nf_numero),
    nf_arquivo = coalesce(nullif(p_dados->>'nf_arquivo','')::uuid, nf_arquivo),
    sem_nf = coalesce((p_dados->>'sem_nf')::boolean, false),
    conferido = case when tudo and coalesce(p_dados->>'conferido','completo') = 'completo' then 'completo' else 'incompleto' end,
    obs_recebimento = nullif(p_dados->>'obs',''),
    avaliacao = nullif(p_dados->>'avaliacao','')::int
   where id = p.id;
  if p.lancamento_id is not null and nullif(p_dados->>'nf_arquivo','') is not null then
    update lancamentos set nota_arquivo = (p_dados->>'nf_arquivo')::uuid where id = p.lancamento_id and nota_arquivo is null;
  end if;
  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao, comentario)
  values (p.escola_id, p.requisicao_id, 'recebimento', case when tudo then 'recebido' else 'recebido parcialmente' end,
          'Pedido ' || coalesce(p.numero_pedido, 's/ nº') || ' — recebido por ' || (p_dados->>'recebido_por') ||
          case when coalesce((p_dados->>'sem_nf')::boolean, false) then ' — sem nota fiscal' else ' — NF ' || coalesce(nullif(p_dados->>'nf_numero',''), p.nf_numero) end);
  perform _status_compra(p.requisicao_id);
  return st;
end $$;

-- Cancelar um pedido que ainda não chegou (estorna o caixa ou devolve o crédito)
create or replace function public.cancelar_pedido(p_pedido uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare p pedidos_compra; idxs int[];
begin
  if not posso_comprar() then raise exception 'Sem permissão'; end if;
  if coalesce(trim(p_motivo),'') = '' then raise exception 'Informe o motivo'; end if;
  select * into p from pedidos_compra where id = p_pedido and escola_id = minha_escola() for update;
  if p.id is null or p.status not in ('aguardando_retirada','aguardando_entrega') then raise exception 'Só dá para cancelar pedido que ainda não foi recebido'; end if;
  update pedidos_compra set status = 'cancelado', obs_recebimento = 'Cancelado: ' || p_motivo where id = p.id;
  if p.lancamento_id is not null then
    insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, estorno_de, fornecedor, recurso)
    select escola_id, 'entrada', valor, 'Estorno: ' || descricao || ' (pedido cancelado — ' || p_motivo || ')', categoria, 'estorno', id, fornecedor, recurso
      from lancamentos where id = p.lancamento_id and not estornado;
    update lancamentos set estornado = true where id = p.lancamento_id;
  end if;
  if p.forma_pagamento = 'credito_loja' and p.fornecedor_id is not null then
    update fornecedores set saldo_credito = saldo_credito + p.valor_total where id = p.fornecedor_id;
  end if;
  select array_agg(idx) into idxs from compra_itens where pedido_id = p.id;
  update requisicoes set itens = (select jsonb_agg(case when ord::int = any(idxs) then e - 'pedido_id' else e end order by ord)
                                    from jsonb_array_elements(itens) with ordinality t(e, ord))
   where id = p.requisicao_id;
  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao, comentario)
  values (p.escola_id, p.requisicao_id, 'compra', 'pedido cancelado', coalesce(p.numero_pedido, 's/ nº') || ' — ' || p_motivo);
  perform _status_compra(p.requisicao_id);
end $$;

-- Devolução ao fornecedor (defeito, errado, sobrou…): reembolso em dinheiro, crédito na loja, troca ou nada
create or replace function public.devolver_ao_fornecedor(p_item uuid, p_qtd numeric, p_motivo text, p_reembolso text, p_valor numeric default null, p_previsto date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare ci compra_itens; p pedidos_compra; d uuid; val numeric; l record; resta numeric; usa numeric;
begin
  if not (posso_comprar() or tenho_perm('almoxarifado')) then raise exception 'Sem permissão'; end if;
  select * into ci from compra_itens where id = p_item and escola_id = minha_escola() for update;
  if ci.id is null then raise exception 'Item não encontrado'; end if;
  select * into p from pedidos_compra where id = ci.pedido_id;
  if coalesce(trim(p_motivo),'') = '' then raise exception 'Informe o motivo da devolução'; end if;
  if p_qtd <= 0 or p_qtd > ci.recebida - ci.devolvida then raise exception 'Quantidade inválida (máximo %)', ci.recebida - ci.devolvida; end if;
  if p_reembolso not in ('dinheiro','credito_loja','troca','nenhum') then raise exception 'Escolha o tipo de reembolso'; end if;
  if p_reembolso = 'credito_loja' and p.fornecedor_id is null then raise exception 'Crédito na loja só para fornecedor cadastrado'; end if;
  val := coalesce(p_valor, p_qtd * ci.valor_unit);
  -- tira do estoque: primeiro do lote desta compra
  if ci.item_id is not null then
    resta := p_qtd * ci.fator;
    for l in select id, saldo from lotes where pedido_id = p.id and item_id = ci.item_id and saldo > 0 order by entrada_em loop
      exit when resta <= 0;
      usa := least(l.saldo, resta);
      insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id, lote_id)
      values (ci.escola_id, ci.item_id, 'saida', usa, 'Devolução ao fornecedor: ' || p_motivo, ci.requisicao_id, l.id);
      resta := resta - usa;
    end loop;
    if resta > 0 then
      insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id)
      values (ci.escola_id, ci.item_id, 'saida', resta, 'Devolução ao fornecedor: ' || p_motivo, ci.requisicao_id);
    end if;
  end if;
  update compra_itens set devolvida = devolvida + p_qtd where id = ci.id;
  insert into devolucoes_fornecedor (escola_id, pedido_id, compra_item_id, qtd, motivo, reembolso, valor, previsto_em, status, concluida_em)
  values (ci.escola_id, p.id, ci.id, p_qtd, p_motivo, p_reembolso, val, p_previsto,
          case when p_reembolso in ('credito_loja','nenhum') then 'concluida' else 'aguardando' end,
          case when p_reembolso in ('credito_loja','nenhum') then now() end)
  returning id into d;
  if p_reembolso = 'credito_loja' then update fornecedores set saldo_credito = saldo_credito + val where id = p.fornecedor_id; end if;
  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao, comentario)
  values (ci.escola_id, ci.requisicao_id, 'devolucao', 'em devolução ao fornecedor', ci.descricao || ': ' || p_qtd || ' — ' || p_motivo || ' — ' ||
          case p_reembolso when 'dinheiro' then 'loja vai devolver o dinheiro' when 'credito_loja' then 'ficou como crédito na loja' when 'troca' then 'troca pelo mesmo item' else 'sem reembolso' end);
  return d;
end $$;

-- Concluir devolução: dinheiro voltou (entra no caixa) ou a troca chegou (volta ao estoque com o mesmo preço)
create or replace function public.concluir_devolucao(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d devolucoes_fornecedor; ci compra_itens; p pedidos_compra; lid uuid;
begin
  if not (posso_comprar() or tenho_perm('almoxarifado')) then raise exception 'Sem permissão'; end if;
  select * into d from devolucoes_fornecedor where id = p_id and escola_id = minha_escola() for update;
  if d.id is null or d.status <> 'aguardando' then raise exception 'Devolução já concluída'; end if;
  select * into ci from compra_itens where id = d.compra_item_id;
  select * into p from pedidos_compra where id = d.pedido_id;
  if d.reembolso = 'dinheiro' then
    if not posso_comprar() then raise exception 'Só o Financeiro registra o dinheiro devolvido'; end if;
    insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, ref_id, fornecedor, recurso)
    values (d.escola_id, 'entrada', d.valor, 'Reembolso de devolução — ' || ci.descricao || ' (' || p.fornecedor_nome || ')', 'compras', 'compra', p.requisicao_id, p.fornecedor_nome, p.recurso);
  elsif d.reembolso = 'troca' and ci.item_id is not null then
    insert into lotes (escola_id, item_id, pedido_id, fornecedor_id, marca, valor_unit, qtd_inicial, saldo, origem)
    values (d.escola_id, ci.item_id, p.id, p.fornecedor_id, ci.marca, ci.valor_unit / nullif(ci.fator, 0), d.qtd * ci.fator, 0, 'Troca — ' || p.fornecedor_nome)
    returning id into lid;
    insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id, lote_id)
    values (d.escola_id, ci.item_id, 'entrada', d.qtd * ci.fator, 'Troca recebida do fornecedor', ci.requisicao_id, lid);
    update compra_itens set devolvida = devolvida - d.qtd where id = ci.id;
  end if;
  update devolucoes_fornecedor set status = 'concluida', concluida_em = now() where id = d.id;
end $$;

-- Requisição de material: escolhe o lote (estoque antigo ou novo) e respeita a unidade de baixa
drop function if exists public.atender_requisicao(uuid, numeric[]);
create or replace function public.atender_requisicao(p_id uuid, p_qtds numeric[], p_lotes uuid[] default null) returns text
language plpgsql security definer set search_path = public as $$
declare r requisicoes; novos jsonb := '[]'; x jsonb; i int := 0; q numeric; sol numeric; ate numeric; tudo boolean := true; st text; fat numeric; lt uuid; vu numeric;
begin
  if not tenho_perm('almoxarifado') then raise exception 'Só o almoxarifado atende requisições'; end if;
  select * into r from requisicoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null or r.tipo <> 'material' or r.status not in ('pendente_almox','parcial') then raise exception 'Requisição não está aguardando atendimento'; end if;
  for x in select * from jsonb_array_elements(r.itens) loop
    i := i + 1;
    sol := coalesce((x->>'qtd')::numeric, 0); ate := coalesce((x->>'atendida')::numeric, 0);
    fat := coalesce(nullif(x->>'fator','')::numeric, 1);
    q := least(greatest(coalesce(p_qtds[i], 0), 0), sol - ate);
    lt := case when p_lotes is not null and array_length(p_lotes, 1) >= i then p_lotes[i] end;
    if lt is not null and not exists (select 1 from lotes where id = lt and item_id = nullif(x->>'item_id','')::uuid) then lt := null; end if;
    if q > 0 and coalesce(x->>'item_id','') <> '' then
      vu := (select valor_unit from lotes where id = lt);
      insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id, lote_id, valor_unit)
      values (r.escola_id, (x->>'item_id')::uuid, 'saida', q * fat, 'Requisição #' || r.numero || coalesce(' (' || (x->>'unidade') || ')', ''), r.id, lt, vu);
      ate := ate + q;
      if lt is not null then x := x || jsonb_build_object('lote_id', lt); end if;
    end if;
    if ate < sol then tudo := false; end if;
    novos := novos || jsonb_build_array(x || jsonb_build_object('atendida', ate));
  end loop;
  st := case when tudo then 'entregue' else 'parcial' end;
  update requisicoes set itens = novos, status = st, atendido_por = auth.uid() where id = r.id;
  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao) values (r.escola_id, r.id, 'pendente_almox', case when tudo then 'atendida' else 'atendida parcialmente' end);
  if r.solicitante is not null then
    perform notificar(r.escola_id, r.solicitante, 'Requisição de material nº ' || r.numero || (case when tudo then ' atendida' else ' atendida parcialmente' end), r.titulo, '#/requisicoes/' || r.id, 'material');
  end if;
  return st;
end $$;

create or replace function public.devolver_requisicao(p_id uuid, p_idx int, p_qtd numeric, p_sucata boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare r requisicoes; x jsonb; ate numeric; dev numeric; fat numeric; lt uuid;
begin
  if not tenho_perm('almoxarifado') then raise exception 'Só o almoxarifado registra devoluções'; end if;
  select * into r from requisicoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null then raise exception 'Requisição não encontrada'; end if;
  x := r.itens -> (p_idx - 1);
  ate := coalesce((x->>'atendida')::numeric, 0); dev := coalesce((x->>'devolvida')::numeric, 0);
  fat := coalesce(nullif(x->>'fator','')::numeric, 1);
  lt := nullif(x->>'lote_id','')::uuid;
  if lt is not null and not exists (select 1 from lotes where id = lt) then lt := null; end if;
  if p_qtd <= 0 or p_qtd > ate - dev then raise exception 'Quantidade de devolução inválida (máximo %)', ate - dev; end if;
  if not p_sucata and coalesce(x->>'item_id','') <> '' then
    insert into movimentos (escola_id, item_id, tipo, quantidade, motivo, requisicao_id, lote_id)
    values (r.escola_id, (x->>'item_id')::uuid, 'entrada', p_qtd * fat, 'Devolução da requisição #' || r.numero, r.id, lt);
  end if;
  x := x || jsonb_build_object('devolvida', dev + p_qtd,
         'sucata', coalesce((x->>'sucata')::numeric, 0) + case when p_sucata then p_qtd else 0 end);
  update requisicoes set itens = jsonb_set(itens, array[(p_idx - 1)::text], x) where id = r.id;
  insert into aprovacoes (escola_id, requisicao_id, etapa, decisao, comentario)
  values (r.escola_id, r.id, 'devolucao', case when p_sucata then 'retornou como sucata' else 'devolvido ao estoque' end, (x->>'descricao') || ': ' || p_qtd);
end $$;

-- Itens abaixo do mínimo (para gerar requisição de compra num toque)
create or replace function public.itens_para_comprar() returns table (item_id uuid, nome text, unidade text, quantidade numeric, minimo numeric, ultimo_fornecedor uuid, ultimo_fornecedor_nome text, ultimo_valor numeric, ultima_unidade text)
language sql stable security definer set search_path = public as $$
  select i.id, i.nome, i.unidade, i.quantidade, i.minimo, u.fornecedor_id, u.fornecedor_nome, u.valor_unit, u.unidade
    from itens i
    left join lateral (select p.fornecedor_id, p.fornecedor_nome, ci.valor_unit, ci.unidade from compra_itens ci join pedidos_compra p on p.id = ci.pedido_id
                        where ci.item_id = i.id and p.status <> 'cancelado' order by p.data_compra desc, ci.created_at desc limit 1) u on true
   where i.escola_id = minha_escola() and i.ativo and i.minimo > 0 and i.quantidade <= i.minimo
   order by i.nome;
$$;

-- ===== Carteirinha: todo membro do grêmio já tem a sua =====
create or replace function public.carteirinha_do_membro() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from socios where membro_id = new.id) then
      insert into socios (escola_id, nome, tipo, matricula, turma, membro_id)
      values (new.escola_id, new.nome, 'membro', new.matricula, new.turma, new.id);
    end if;
  else
    update socios set nome = new.nome, matricula = coalesce(new.matricula, matricula), turma = coalesce(new.turma, turma),
                      ativo = case when new.ativo then ativo else false end
     where membro_id = new.id;
    if not found and new.ativo then
      insert into socios (escola_id, nome, tipo, matricula, turma, membro_id)
      values (new.escola_id, new.nome, 'membro', new.matricula, new.turma, new.id);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists membros_carteirinha on public.membros;
create trigger membros_carteirinha after insert or update of nome, matricula, turma, ativo on public.membros
  for each row execute function public.carteirinha_do_membro();
insert into public.socios (escola_id, nome, tipo, matricula, turma, membro_id)
select m.escola_id, m.nome, 'membro', m.matricula, m.turma, m.id from public.membros m
 where m.ativo and not exists (select 1 from public.socios s where s.membro_id = m.id);

create or replace function public.minha_carteirinha() returns socios
language sql stable security definer set search_path = public as $$
  select * from socios where membro_id = auth.uid() order by created_at limit 1;
$$;

-- ===== Reservas: qualquer membro pede, a Presidência aprova, com dados completos =====
create or replace function public.nova_solicitacao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.solicitante := auth.uid();
  new.setor := coalesce(new.setor, meu_setor());
  new.status := 'pendente'; new.etapa := 0;
  new.etapas := case new.tipo
    when 'orcamento' then '{financeiro,presidencia}'::text[]
    when 'despesa' then '{presidencia,financeiro}'::text[]
    when 'projeto' then '{presidencia,escola}'::text[]
    else '{presidencia}'::text[] end;
  if new.tipo = 'reserva' then
    if new.espaco_id is null or new.inicio is null or new.fim is null or new.fim <= new.inicio then
      raise exception 'Informe o espaço, o início e o fim da reserva';
    end if;
    if new.inicio < now() - interval '10 minutes' then raise exception 'A reserva precisa ser para uma data futura'; end if;
    if coalesce(new.dados->>'finalidade','') = '' or coalesce(new.dados->>'responsavel','') = '' or coalesce(new.dados->>'contato','') = ''
       or coalesce(nullif(new.dados->>'participantes','')::int, 0) <= 0 then
      raise exception 'Preencha finalidade, responsável no local, contato e número de pessoas';
    end if;
    if exists (select 1 from espacos e where e.id = new.espaco_id and e.capacidade is not null and e.capacidade < (new.dados->>'participantes')::int) then
      raise exception 'O número de pessoas passa da capacidade do espaço';
    end if;
    if reserva_conflita(new.espaco_id, new.inicio, new.fim) then raise exception 'Este espaço já está reservado nesse horário'; end if;
  end if;
  if new.tipo = 'despesa' and coalesce(new.valor, 0) <= 0 then raise exception 'Informe o valor da despesa'; end if;
  if new.tipo = 'orcamento' and jsonb_array_length(coalesce(new.dados->'itens', '[]')) = 0 and coalesce(new.valor, 0) <= 0 then
    raise exception 'Detalhe o orçamento: itens e valores';
  end if;
  return new;
end $$;
update public.solicitacoes set etapas = '{presidencia}' where tipo = 'reserva' and status = 'pendente' and etapas = '{espacos}';

create or replace function public.decidir_solicitacao(p_id uuid, p_aprovar boolean, p_comentario text default null)
returns text language plpgsql security definer set search_path = public as $$
declare r solicitacoes; et text; novo text;
begin
  select * into r from solicitacoes where id = p_id and escola_id = minha_escola() for update;
  if r.id is null or r.status <> 'pendente' then raise exception 'Esta solicitação não está aguardando decisão'; end if;
  et := r.etapas[r.etapa + 1];
  if (et = 'presidencia' and not tenho_perm('aprovar_presidencia'))
     or (et = 'financeiro' and not tenho_perm('aprovar_financeiro'))
     or (et = 'escola' and not sou_adm_escola())
     or (et = 'espacos' and not (tenho_perm('espacos') or sou_adm_escola())) then
    raise exception 'Você não decide esta etapa';
  end if;
  if not p_aprovar and coalesce(trim(p_comentario),'') = '' then raise exception 'Informe o motivo da recusa'; end if;
  insert into solicitacao_historico (escola_id, solicitacao_id, etapa, decisao, comentario)
  values (r.escola_id, r.id, et, case when p_aprovar then 'aprovada' else 'recusada' end, p_comentario);
  if not p_aprovar then
    update solicitacoes set status = 'recusada' where id = r.id;
    perform notificar(r.escola_id, r.solicitante, 'Solicitação nº ' || r.numero || ' recusada', r.titulo || ' — ' || p_comentario, '#/solicitacoes/' || r.id, 'solicitacao');
    return 'recusada';
  end if;
  if r.etapa + 1 >= array_length(r.etapas, 1) then
    if r.tipo = 'reserva' and reserva_conflita(r.espaco_id, r.inicio, r.fim, r.id) then
      raise exception 'Já existe uma reserva aprovada nesse horário';
    end if;
    update solicitacoes set status = 'aprovada', etapa = etapa + 1 where id = r.id;
    if r.tipo = 'despesa' then
      insert into lancamentos (escola_id, tipo, valor, descricao, categoria, origem, ref_id, nota_arquivo)
      values (r.escola_id, 'saida', r.valor, 'Despesa #' || r.numero || ' — ' || r.titulo, 'despesas', 'despesa', r.id,
              (select id from arquivos where id = r.anexo));
    end if;
    perform notificar(r.escola_id, r.solicitante, 'Solicitação nº ' || r.numero || ' aprovada', r.titulo, '#/solicitacoes/' || r.id, 'solicitacao');
    novo := 'aprovada';
  else
    update solicitacoes set etapa = etapa + 1 where id = r.id; novo := 'pendente';
  end if;
  return novo;
end $$;

-- ===== Regras de acesso v6 =====
do $$ declare t text; begin
  foreach t in array array['fornecedores','precos_fornecedor','lotes','pedidos_compra','compra_itens','devolucoes_fornecedor'] loop
    execute format('alter table public.%I enable row level security', t);
    execute (select coalesce(string_agg(format('drop policy if exists %I on public.%I;', policyname, t), ' '), 'select 1')
               from pg_policies where schemaname = 'public' and tablename = t);
    execute format('create policy ler on public.%I for select using (escola_id = public.minha_escola())', t);
  end loop;
end $$;
create policy gerir on public.fornecedores for all
  using (escola_id = minha_escola() and (posso_comprar() or tenho_perm('almoxarifado')))
  with check (escola_id = minha_escola() and (posso_comprar() or tenho_perm('almoxarifado')));
-- o saldo de crédito na loja só muda pelas funções
create or replace function public.proteger_fornecedor() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated','anon') and new.saldo_credito is distinct from old.saldo_credito then
    new.saldo_credito := old.saldo_credito;
  end if;
  return new;
end $$;
drop trigger if exists fornecedores_proteger on public.fornecedores;
create trigger fornecedores_proteger before update on public.fornecedores for each row execute function public.proteger_fornecedor();
create or replace function public.fornecedor_novo() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated','anon') then new.saldo_credito := 0; end if;
  return new;
end $$;
drop trigger if exists fornecedores_novo on public.fornecedores;
create trigger fornecedores_novo before insert on public.fornecedores for each row execute function public.fornecedor_novo();
-- pedidos: só dá para completar dados (rastreio, prazo, nº do pedido) direto; o resto é pelas funções
create policy completar on public.pedidos_compra for update using (escola_id = minha_escola() and posso_comprar()) with check (escola_id = minha_escola());
create or replace function public.proteger_pedido() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated','anon') then
    if (to_jsonb(new) - '{numero_pedido,prazo_entrega,rastreio,local_retirada,pagamento_obs,recurso_obs}'::text[])
       is distinct from (to_jsonb(old) - '{numero_pedido,prazo_entrega,rastreio,local_retirada,pagamento_obs,recurso_obs}'::text[]) then
      raise exception 'Use as opções da tela para alterar este pedido';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists pedidos_proteger on public.pedidos_compra;
create trigger pedidos_proteger before update on public.pedidos_compra for each row execute function public.proteger_pedido();

revoke execute on function public.fornecedor_novo() from public, anon, authenticated;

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

-- avisa a API do Supabase para enxergar as funções novas na hora
notify pgrst, 'reload schema';

-- =====================================================================
--  FIM. Depois de rodar, siga o passo "Criar o Super ADM" do README.
-- =====================================================================
