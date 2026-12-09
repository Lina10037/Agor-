// Estado da sessão: quem está logado, escola, cargo e permissões.
import { sb, q, rpc } from './supa.js';

export const S = {
  user: null, membro: null, escola: null, cargo: null,
  perms: new Set(), superadm: false, adm: false,
};

export const pode = p => S.perms.has(p);
export const ehAdm = () => S.adm;

export const SETORES = {
  presidencia: 'Presidência', secretaria: 'Secretaria', tesouraria: 'Tesouraria', imprensa: 'Imprensa e Comunicação',
  cultura: 'Cultura e Arte', esportes: 'Esportes e Lazer', social: 'Social', ambiente: 'Meio Ambiente e Saúde',
  eventos: 'Eventos e Políticas Educacionais',
};

export const PERMISSOES = {
  ver_todas_salas: 'Ver todas as salas', aprovar_presidencia: 'Aprovar requisições (Presidência)',
  aprovar_financeiro: 'Aprovar compras (Financeiro)', caixa: 'Lançar no caixa', pdv: 'Usar o PDV',
  almoxarifado: 'Gerir almoxarifado', atas: 'Escrever atas', aprovar_atas: 'Aprovar atas', avisos: 'Publicar avisos',
  reunioes: 'Convocar reuniões', demandas: 'Responder demandas', esportes: 'Gerir esportes', eventos: 'Gerir eventos',
  campanhas: 'Gerir campanhas', pix: 'Cadastrar chave Pix',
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
  const [admRows, membro] = await Promise.all([
    q(sb.from('platform_admins').select('user_id').eq('user_id', S.user.id)),
    q(sb.from('membros').select('*').eq('id', S.user.id).maybeSingle()),
  ]);
  S.superadm = admRows.length > 0;
  S.membro = membro && membro.ativo ? membro : null;
  S.adm = S.membro?.papel === 'adm_escola';
  S.escola = null; S.cargo = null; S.perms = new Set();
  cacheMembros = null;
  if (S.membro) {
    const [escola, cargo, perms] = await Promise.all([
      q(sb.from('escolas').select('*').eq('id', S.membro.escola_id).single()),
      S.membro.cargo_id ? q(sb.from('cargos').select('*').eq('id', S.membro.cargo_id).maybeSingle()) : null,
      rpc('minhas_permissoes'),
    ]);
    S.escola = escola; S.cargo = cargo; S.perms = new Set(perms || []);
    if (escola?.cor) document.documentElement.style.setProperty('--brand', escola.cor);
  }
  return S.superadm || !!S.membro;
}

export async function atualizarPermissoes() {
  if (S.membro) S.perms = new Set((await rpc('minhas_permissoes')) || []);
}
