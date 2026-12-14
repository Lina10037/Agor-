import { h, clear, dt, empty, erro, toast, formModal, btn, badge, tabs, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, eqPode } from '../lib/state.js';

// O.S. de suporte da Avaplix: o técnico só entra numa escola com uma O.S. aberta para ela
export const ST_SUP = { aberta: ['Aberta', 'warn'], em_atendimento: ['Em atendimento', 'brand'], concluida: ['Concluída', 'ok'], cancelada: ['Cancelada', ''] };
export const TIPOS_SUP = { defeito: 'Defeito / erro', duvida: 'Dúvida (precisa entrar para ajudar)', cadastro: 'Cadastro a pedido da escola', treinamento: 'Treinamento', configuracao: 'Configuração', outro: 'Outro' };

export async function novaOSSuporte(escolaId, chamadoId = null, valores = {}) {
  let escolas = [];
  if (!escolaId) escolas = await q(sb.from('escolas').select('id,nome').order('nome'));
  const v = await formModal('Abrir O.S. de suporte', [
    escolaId ? null : { name: 'escola', label: 'Escola', type: 'select', required: true, options: escolas.map(e => ({ value: e.id, label: e.nome })) },
    { name: 'tipo', label: 'Tipo', type: 'select', required: true, options: Object.entries(TIPOS_SUP).map(([value, label]) => ({ value, label })) },
    { name: 'titulo', label: 'Título', required: true }, { name: 'descricao', label: 'O que será feito', type: 'textarea', required: true },
  ].filter(Boolean), { tipo: 'duvida', ...valores }, { okLabel: 'Abrir O.S.' });
  if (!v) return null;
  try {
    const n = await rpc('abrir_os_suporte', { p_escola: escolaId || v.escola, p_tipo: v.tipo, p_titulo: v.titulo, p_descricao: v.descricao, p_chamado: chamadoId });
    toast(`O.S. de suporte nº ${n} aberta`, 'ok'); return n;
  } catch (e) { erro(e); return null; }
}

export default async function render(el, _a, aba = 'abertas') {
  if (!S.equipe) return clear(el, empty('Área da equipe Avaplix.', 'shield'));
  const [lista, escs, equipe] = await Promise.all([
    q(sb.from('os_suporte').select('*').order('numero', { ascending: false }).limit(400)),
    q(sb.from('escolas').select('id,nome')), q(sb.from('platform_admins').select('user_id,nome'))]);
  const mostrar = aba === 'abertas' ? lista.filter(o => ['aberta', 'em_atendimento'].includes(o.status)) : aba === 'minhas' ? lista.filter(o => o.tecnico === S.user.id) : lista;
  const concluir = async o => {
    const v = await formModal(`Concluir O.S. de suporte nº ${o.numero}`, [{ name: 's', label: 'Solução aplicada', type: 'textarea', required: true }], {}, { okLabel: 'Concluir' });
    if (!v) return;
    try { await rpc('concluir_os_suporte', { p_id: o.id, p_solucao: v.s }); toast('Concluída e escola avisada', 'ok'); render(el, [], aba); } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'O.S. de suporte'), btn('Nova O.S.', async () => { if (await novaOSSuporte(null)) render(el, [], aba); }, 'primary', 'plus')),
    h('p', { class: 'small muted' }, 'Problemas e defeitos enviados pelas escolas abrem O.S. sozinhos. Dúvidas não abrem: se o técnico precisar entrar na escola para ajudar ou cadastrar algo, ele abre a O.S. aqui ou pelo ticket. Sem O.S. aberta, não é possível entrar como técnico.'),
    tabs([['abertas', 'Em aberto'], ['minhas', 'Comigo'], ['todas', 'Todas']], aba, k => render(el, [], k)),
    h('div', { class: 'card' }, table([
      { label: 'Nº', render: o => h('b', {}, String(o.numero)) },
      { label: 'O.S.', render: o => h('div', {}, h('div', { style: { fontWeight: 600 } }, o.titulo), h('div', { class: 'small muted' }, `${escs.find(e => e.id === o.escola_id)?.nome || ''} · ${TIPOS_SUP[o.tipo]} · ${dt(o.created_at, true)}`),
        o.solucao ? h('div', { class: 'small' }, '✔ ' + o.solucao) : null) },
      { label: 'Técnico', render: o => equipe.find(x => x.user_id === o.tecnico)?.nome || '—' },
      { label: 'Situação', render: o => badge(...ST_SUP[o.status]) },
      { label: '', render: o => h('div', { class: 'row' },
        o.chamado_id ? h('a', { class: 'btn sm', href: '#/atendimento/' + o.chamado_id }, 'Ticket') : null,
        ['aberta', 'em_atendimento'].includes(o.status) && eqPode('acessar_escolas') ? h('a', { class: 'btn sm primary', href: '#/empresa/' + o.escola_id }, 'Entrar') : null,
        ['aberta', 'em_atendimento'].includes(o.status) ? btn('Concluir', () => concluir(o), 'sm ok') : null) },
    ], mostrar)));
}
