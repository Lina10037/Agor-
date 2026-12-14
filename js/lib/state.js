// Estado da sessão: quem está logado, escola, cargo e permissões.
import { sb, q, rpc } from './supa.js';

export const S = {
  user: null, membro: null, escola: null, cargo: null,
  perms: new Set(), superadm: false, adm: false,
  equipe: null, tecnico: null,
};

export const pode = p => S.perms.has(p);
// Permissões da equipe Avaplix: escolas, acessar_escolas, suporte, cobranca, equipe
export const eqPode = p => !!S.equipe?.ativo && S.equipe.permissoes.includes(p);

export const FUNCOES_EQUIPE = {
  admin: { nome: 'Administrador', perms: ['escolas', 'acessar_escolas', 'suporte', 'cobranca', 'equipe'] },
  tecnico: { nome: 'Técnico', perms: ['acessar_escolas', 'suporte'] },
  suporte: { nome: 'Atendimento / suporte', perms: ['suporte'] },
  financeiro: { nome: 'Financeiro', perms: ['cobranca'] },
};
export const PERMS_EQUIPE = {
  escolas: 'Cadastrar e gerenciar escolas', acessar_escolas: 'Acessar escolas como técnico',
  suporte: 'Atender chamados de suporte', cobranca: 'Planos, limites e cobranças', equipe: 'Gerenciar a equipe Avaplix',
};
export const ehAdm = () => S.adm;

export const SETORES = {
  presidencia: 'Presidência', secretaria: 'Secretaria', tesouraria: 'Tesouraria', imprensa: 'Imprensa e Comunicação',
  cultura: 'Cultura e Arte', esportes: 'Esportes e Lazer', social: 'Social', ambiente: 'Meio Ambiente e Saúde',
  eventos: 'Eventos e Políticas Educacionais',
};

export const PERMISSOES = {
  ver_todas_salas: 'Ver todas as salas', aprovar_presidencia: 'Aprovar requisições (Presidência)',
  aprovar_financeiro: 'Aprovar compras (Financeiro)', caixa: 'Lançar no caixa', pdv: 'Usar o PDV',
  almoxarifado: 'Gerir almoxarifado', ferramentas: 'Controle de ferramentas', atas: 'Escrever atas', aprovar_atas: 'Aprovar atas', avisos: 'Publicar avisos',
  reunioes: 'Convocar reuniões', demandas: 'Responder demandas', esportes: 'Gerir esportes', eventos: 'Gerir eventos',
  campanhas: 'Gerir campanhas', pix: 'Cadastrar chave Pix',
  patrimonio: 'Gerir patrimônio', manutencao: 'Gerir ordens de serviço', portaria: 'Portaria (confirmar presenças)',
  socios: 'Cadastro e carteirinhas', espacos: 'Aprovar reservas de espaço', faltas: 'Analisar faltas', ficha_medica: 'Ver e editar fichas médicas',
};

let cacheMembros = null;
export async function membrosDaEscola(force = false) {
  if (!cacheMembros || force) {
    cacheMembros = await q(sb.from('membros').select('id,nome,usuario,cargo_id,ativo,papel,turma').eq('ativo', true).order('nome'));
  }
  return cacheMembros;
}
export const nomeMembro = (lista, id) => lista.find(m => m.id === id)?.nome || '—';

export async function carregarSessao() {
  const { data } = await sb.auth.getSession();
  S.user = data.session?.user || null;
  if (!S.user) return false;
  const [eqRows, membro, tec] = await Promise.all([
    q(sb.from('platform_admins').select('*').eq('user_id', S.user.id)),
    q(sb.from('membros').select('*').eq('id', S.user.id).maybeSingle()),
    q(sb.from('acesso_tecnico').select('*').eq('user_id', S.user.id).maybeSingle()),
  ]);
  S.equipe = eqRows[0]?.ativo ? eqRows[0] : null;
  S.superadm = !!S.equipe;
  S.membro = membro && membro.ativo ? membro : null;
  S.tecnico = S.equipe && !S.membro && tec ? tec : null;
  S.adm = S.membro?.papel === 'adm_escola' || !!S.tecnico;
  S.escola = null; S.cargo = null; S.perms = new Set();
  cacheMembros = null;
  if (S.tecnico) {
    // técnico da Avaplix trabalhando dentro da escola (age como responsável)
    S.membro = { id: S.user.id, escola_id: S.tecnico.escola_id, nome: `${S.equipe.nome} (técnico Avaplix)`, papel: 'adm_escola',
      ativo: true, ausente: false, trocar_senha: false, usuario: S.equipe.usuario };
  }
  if (S.membro) {
    const [escola, cargo, perms] = await Promise.all([
      q(sb.from('escolas').select('*').eq('id', S.membro.escola_id).single()),
      S.membro.cargo_id ? q(sb.from('cargos').select('*').eq('id', S.membro.cargo_id).maybeSingle()) : null,
      rpc('minhas_permissoes'),
    ]);
    S.escola = escola; S.cargo = cargo; S.perms = new Set(perms || []);
    if (escola?.cor) document.documentElement.style.setProperty('--brand', escola.cor);
  } else {
    document.documentElement.style.setProperty('--brand', '#2f6fed');
  }
  return !!S.equipe || !!S.membro;
}

export async function atualizarPermissoes() {
  if (S.membro) S.perms = new Set((await rpc('minhas_permissoes')) || []);
}
