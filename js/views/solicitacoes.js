import { h, clear, dt, money, num, empty, erro, toast, formModal, confirmar, modal, btn, icon, badge, tabs, table } from '../lib/ui.js';
import { blocoAssinaturas, assinaturasHTML, janelaImpressao, esc } from '../lib/assinatura.js';
import { novaCompra } from './compras.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, ehAdm, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarAnexo, urlArquivoPorId } from '../lib/files.js';

// Solicitações com aprovação: orçamento, despesa, projeto e reserva de espaço
export const TIPOS_SOL = {
  orcamento: ['Orçamento', 'money', 'Enviar um orçamento detalhado (Financeiro aprova; assinam Financeiro e Presidência)'],
  despesa: ['Despesa', 'cart', 'Pedir pagamento ou reembolso de um gasto (Presidência → Financeiro; ao aprovar, vai para o caixa)'],
  projeto: ['Projeto', 'star', 'Propor um projeto (Presidência → Responsável da escola)'],
  reserva: ['Reserva de espaço', 'cal', 'Qualquer membro pede; a Presidência aprova'],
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

async function novoOrcamento() {
  const forns = await q(sb.from('fornecedores').select('id,nome').eq('ativo', true).order('nome'));
  const dl = h('datalist', { id: 'dl-forn-orc' }, forns.map(f => h('option', { value: f.nome })));
  const linhas = h('div', { class: 'stack' });
  const total = h('b', {}, money(0));
  const soma = () => { let t = 0; linhas.querySelectorAll('[data-l]').forEach(l => { t += Number(l.children[1].value || 0) * Number(l.children[2].value || 0); }); total.textContent = money(t); return t; };
  const add = () => { const l = h('div', { class: 'row', 'data-l': '1' }, h('input', { class: 'grow', placeholder: 'Item / serviço', style: { minWidth: '150px' } }),
    h('input', { type: 'number', step: '0.01', min: 0, value: 1, style: { width: '75px' }, oninput: soma }), h('input', { type: 'number', step: '0.01', min: 0, placeholder: 'R$ un.', style: { width: '110px' }, oninput: soma }),
    h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { l.remove(); soma(); } }, icon('x'))); linhas.append(l); };
  add();
  const titulo = h('input', { placeholder: 'ex.: Som para a festa junina' });
  const desc = h('textarea', { placeholder: 'Para que é, detalhes do que foi orçado…' });
  const forn = h('input', { list: 'dl-forn-orc', placeholder: 'Quem fez o orçamento' });
  const outros = h('input', { placeholder: 'Outros fornecedores consultados e valores' });
  const validade = h('input', { type: 'date' });
  const cond = h('input', { placeholder: 'ex.: 50% na entrada, Pix à vista com 5% de desconto' });
  const prazo = h('input', { placeholder: 'ex.: 5 dias úteis' });
  const anexo = h('input', { type: 'file', accept: 'image/*,application/pdf' });
  const ok = await modal('Enviar orçamento', h('div', {}, dl,
    h('label', { class: 'f' }, h('span', {}, 'Título *'), titulo), h('label', { class: 'f' }, h('span', {}, 'Detalhes *'), desc),
    h('div', { class: 'small', style: { fontWeight: 700, margin: '.3rem 0' } }, 'Itens orçados (descrição, quantidade, valor unitário)'), linhas,
    h('div', { class: 'row between', style: { margin: '.5rem 0 1rem' } }, h('button', { class: 'btn sm', type: 'button', onclick: add }, icon('plus'), 'Item'), h('span', {}, 'Total: ', total)),
    h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, 'Fornecedor'), forn), h('label', { class: 'f' }, h('span', {}, 'Proposta válida até'), validade),
      h('label', { class: 'f' }, h('span', {}, 'Condições de pagamento'), cond), h('label', { class: 'f' }, h('span', {}, 'Prazo de entrega'), prazo)),
    h('label', { class: 'f' }, h('span', {}, 'Outros orçamentos consultados'), outros),
    h('label', { class: 'f' }, h('span', {}, 'Arquivo do orçamento (foto ou PDF)'), anexo)),
  { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Enviar para o Financeiro', cls: 'primary', value: true }] });
  if (!ok) return;
  const itens = [...linhas.querySelectorAll('[data-l]')].map(l => ({ descricao: l.children[0].value.trim(), qtd: Number(l.children[1].value || 0), valor: Number(l.children[2].value || 0) })).filter(i => i.descricao && i.qtd > 0);
  if (!titulo.value.trim() || !desc.value.trim() || !itens.length) return toast('Preencha título, detalhes e os itens.', 'bad');
  try {
    const f = forns.find(x => x.nome.toLowerCase() === forn.value.trim().toLowerCase());
    const reg = { tipo: 'orcamento', titulo: titulo.value.trim(), descricao: desc.value.trim(), valor: soma(),
      dados: { itens, fornecedor: forn.value.trim() || null, fornecedor_id: f?.id || null, validade: validade.value || null, condicoes: cond.value.trim() || null, prazo: prazo.value.trim() || null, fornecedores: outros.value.trim() || null } };
    if (anexo.files[0]) reg.anexo = (await enviarAnexo(anexo.files[0], 'orçamento')).id;
    const s = await q(sb.from('solicitacoes').insert(reg).select().single());
    toast('Orçamento enviado ao Financeiro', 'ok'); location.hash = '#/solicitacoes/' + s.id;
  } catch (e) { erro(e); }
}

async function nova(tipo) {
  if (tipo === 'orcamento') return novoOrcamento();
  const espacosL = tipo === 'reserva' ? await q(sb.from('espacos').select('id,nome,capacidade').eq('ativo', true).order('nome')) : [];
  if (tipo === 'reserva' && !espacosL.length) return toast('Nenhum espaço cadastrado. Peça para a Presidência cadastrar em Solicitações › Espaços.', 'bad');
  const campos = [{ name: 'titulo', label: 'Título', required: true }, { name: 'descricao', label: 'Detalhes / justificativa', type: 'textarea', required: true }];
  if (tipo === 'despesa') campos.push({ name: 'valor', label: 'Valor (R$)', type: 'money', required: true }, { name: 'pagar_a', label: 'Pagar/reembolsar a quem', required: true }, { name: 'data_gasto', label: 'Data do gasto', type: 'date' });
  if (tipo === 'projeto') campos.push({ name: 'objetivo', label: 'Objetivo', type: 'textarea' }, { name: 'publico', label: 'Público' }, { name: 'periodo', label: 'Quando acontece' }, { name: 'valor', label: 'Custo estimado (R$)', type: 'money' });
  if (tipo === 'reserva') campos.push({ name: 'espaco_id', label: 'Espaço', type: 'select', required: true, options: espacosL.map(e => ({ value: e.id, label: e.nome + (e.capacidade ? ` (${e.capacidade} pessoas)` : '') })) },
    { name: 'inicio', label: 'Início', type: 'datetime-local', required: true }, { name: 'fim', label: 'Fim', type: 'datetime-local', required: true },
    { name: 'finalidade', label: 'Finalidade (o que vai acontecer)', required: true, placeholder: 'treino do interclasse, ensaio, reunião…' },
    { name: 'participantes', label: 'Quantas pessoas', type: 'number', required: true, min: 1 },
    { name: 'responsavel', label: 'Responsável no local', required: true, value: S.membro?.nome || '' },
    { name: 'contato', label: 'Telefone / WhatsApp do responsável', required: true },
    { name: 'publico', label: 'Público (turmas, convidados de fora…)' },
    { name: 'equipamentos', label: 'Precisa de equipamentos? (som, mesas, cadeiras, projetor…)' },
    { name: 'montagem', label: 'Precisa de tempo de montagem/limpeza?', placeholder: 'ex.: 30 min antes para montar' });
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
  const ROT = { fornecedores: 'Outros orçamentos', pagar_a: 'Pagar a', data_gasto: 'Data do gasto', objetivo: 'Objetivo', publico: 'Público', periodo: 'Quando', participantes: 'Pessoas',
    finalidade: 'Finalidade', responsavel: 'Responsável no local', contato: 'Contato', equipamentos: 'Equipamentos', montagem: 'Montagem/limpeza',
    fornecedor: 'Fornecedor', validade: 'Proposta válida até', condicoes: 'Condições de pagamento', prazo: 'Prazo de entrega' };
  const linhas = [['Tipo', TIPOS_SOL[s.tipo][0]], ['Detalhes', s.descricao], ['Valor', s.valor ? money(s.valor) : null],
    s.tipo === 'reserva' ? ['Espaço', `${s.espacos?.nome} — ${dt(s.inicio, true)} até ${dt(s.fim, true)}`] : null,
    ...Object.entries(s.dados || {}).filter(([k, v]) => v && !['itens', 'fornecedor_id'].includes(k)).map(([k, v]) => [ROT[k] || k, ['data_gasto', 'validade'].includes(k) ? dt(v) : String(v)]),
    ['Pedido por', `${nomeMembro(membros, s.solicitante)} (${SETORES[s.setor] || 'Escola'}) em ${dt(s.created_at, true)}`]].filter(x => x && x[1]);
  clear(el,
    h('a', { href: '#/solicitacoes', class: 'small' }, '‹ Solicitações'),
    h('div', { class: 'head' }, h('h1', {}, `#${s.numero} ${s.titulo}`), badge(s.status === 'pendente' ? 'Aguardando ' + ETAPA[s.etapas[s.etapa]] : ST[s.status][0], ST[s.status][1])),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('tbody', {}, linhas.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', { style: { whiteSpace: 'pre-wrap' } }, v))))),
        s.dados?.itens?.length ? h('table', { class: 'tbl', style: { marginTop: '.6rem' } }, h('thead', {}, h('tr', {}, h('th', {}, 'Item'), h('th', { class: 'num' }, 'Qtd'), h('th', { class: 'num' }, 'Unit.'), h('th', { class: 'num' }, 'Total'))),
          h('tbody', {}, s.dados.itens.map(i => h('tr', {}, h('td', {}, i.descricao), h('td', { class: 'num' }, num(i.qtd)), h('td', { class: 'num' }, money(i.valor)), h('td', { class: 'num' }, money(i.qtd * i.valor)))))) : null,
        h('div', { class: 'row', style: { marginTop: '1rem' } },
          etapaDecidoEu(s) ? [btn('Aprovar', () => decidir(true), 'ok', 'check'), btn('Recusar', () => decidir(false), 'bad', 'x')] : null,
          s.anexo ? btn('Ver anexo', () => urlArquivoPorId(s.anexo).catch(erro), '', 'file') : null,
          btn('Imprimir', () => imprimirSol(s, hist, linhas), '', 'down'),
          s.status === 'aprovada' && ['orcamento', 'projeto'].includes(s.tipo) ? btn('Gerar requisição de compra', () => novaCompra({ titulo: s.titulo, destino: s.tipo === 'projeto' ? 'projeto' : 'material', projeto: s.tipo === 'projeto' ? s.titulo : null,
            solicitacao_id: s.id, justificativa: s.descricao, itens: (s.dados?.itens || []).map(i => ({ descricao: i.descricao, qtd: i.qtd, valor: i.valor, fornecedor_nome: s.dados?.fornecedor })) }), 'primary', 'cart') : null,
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
        })), blocoAssinaturas(hist))));
}

function imprimirSol(s, hist, linhas) {
  const itens = s.dados?.itens?.length ? `<table><tr><th>Item</th><th class="n">Qtd</th><th class="n">Unit.</th><th class="n">Total</th></tr>${s.dados.itens.map(i => `<tr><td>${esc(i.descricao)}</td><td class="n">${num(i.qtd)}</td><td class="n">${money(i.valor)}</td><td class="n">${money(i.qtd * i.valor)}</td></tr>`).join('')}</table>` : '';
  janelaImpressao(`${TIPOS_SOL[s.tipo][0]} nº ${s.numero}`, `<h1>${esc(TIPOS_SOL[s.tipo][0])} nº ${s.numero} — ${esc(s.titulo)}</h1>
    <div class="mt">${esc(s.status === 'pendente' ? 'Em aprovação' : ST[s.status][0])}</div>
    <table>${linhas.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(typeof v === 'string' ? v : v?.textContent || '')}</td></tr>`).join('')}</table>${itens}
    <h2>Aprovações</h2>${assinaturasHTML(hist)}`, S.escola?.nome) || toast('Permita pop-ups para imprimir.', 'bad');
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
