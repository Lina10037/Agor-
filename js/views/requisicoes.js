import { h, clear, dt, money, num, empty, erro, toast, formModal, confirmar, modal, btn, icon, badge, tabs } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarArquivo, urlArquivoPorId } from '../lib/files.js';
import { etapasQueEuDecido } from './inicio.js';

export const STATUS = {
  pendente_almox: ['Aguardando almoxarifado', 'warn'],
  parcial: ['Atendida parcialmente', 'brand'],
  fechada: ['Fechada', ''],
  pendente_presidencia: ['Aguardando Presidência', 'warn'],
  pendente_financeiro: ['Aguardando Financeiro', 'warn'],
  pendente_escola: ['Aguardando ADM da escola', 'warn'],
  aprovada: ['Aprovada — comprar', 'brand'],
  comprada: ['Comprada', 'ok'],
  entregue: ['Atendida', 'ok'],
  recusada: ['Recusada', 'bad'],
  cancelada: ['Cancelada', ''],
};
const ETAPA = { pendente_almox: 'Almoxarifado', pendente_presidencia: 'Presidência', pendente_financeiro: 'Financeiro', pendente_escola: 'ADM da escola' };

export default async function render(el, args, filtro) {
  if (args?.[0]) return detalhe(el, args[0]);
  const etapas = etapasQueEuDecido();
  filtro = filtro || (etapas.length ? 'minha_acao' : 'minhas');
  const lista = await q(sb.from('requisicoes').select('*').order('created_at', { ascending: false }).limit(300));
  const filtros = {
    minha_acao: lista.filter(r => etapas.includes(r.status)),
    minhas: lista.filter(r => r.solicitante === S.user.id),
    todas: lista,
  };
  const abas = [['minhas', 'Minhas'], ['todas', 'Todas']];
  if (etapas.length) abas.unshift(['minha_acao', `Para eu decidir (${filtros.minha_acao.length})`]);
  const mostrar = filtros[filtro] || [];
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Requisições'),
      h('div', { class: 'row' }, btn('Pedir material', () => nova('material', el), '', 'box'), btn('Pedir compra', () => nova('compra', el), 'primary', 'cart'))),
    h('p', { class: 'small muted' }, 'Material: sai do almoxarifado. Compra: Presidência → Financeiro → (ADM da escola, se passar do limite) → Tesouraria compra e registra a nota.'),
    tabs(abas, filtro, k => render(el, [], k)),
    mostrar.length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, mostrar.map(r => h('li', { class: 'click', onclick: () => { location.hash = '#/requisicoes/' + r.id; } },
      icon(r.tipo === 'compra' ? 'cart' : 'box'),
      h('div', { class: 'grow' }, h('div', { class: 't' }, `#${r.numero} ${r.titulo}`),
        h('div', { class: 's' }, `${SETORES[r.setor] || 'Escola'} · ${dt(r.created_at)}${r.tipo === 'compra' ? ' · ' + money(r.valor_total) : ''}`)),
      badge(...STATUS[r.status]))))) : empty('Nenhuma requisição aqui.', 'cart'));
}

async function minhaSala() {
  const salas = await q(sb.from('salas').select('id,tipo,setor').in('tipo', ['setor', 'geral']));
  return (salas.find(s => s.setor === S.cargo?.setor) || salas.find(s => s.tipo === 'geral'))?.id;
}

async function nova(tipo, el) {
  const itensAlmox = tipo === 'material' ? await q(sb.from('itens').select('id,nome,quantidade,unidade').gt('quantidade', 0).order('nome')) : [];
  if (tipo === 'material' && !itensAlmox.length) return toast('O almoxarifado não tem itens disponíveis. Faça um pedido de compra.', 'bad');
  const linhas = h('div', { class: 'stack' });
  const addLinha = () => {
    const ln = tipo === 'material'
      ? h('div', { class: 'row', 'data-linha': '1' },
        h('select', { class: 'grow', 'data-k': 'item_id' }, itensAlmox.map(i => h('option', { value: i.id }, `${i.nome} (disp. ${num(i.quantidade)} ${i.unidade})`))),
        h('input', { type: 'number', min: '0.01', step: '0.01', value: '1', style: { width: '90px' }, 'data-k': 'qtd' }),
        h('button', { class: 'btn sm ghost', type: 'button', onclick: () => ln.remove() }, icon('x')))
      : h('div', { class: 'row', 'data-linha': '1' },
        h('input', { class: 'grow', placeholder: 'Item', 'data-k': 'descricao', style: { minWidth: '140px' } }),
        h('input', { type: 'number', min: '0.01', step: '0.01', value: '1', style: { width: '80px' }, 'data-k': 'qtd', title: 'Quantidade' }),
        h('input', { type: 'number', min: '0', step: '0.01', placeholder: 'R$ un.', style: { width: '110px' }, 'data-k': 'valor', title: 'Valor unitário estimado' }),
        h('button', { class: 'btn sm ghost', type: 'button', onclick: () => ln.remove() }, icon('x')));
    linhas.append(ln);
  };
  addLinha();
  const titulo = h('input', { placeholder: tipo === 'compra' ? 'ex.: Material para a gincana' : 'ex.: Bolas para o interclasse' });
  const [osAbertas, setoresL] = tipo === 'material' ? await Promise.all([
    q(sb.from('ordens_servico').select('id,numero,titulo').not('status', 'in', '(concluida,cancelada)').order('numero', { ascending: false }).limit(100)),
    rpc('setores_da_escola')]) : [[], []];
  const osSel = h('select', {}, h('option', { value: '' }, 'Nenhuma'), osAbertas.map(o => h('option', { value: o.id }, `O.S. nº ${o.numero} — ${o.titulo}`)));
  const ccSel = h('select', {}, setoresL.map(x => h('option', { value: x.setor, selected: x.setor === S.cargo?.setor }, x.nome)));
  const motivo = h('input', { placeholder: 'ex.: troca de peça quebrada, material para cartazes…' });
  const just = h('textarea', { placeholder: 'Para que vai ser usado?' });
  const orc = h('input', { type: 'file' });
  const ok = await modal(tipo === 'compra' ? 'Pedido de compra' : 'Pedido de material', h('div', {},
    h('label', { class: 'f' }, h('span', {}, 'Título *'), titulo),
    h('div', { class: 'small muted', style: { marginBottom: '.35rem' } }, tipo === 'compra' ? 'Itens (descrição, quantidade, valor unitário estimado)' : 'Itens do almoxarifado e quantidade'),
    linhas, h('button', { class: 'btn sm', type: 'button', style: { margin: '.5rem 0 1rem' }, onclick: addLinha }, icon('plus'), 'Adicionar item'),
    tipo === 'material' ? h('div', { class: 'card', style: { background: 'var(--bg)' } }, h('div', { class: 'small', style: { fontWeight: 700, marginBottom: '.4rem' } }, 'Consumo para'),
      h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, 'Ordem de serviço'), osSel), h('label', { class: 'f' }, h('span', {}, 'Centro de custo (setor)'), ccSel)),
      h('label', { class: 'f' }, h('span', {}, 'Motivo / motivo de troca'), motivo)) : null,
    h('label', { class: 'f' }, h('span', {}, 'Justificativa'), just),
    tipo === 'compra' ? h('label', { class: 'f' }, h('span', {}, 'Orçamento (foto ou PDF, opcional)'), orc) : null),
    { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Enviar pedido', cls: 'primary', value: true }] });
  if (!ok) return;
  const itens = [...linhas.querySelectorAll('[data-linha]')].map(ln => {
    const o = {};
    ln.querySelectorAll('[data-k]').forEach(i => { o[i.dataset.k] = i.type === 'number' ? Number(i.value || 0) : i.value.trim(); });
    if (o.item_id) o.descricao = itensAlmox.find(i => i.id === o.item_id)?.nome;
    return o;
  }).filter(o => (o.item_id || o.descricao) && o.qtd > 0);
  if (!titulo.value.trim() || !itens.length) return toast('Preencha o título e pelo menos um item.', 'bad');
  try {
    let orcamento_arquivo = null;
    if (orc.files[0]) orcamento_arquivo = (await enviarArquivo(orc.files[0], await minhaSala(), { categoria: 'orçamento' })).id;
    const extra = tipo === 'material' ? { os_id: osSel.value || null, centro_custo: ccSel.value || null, motivo: motivo.value.trim() || null } : {};
    const r = await q(sb.from('requisicoes').insert({ tipo, titulo: titulo.value.trim(), justificativa: just.value || null, itens, orcamento_arquivo, ...extra }).select().single());
    toast('Pedido enviado!', 'ok');
    location.hash = '#/requisicoes/' + r.id;
  } catch (e) { erro(e); }
}

async function detalhe(el, id) {
  const [r, aprov, membros] = await Promise.all([
    q(sb.from('requisicoes').select('*').eq('id', id).maybeSingle()),
    q(sb.from('aprovacoes').select('*').eq('requisicao_id', id).order('em')),
    membrosDaEscola(),
  ]);
  if (!r) return clear(el, empty('Requisição não encontrada.'));
  if (r.tipo === 'material') return detalheMaterial(el, r, aprov, membros);
  const etapas = etapasQueEuDecido();
  const decidir = async aprovar => {
    const v = await formModal(aprovar ? 'Aprovar' : 'Recusar', [{ name: 'c', label: aprovar ? 'Comentário (opcional)' : 'Motivo da recusa', type: 'textarea', required: !aprovar }], {}, { okLabel: aprovar ? 'Aprovar' : 'Recusar' });
    if (!v) return;
    try { const novo = await rpc('decidir_requisicao', { p_id: r.id, p_aprovar: aprovar, p_comentario: v.c }); toast(STATUS[novo][0], 'ok'); detalhe(el, id); }
    catch (e) { erro(e); }
  };
  const comprar = async () => {
    const v = await formModal('Registrar compra', [
      { name: 'valor', label: 'Valor pago (R$)', type: 'money', required: true, value: r.valor_total },
      { name: 'nota', label: 'Foto da nota fiscal', type: 'file', accept: 'image/*,application/pdf' },
    ], {}, { okLabel: 'Registrar' });
    if (!v) return;
    try {
      let nota = null;
      if (v.nota) {
        const sala = (await q(sb.from('salas').select('id').eq('setor', 'tesouraria').maybeSingle()))?.id || await minhaSala();
        nota = (await enviarArquivo(v.nota, sala, { categoria: 'nota fiscal' })).id;
      }
      await rpc('registrar_compra', { p_id: r.id, p_valor: v.valor, p_nota: nota });
      toast('Compra registrada no caixa e itens no almoxarifado', 'ok'); detalhe(el, id);
    } catch (e) { erro(e); }
  };
  const podeDecidir = etapas.includes(r.status) && r.status !== 'aprovada';
  clear(el,
    h('a', { href: '#/requisicoes', class: 'small' }, '‹ Requisições'),
    h('div', { class: 'head' }, h('h1', {}, `#${r.numero} ${r.titulo}`), badge(...STATUS[r.status])),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' },
        h('div', { class: 'small muted' }, `${r.tipo === 'compra' ? 'Pedido de compra' : 'Pedido de material'} · ${SETORES[r.setor] || 'Escola'} · por ${nomeMembro(membros, r.solicitante)} em ${dt(r.created_at, true)}`),
        r.justificativa ? h('p', {}, r.justificativa) : null,
        h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Item'), h('th', { class: 'num' }, 'Qtd'), r.tipo === 'compra' ? [h('th', { class: 'num' }, 'Unit.'), h('th', { class: 'num' }, 'Total')] : null)),
          h('tbody', {}, r.itens.map(i => h('tr', {}, h('td', {}, i.descricao || '—'), h('td', { class: 'num' }, num(i.qtd)),
            r.tipo === 'compra' ? [h('td', { class: 'num' }, money(i.valor)), h('td', { class: 'num' }, money(i.qtd * (i.valor || 0)))] : null)))),
        r.tipo === 'compra' ? h('p', { style: { textAlign: 'right', fontWeight: 700 } }, 'Estimado: ' + money(r.valor_total) + (r.valor_pago ? ' · Pago: ' + money(r.valor_pago) : '')) : null,
        r.orcamento_arquivo ? btn('Ver orçamento', () => urlArquivoPorId(r.orcamento_arquivo).catch(erro), 'sm', 'file') : null,
        h('div', { class: 'row', style: { marginTop: '1rem' } },
          podeDecidir ? [btn('Aprovar', () => decidir(true), 'ok', 'check'), btn('Recusar', () => decidir(false), 'bad', 'x')] : null,
          r.status === 'aprovada' && pode('caixa') ? btn('Registrar compra', comprar, 'primary', 'money') : null,
          r.solicitante === S.user.id && r.status.startsWith('pendente') ? btn('Cancelar pedido', async () => {
            if (!await confirmar('Cancelar este pedido?')) return;
            try { await rpc('cancelar_requisicao', { p_id: r.id }); detalhe(el, id); } catch (e) { erro(e); }
          }, 'ghost') : null)),
      h('div', { class: 'card' }, h('h2', {}, 'Histórico'),
        h('ul', { class: 'list' },
          h('li', {}, icon('plus'), h('div', { class: 'grow' }, h('div', { class: 't' }, 'Pedido criado'), h('div', { class: 's' }, `${nomeMembro(membros, r.solicitante)} · ${dt(r.created_at, true)}`))),
          aprov.map(a => h('li', {}, icon(a.decisao === 'aprovada' ? 'check' : 'x'),
            h('div', { class: 'grow' }, h('div', { class: 't' }, `${ETAPA[a.etapa] || a.etapa}: ${a.decisao}`),
              h('div', { class: 's' }, `${nomeMembro(membros, a.por)} · ${dt(a.em, true)}`), a.comentario ? h('div', { class: 's' }, '“' + a.comentario + '”') : null))),
          r.status.startsWith('pendente') ? h('li', {}, icon('help'), h('div', { class: 'grow s' }, 'Próxima etapa: ' + STATUS[r.status][0])) : null))));
}

// ---------- requisição de material (atendimento parcial, devolução, sucata, fechamento) ----------
async function detalheMaterial(el, r, aprov, membros) {
  const ids = r.itens.map(i => i.item_id).filter(Boolean);
  const [estoque, os] = await Promise.all([
    ids.length ? q(sb.from('itens').select('id,nome,quantidade,unidade,local').in('id', ids)) : [],
    r.os_id ? q(sb.from('ordens_servico').select('id,numero,titulo').eq('id', r.os_id).maybeSingle()) : null]);
  const est = id => estoque.find(e => e.id === id) || {};
  const almox = pode('almoxarifado');
  const aberta = ['pendente_almox', 'parcial'].includes(r.status);
  const atender = async () => {
    const inputs = r.itens.map(i => h('input', { type: 'number', step: '0.01', min: 0, value: Math.max(0, Number(i.qtd) - Number(i.atendida || 0)), style: { width: '100px' } }));
    const ok = await modal(`Atender requisição nº ${r.numero}`, h('div', {},
      h('p', { class: 'small muted' }, 'Informe quanto está entregando agora de cada item. O que faltar fica pendente para depois.'),
      h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Item'), h('th', { class: 'num' }, 'Pendente'), h('th', { class: 'num' }, 'Em estoque'), h('th', { class: 'num' }, 'Entregar agora'))),
        h('tbody', {}, r.itens.map((i, k) => h('tr', {}, h('td', {}, i.descricao), h('td', { class: 'num' }, num(Number(i.qtd) - Number(i.atendida || 0))),
          h('td', { class: 'num' }, num(est(i.item_id).quantidade)), h('td', { class: 'num' }, inputs[k])))))),
      { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Confirmar entrega', cls: 'primary', value: true }] });
    if (!ok) return;
    try { const st = await rpc('atender_requisicao', { p_id: r.id, p_qtds: inputs.map(i => Number(i.value || 0)) }); toast(st === 'entregue' ? 'Requisição atendida' : 'Atendida parcialmente', 'ok'); detalhe(el, r.id); } catch (e) { erro(e); }
  };
  const devolver = async () => {
    const v = await formModal('Devolução de material', [
      { name: 'idx', label: 'Item', type: 'select', required: true, options: r.itens.map((i, k) => ({ value: k + 1, label: `${i.descricao} (entregue ${num(i.atendida || 0)}, devolvido ${num(i.devolvida || 0)})` })) },
      { name: 'qtd', label: 'Quantidade devolvida', type: 'number', step: '0.01', required: true },
      { name: 'sucata', label: 'Retornou material usado (sucata) — não volta para o estoque', type: 'checkbox' },
    ], {}, { okLabel: 'Registrar devolução' });
    if (!v) return;
    try { await rpc('devolver_requisicao', { p_id: r.id, p_idx: Number(v.idx), p_qtd: v.qtd, p_sucata: !!v.sucata }); toast('Devolução registrada', 'ok'); detalhe(el, r.id); } catch (e) { erro(e); }
  };
  const fechar = async () => { if (!await confirmar(`Fechar a requisição nº ${r.numero}? O que ficou pendente não será mais entregue.`)) return;
    try { await rpc('fechar_requisicao', { p_id: r.id }); detalhe(el, r.id); } catch (e) { erro(e); } };
  const recusar = async () => {
    const v = await formModal('Recusar', [{ name: 'c', label: 'Motivo da recusa', type: 'textarea', required: true }], {}, { okLabel: 'Recusar' });
    if (!v) return;
    try { await rpc('decidir_requisicao', { p_id: r.id, p_aprovar: false, p_comentario: v.c }); detalhe(el, r.id); } catch (e) { erro(e); }
  };
  const lin = (k, v) => v ? h('tr', {}, h('th', {}, k), h('td', {}, v)) : null;
  clear(el,
    h('a', { href: '#/requisicoes', class: 'small' }, '‹ Requisições'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, `Requisição de material nº ${r.numero}`), h('div', { class: 'small muted' }, r.titulo)), badge(...STATUS[r.status])),
    h('div', { class: 'row', style: { marginBottom: '.8rem' } },
      almox && aberta ? btn('Atender', atender, 'primary', 'box') : null,
      almox && r.status === 'pendente_almox' ? btn('Recusar', recusar, 'bad', 'x') : null,
      almox && ['parcial', 'entregue'].includes(r.status) ? btn('Devolução / sucata', devolver, '', 'refresh') : null,
      (almox || r.solicitante === S.user.id) && ['parcial', 'entregue'].includes(r.status) ? btn('Fechar requisição', fechar, '', 'check') : null,
      r.solicitante === S.user.id && r.status === 'pendente_almox' ? btn('Cancelar pedido', async () => {
        if (!await confirmar('Cancelar este pedido?')) return; try { await rpc('cancelar_requisicao', { p_id: r.id }); detalhe(el, r.id); } catch (e) { erro(e); } }, 'ghost') : null),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('h2', {}, 'Abertura'), h('table', { class: 'tbl' }, h('tbody', {},
        lin('Número', String(r.numero)), lin('Abertura', dt(r.created_at, true)), lin('Fechamento', r.fechada_em ? dt(r.fechada_em, true) : '—'),
        lin('Solicitante', nomeMembro(membros, r.solicitante)), lin('Almoxarife', r.atendido_por ? nomeMembro(membros, r.atendido_por) : '—')))),
      h('div', { class: 'card' }, h('h2', {}, 'Consumo para'), h('table', { class: 'tbl' }, h('tbody', {},
        lin('Ordem de serviço', os ? h('a', { href: '#/os/' + os.id }, `nº ${os.numero} — ${os.titulo}`) : '—'),
        lin('Centro de custo', SETORES[r.centro_custo] || SETORES[r.setor] || '—'), lin('Motivo', r.motivo || '—'), lin('Justificativa', r.justificativa))))),
    h('div', { class: 'card' }, h('h2', {}, 'Materiais'), h('div', { class: 'scroll-x' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, ['Material', 'Localização', 'Solicitada', 'Atendida', 'Pendente', 'Devolvida', 'Sucata', 'Saldo disponível', 'Status'].map((t, k) => h('th', { class: k > 1 && k < 8 ? 'num' : '' }, t)))),
      h('tbody', {}, r.itens.map(i => {
        const e = est(i.item_id), pend = Number(i.qtd) - Number(i.atendida || 0);
        return h('tr', {}, h('td', {}, i.descricao), h('td', {}, e.local || '—'), h('td', { class: 'num' }, num(i.qtd)), h('td', { class: 'num' }, num(i.atendida || 0)),
          h('td', { class: 'num' }, num(pend)), h('td', { class: 'num' }, num(i.devolvida || 0)), h('td', { class: 'num' }, num(i.sucata || 0)),
          h('td', { class: 'num' }, e.quantidade !== undefined ? `${num(e.quantidade)} ${e.unidade || ''}` : '—'),
          h('td', {}, pend <= 0 ? badge('atendido', 'ok') : Number(i.atendida || 0) > 0 ? badge('parcial', 'brand') : badge('pendente', 'warn')));
      }))))),
    h('div', { class: 'card' }, h('h2', {}, 'Histórico'), h('ul', { class: 'list' },
      h('li', {}, h('div', { class: 'grow' }, h('div', { class: 't' }, 'Pedido criado'), h('div', { class: 's' }, `${nomeMembro(membros, r.solicitante)} · ${dt(r.created_at, true)}`))),
      aprov.map(a => h('li', {}, h('div', { class: 'grow' }, h('div', { class: 't' }, a.decisao), h('div', { class: 's' }, `${nomeMembro(membros, a.por)} · ${dt(a.em, true)}${a.comentario ? ' · ' + a.comentario : ''}`)))))));
}
