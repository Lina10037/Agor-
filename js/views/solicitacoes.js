import { h, clear, dt, money, empty, erro, toast, formModal, confirmar, btn, icon, badge, tabs, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, ehAdm, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarAnexo, urlArquivoPorId } from '../lib/files.js';

// Solicitações com aprovação: orçamento, despesa, projeto e reserva de espaço
export const TIPOS_SOL = {
  orcamento: ['Orçamento', 'money', 'Pedir para levantar/aprovar um orçamento (Presidência → Financeiro)'],
  despesa: ['Despesa', 'cart', 'Pedir pagamento ou reembolso de um gasto (Presidência → Financeiro; ao aprovar, vai para o caixa)'],
  projeto: ['Projeto', 'star', 'Propor um projeto (Presidência → Responsável da escola)'],
  reserva: ['Reserva de espaço', 'cal', 'Reservar quadra, auditório, sala… (aprovação de quem cuida dos espaços)'],
};
const ETAPA = { presidencia: 'Presidência', financeiro: 'Financeiro', escola: 'Responsável da escola', espacos: 'Gestão de espaços' };
const ST = { pendente: ['Em aprovação', 'warn'], aprovada: ['Aprovada', 'ok'], recusada: ['Recusada', 'bad'], cancelada: ['Cancelada', ''] };

export function etapaDecidoEu(s) {
  if (s.status !== 'pendente') return false;
  const et = s.etapas[s.etapa];
  return (et === 'presidencia' && pode('aprovar_presidencia')) || (et === 'financeiro' && pode('aprovar_financeiro'))
    || (et === 'escola' && ehAdm()) || (et === 'espacos' && (pode('espacos') || ehAdm()));
}

export default async function render(el, args, aba) {
  if (args?.[0] === 'espacos') return espacos(el);
  if (args?.[0]) return detalhe(el, args[0]);
  const [lista, membros] = await Promise.all([
    q(sb.from('solicitacoes').select('*, espacos(nome)').order('created_at', { ascending: false }).limit(300)), membrosDaEscola()]);
  const paraMim = lista.filter(etapaDecidoEu);
  aba = aba || (paraMim.length ? 'decidir' : 'minhas');
  const grupos = { decidir: paraMim, minhas: lista.filter(s => s.solicitante === S.user.id), todas: lista };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Solicitações'), btn('Espaços', () => { location.hash = '#/solicitacoes/espacos'; }, '', 'cal')),
    h('div', { class: 'grid tiles' }, Object.entries(TIPOS_SOL).map(([k, [l, ic]]) => h('button', { class: 'tile', style: { cursor: 'pointer', font: 'inherit' }, onclick: () => nova(k) }, icon(ic), 'Pedir ' + l.toLowerCase()))),
    h('div', { style: { height: '1rem' } }),
    tabs([['decidir', `Para eu decidir (${paraMim.length})`], ['minhas', 'Minhas'], ['todas', 'Todas']], aba, k => render(el, [], k)),
    grupos[aba].length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, grupos[aba].map(s => h('li', { class: 'click', onclick: () => { location.hash = '#/solicitacoes/' + s.id; } },
      icon(TIPOS_SOL[s.tipo][1]),
      h('div', { class: 'grow' }, h('div', { class: 't' }, `#${s.numero} ${s.titulo}`),
        h('div', { class: 's' }, `${TIPOS_SOL[s.tipo][0]} · ${nomeMembro(membros, s.solicitante)} · ${dt(s.created_at)}${s.valor ? ' · ' + money(s.valor) : ''}${s.tipo === 'reserva' ? ` · ${s.espacos?.nome || ''} ${dt(s.inicio, true)}` : ''}`)),
      badge(s.status === 'pendente' ? 'Aguardando ' + ETAPA[s.etapas[s.etapa]] : ST[s.status][0], ST[s.status][1]))))) : empty('Nada por aqui.', 'inbox'));
}

async function nova(tipo) {
  const espacosL = tipo === 'reserva' ? await q(sb.from('espacos').select('id,nome,capacidade').eq('ativo', true).order('nome')) : [];
  if (tipo === 'reserva' && !espacosL.length) return toast('Nenhum espaço cadastrado. Peça para a Presidência cadastrar em Solicitações › Espaços.', 'bad');
  const campos = [{ name: 'titulo', label: 'Título', required: true }, { name: 'descricao', label: 'Detalhes / justificativa', type: 'textarea', required: true }];
  if (tipo === 'orcamento') campos.push({ name: 'valor', label: 'Valor estimado (R$)', type: 'money' }, { name: 'fornecedores', label: 'Fornecedores consultados' });
  if (tipo === 'despesa') campos.push({ name: 'valor', label: 'Valor (R$)', type: 'money', required: true }, { name: 'pagar_a', label: 'Pagar/reembolsar a quem', required: true }, { name: 'data_gasto', label: 'Data do gasto', type: 'date' });
  if (tipo === 'projeto') campos.push({ name: 'objetivo', label: 'Objetivo', type: 'textarea' }, { name: 'publico', label: 'Público' }, { name: 'periodo', label: 'Quando acontece' }, { name: 'valor', label: 'Custo estimado (R$)', type: 'money' });
  if (tipo === 'reserva') campos.push({ name: 'espaco_id', label: 'Espaço', type: 'select', required: true, options: espacosL.map(e => ({ value: e.id, label: e.nome + (e.capacidade ? ` (${e.capacidade} pessoas)` : '') })) },
    { name: 'inicio', label: 'Início', type: 'datetime-local', required: true }, { name: 'fim', label: 'Fim', type: 'datetime-local', required: true }, { name: 'participantes', label: 'Quantas pessoas', type: 'number' });
  campos.push({ name: 'anexo', label: tipo === 'despesa' ? 'Nota fiscal / comprovante' : 'Anexo (opcional)', type: 'file', accept: 'image/*,application/pdf' });
  const v = await formModal('Pedir ' + TIPOS_SOL[tipo][0].toLowerCase(), campos, {}, { okLabel: 'Enviar para aprovação', wide: true });
  if (!v) return;
  const { titulo, descricao, valor, espaco_id, inicio, fim, anexo, ...dados } = v;
  try {
    const reg = { tipo, titulo, descricao, valor, espaco_id, inicio, fim, dados };
    if (anexo) reg.anexo = (await enviarAnexo(anexo, 'solicitação')).id;
    const s = await q(sb.from('solicitacoes').insert(reg).select().single());
    toast('Solicitação enviada', 'ok'); location.hash = '#/solicitacoes/' + s.id;
  } catch (e) { erro(e); }
}

async function detalhe(el, id) {
  const [s, hist, membros] = await Promise.all([
    q(sb.from('solicitacoes').select('*, espacos(nome)').eq('id', id).maybeSingle()),
    q(sb.from('solicitacao_historico').select('*').eq('solicitacao_id', id).order('em')),
    membrosDaEscola()]);
  if (!s) return clear(el, empty('Solicitação não encontrada.'));
  const decidir = async aprovar => {
    const v = await formModal(aprovar ? 'Aprovar' : 'Recusar', [{ name: 'c', label: aprovar ? 'Comentário (opcional)' : 'Motivo da recusa', type: 'textarea', required: !aprovar }], {}, { okLabel: aprovar ? 'Aprovar' : 'Recusar' });
    if (!v) return;
    try { const r = await rpc('decidir_solicitacao', { p_id: id, p_aprovar: aprovar, p_comentario: v.c }); toast(r === 'aprovada' ? (s.tipo === 'despesa' ? 'Aprovada e lançada no caixa' : 'Aprovada') : r === 'pendente' ? 'Aprovado — seguiu para a próxima etapa' : 'Recusada', 'ok'); detalhe(el, id); }
    catch (e) { erro(e); }
  };
  const ROT = { fornecedores: 'Fornecedores', pagar_a: 'Pagar a', data_gasto: 'Data do gasto', objetivo: 'Objetivo', publico: 'Público', periodo: 'Quando', participantes: 'Pessoas' };
  const linhas = [['Tipo', TIPOS_SOL[s.tipo][0]], ['Detalhes', s.descricao], ['Valor', s.valor ? money(s.valor) : null],
    s.tipo === 'reserva' ? ['Espaço', `${s.espacos?.nome} — ${dt(s.inicio, true)} até ${dt(s.fim, true)}`] : null,
    ...Object.entries(s.dados || {}).filter(([, v]) => v).map(([k, v]) => [ROT[k] || k, k === 'data_gasto' ? dt(v) : String(v)]),
    ['Pedido por', `${nomeMembro(membros, s.solicitante)} (${SETORES[s.setor] || 'Escola'}) em ${dt(s.created_at, true)}`]].filter(x => x && x[1]);
  clear(el,
    h('a', { href: '#/solicitacoes', class: 'small' }, '‹ Solicitações'),
    h('div', { class: 'head' }, h('h1', {}, `#${s.numero} ${s.titulo}`), badge(s.status === 'pendente' ? 'Aguardando ' + ETAPA[s.etapas[s.etapa]] : ST[s.status][0], ST[s.status][1])),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('tbody', {}, linhas.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', { style: { whiteSpace: 'pre-wrap' } }, v))))),
        h('div', { class: 'row', style: { marginTop: '1rem' } },
          etapaDecidoEu(s) ? [btn('Aprovar', () => decidir(true), 'ok', 'check'), btn('Recusar', () => decidir(false), 'bad', 'x')] : null,
          s.anexo ? btn('Ver anexo', () => urlArquivoPorId(s.anexo).catch(erro), '', 'file') : null,
          s.solicitante === S.user.id && ['pendente', 'aprovada'].includes(s.status) ? btn('Cancelar', async () => {
            if (await confirmar('Cancelar esta solicitação?')) { try { await rpc('cancelar_solicitacao', { p_id: id }); detalhe(el, id); } catch (e) { erro(e); } }
          }, 'ghost') : null)),
      h('div', { class: 'card' }, h('h2', {}, 'Etapas'), h('ul', { class: 'list' },
        s.etapas.map((et, i) => {
          const hh = hist.find(x => x.etapa === et);
          return h('li', {}, icon(hh ? (hh.decisao === 'aprovada' ? 'check' : 'x') : 'help'),
            h('div', { class: 'grow' }, h('div', { class: 't' }, ETAPA[et]),
              hh ? h('div', { class: 's' }, `${hh.decisao} por ${nomeMembro(membros, hh.por)} em ${dt(hh.em, true)}${hh.comentario ? ' — “' + hh.comentario + '”' : ''}`)
                : h('div', { class: 's' }, s.status === 'pendente' && i === s.etapa ? 'aguardando' : '—')));
        })))));
}

async function espacos(el) {
  const [lista, reservas] = await Promise.all([
    q(sb.from('espacos').select('*').order('nome')),
    q(sb.from('solicitacoes').select('id,titulo,inicio,fim,espaco_id,status,solicitante').eq('tipo', 'reserva').in('status', ['aprovada', 'pendente']).gte('fim', new Date().toISOString()).order('inicio'))]);
  const g = pode('espacos') || ehAdm();
  const editar = async e => {
    const v = await formModal(e ? 'Editar espaço' : 'Novo espaço', [{ name: 'nome', label: 'Nome', required: true, placeholder: 'Quadra, auditório, sala do grêmio…' },
      { name: 'descricao', label: 'Descrição' }, { name: 'capacidade', label: 'Capacidade (pessoas)', type: 'number' }, { name: 'ativo', label: 'Disponível para reserva', type: 'checkbox', value: true }], e || { ativo: true });
    if (!v) return;
    try { if (e) await q(sb.from('espacos').update(v).eq('id', e.id)); else await q(sb.from('espacos').insert(v)); espacos(el); } catch (er) { erro(er); }
  };
  clear(el, h('a', { href: '#/solicitacoes', class: 'small' }, '‹ Solicitações'),
    h('div', { class: 'head' }, h('h1', {}, 'Espaços e reservas'), g ? btn('Novo espaço', () => editar(null), 'primary', 'plus') : null),
    h('div', { class: 'card' }, table([{ label: 'Espaço', key: 'nome' }, { label: 'Capacidade', num: true, render: e => e.capacidade || '—' },
      { label: '', render: e => e.ativo ? badge('disponível', 'ok') : badge('indisponível') }], lista, g ? editar : null)),
    h('div', { class: 'card' }, h('h2', {}, 'Próximas reservas'), table([
      { label: 'Quando', render: r => `${dt(r.inicio, true)} → ${dt(r.fim, true)}` },
      { label: 'Espaço', render: r => lista.find(e => e.id === r.espaco_id)?.nome || '—' }, { label: 'Para', key: 'titulo' },
      { label: '', render: r => badge(r.status === 'aprovada' ? 'confirmada' : 'aguardando', r.status === 'aprovada' ? 'ok' : 'warn') }],
    reservas, r => { location.hash = '#/solicitacoes/' + r.id; })));
}
