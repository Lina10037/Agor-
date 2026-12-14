import { h, clear, dt, money, num, empty, erro, toast, formModal, confirmar, modal, btn, icon, badge, tabs } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { etapasQueEuDecido } from './inicio.js';
import { novaCompra, detalheCompra, ST_COMPRA, acompanhar, possoComprar } from './compras.js';

export const STATUS = {
  pendente_almox: ['Aguardando almoxarifado', 'warn'],
  parcial: ['Atendida parcialmente', 'brand'],
  fechada: ['Fechada', ''],
  entregue: ['Atendida', 'ok'],
  ...ST_COMPRA,
};

export default async function render(el, args, filtro) {
  if (args?.[0]) return detalhe(el, args[0]);
  if (filtro === 'acompanhar') {
    clear(el, h('div', { class: 'head' }, h('h1', {}, 'Requisições')), tabs(abasBase(etapasQueEuDecido()), 'acompanhar', k => render(el, [], k)), h('div'));
    return acompanhar(el.lastChild);
  }
  const etapas = etapasQueEuDecido();
  filtro = filtro || (etapas.length ? 'minha_acao' : 'minhas');
  const lista = await q(sb.from('requisicoes').select('*').order('created_at', { ascending: false }).limit(300));
  const filtros = {
    minha_acao: lista.filter(r => etapas.includes(r.status)),
    minhas: lista.filter(r => r.solicitante === S.user.id),
    todas: lista,
  };
  const abas = abasBase(etapas, filtros.minha_acao.length);
  const mostrar = filtros[filtro] || [];
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Requisições'),
      h('div', { class: 'row' }, btn('Pedir material', () => nova('material', el), '', 'box'), btn('Requisição de compra', () => novaCompra(), 'primary', 'cart'))),
    h('p', { class: 'small muted' }, 'Material: sai do almoxarifado. Compra: Presidência → Financeiro → (responsável da escola, quando precisar) → Financeiro compra → recebimento com nota fiscal → almoxarifado.'),
    tabs(abas, filtro, k => render(el, [], k)),
    mostrar.length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, mostrar.map(r => h('li', { class: 'click', onclick: () => { location.hash = '#/requisicoes/' + r.id; } },
      icon(r.tipo === 'compra' ? 'cart' : 'box'),
      h('div', { class: 'grow' }, h('div', { class: 't' }, `#${r.numero} ${r.titulo}`),
        h('div', { class: 's' }, `${SETORES[r.setor] || 'Escola'} · ${dt(r.created_at)}${r.tipo === 'compra' ? ' · ' + money(r.valor_total) : ''}`)),
      badge(...STATUS[r.status]))))) : empty('Nenhuma requisição aqui.', 'cart'));
}

function abasBase(etapas, n = 0) {
  const abas = [['minhas', 'Minhas'], ['todas', 'Todas']];
  if (etapas.length) abas.unshift(['minha_acao', `Para eu decidir (${n})`]);
  if (possoComprar() || pode('almoxarifado')) abas.push(['acompanhar', 'Acompanhar compras']);
  return abas;
}

async function nova(tipo) {
  if (tipo === 'compra') return novaCompra();
  const [itensAlmox, lotes] = await Promise.all([
    q(sb.from('itens').select('id,nome,quantidade,unidade,conversoes,unidade_baixa,exige_os,marca').gt('quantidade', 0).eq('ativo', true).order('nome')),
    q(sb.from('lotes').select('item_id,marca,saldo').gt('saldo', 0))]);
  if (!itensAlmox.length) return toast('O almoxarifado não tem itens disponíveis. Faça uma requisição de compra.', 'bad');
  const marcasDe = id => [...new Set(lotes.filter(l => l.item_id === id && l.marca).map(l => l.marca))];
  const linhas = h('div', { class: 'stack' });
  const avisoOS = h('div', { class: 'small', style: { color: 'var(--warn)' } });
  const checarOS = () => {
    const exige = [...linhas.querySelectorAll('[data-linha] select[data-k=item_id]')].map(s => itensAlmox.find(i => i.id === s.value)).filter(i => i?.exige_os);
    avisoOS.textContent = exige.length ? `Atenção: ${exige.map(i => i.nome).join(', ')} só sai com ordem de serviço — escolha a O.S. abaixo.` : '';
  };
  const addLinha = () => {
    const sel = h('select', { class: 'grow', 'data-k': 'item_id' }, itensAlmox.map(i => h('option', { value: i.id }, `${i.nome} (disp. ${num(i.quantidade)} ${i.unidade})${i.exige_os ? ' · exige O.S.' : ''}`)));
    const un = h('select', { 'data-k': 'unidade', style: { width: '120px' } });
    const marca = h('select', { 'data-k': 'marca', style: { width: '140px' } });
    const qtd = h('input', { type: 'number', min: '0.01', step: '0.01', value: '1', style: { width: '90px' }, 'data-k': 'qtd' });
    const trocar = () => {
      const it = itensAlmox.find(i => i.id === sel.value);
      const uns = [it.unidade, ...(it.conversoes || []).map(c => c.unidade)];
      clear(un, uns.map(u => h('option', { value: u, selected: u === (it.unidade_baixa || it.unidade) }, u === it.unidade ? u : `${u} (${it.conversoes.find(c => c.unidade === u).fator} ${it.unidade})`)));
      un.style.display = uns.length > 1 ? '' : 'none';
      const ms = marcasDe(it.id);
      clear(marca, h('option', { value: '' }, 'Qualquer marca'), ms.map(m => h('option', { value: m }, m)));
      marca.style.display = ms.length > 1 ? '' : 'none';
      checarOS();
    };
    sel.addEventListener('change', trocar);
    const ln = h('div', { class: 'row', 'data-linha': '1' }, sel, qtd, un, marca,
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { ln.remove(); checarOS(); } }, icon('x')));
    linhas.append(ln); trocar();
  };
  addLinha();
  const titulo = h('input', { placeholder: 'ex.: Bolas para o interclasse' });
  const [osAbertas, setoresL] = await Promise.all([
    q(sb.from('ordens_servico').select('id,numero,titulo').not('status', 'in', '(concluida,cancelada)').order('numero', { ascending: false }).limit(100)),
    rpc('setores_da_escola')]);
  const osSel = h('select', {}, h('option', { value: '' }, 'Nenhuma'), osAbertas.map(o => h('option', { value: o.id }, `O.S. nº ${o.numero} — ${o.titulo}`)));
  const ccSel = h('select', {}, setoresL.map(x => h('option', { value: x.setor, selected: x.setor === S.cargo?.setor }, x.nome)));
  const motivo = h('input', { placeholder: 'ex.: troca de peça quebrada, material para cartazes…' });
  const just = h('textarea', { placeholder: 'Para que vai ser usado?' });
  const ok = await modal('Pedido de material', h('div', {},
    h('label', { class: 'f' }, h('span', {}, 'Título *'), titulo),
    h('div', { class: 'small muted', style: { marginBottom: '.35rem' } }, 'Material, quantidade, unidade de baixa e marca (quando houver mais de uma)'),
    linhas, h('button', { class: 'btn sm', type: 'button', style: { margin: '.5rem 0 .4rem' }, onclick: addLinha }, icon('plus'), 'Adicionar item'), avisoOS,
    h('div', { class: 'card', style: { background: 'var(--bg)', marginTop: '.6rem' } }, h('div', { class: 'small', style: { fontWeight: 700, marginBottom: '.4rem' } }, 'Consumo para'),
      h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, 'Ordem de serviço'), osSel), h('label', { class: 'f' }, h('span', {}, 'Centro de custo (setor)'), ccSel)),
      h('label', { class: 'f' }, h('span', {}, 'Motivo / motivo de troca'), motivo)),
    h('label', { class: 'f' }, h('span', {}, 'Justificativa'), just)),
  { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Enviar pedido', cls: 'primary', value: true }] });
  if (!ok) return;
  const itens = [...linhas.querySelectorAll('[data-linha]')].map(ln => {
    const g = k => ln.querySelector(`[data-k=${k}]`);
    const it = itensAlmox.find(i => i.id === g('item_id').value);
    return { item_id: it.id, descricao: it.nome, qtd: Number(g('qtd').value || 0), unidade: g('unidade').value || it.unidade, marca: g('marca').value || null };
  }).filter(o => o.qtd > 0);
  if (!titulo.value.trim() || !itens.length) return toast('Preencha o título e pelo menos um item.', 'bad');
  try {
    const r = await q(sb.from('requisicoes').insert({ tipo: 'material', titulo: titulo.value.trim(), justificativa: just.value || null, itens,
      os_id: osSel.value || null, centro_custo: ccSel.value || null, motivo: motivo.value.trim() || null }).select().single());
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
  return detalheCompra(el, r, aprov, membros);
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
    const lotes = ids.length ? await q(sb.from('lotes').select('*').in('item_id', ids).gt('saldo', 0).order('entrada_em')) : [];
    const inputs = r.itens.map(i => h('input', { type: 'number', step: '0.01', min: 0, value: Math.max(0, Number(i.qtd) - Number(i.atendida || 0)), style: { width: '90px' } }));
    const selLotes = r.itens.map(i => {
      const ls = lotes.filter(l => l.item_id === i.item_id && (!i.marca || l.marca === i.marca || !l.marca));
      if (ls.length < 2) return null;
      const novo = ls[ls.length - 1];
      return h('select', {}, ls.map((l, k) => h('option', { value: l.id, selected: k === 0 },
        `${k === ls.length - 1 ? 'Estoque novo' : 'Estoque antigo'}: ${num(l.saldo)} restantes · ${money(l.valor_unit)}/un${l.marca ? ' · ' + l.marca : ''} · ${dt(l.entrada_em)}${l.id === novo.id ? '' : ''}`)));
    });
    const temAntigo = selLotes.some(Boolean);
    const ok = await modal(`Atender requisição nº ${r.numero}`, h('div', {},
      h('p', { class: 'small muted' }, 'Informe quanto está entregando agora de cada item. O que faltar fica pendente para depois.'),
      temAntigo ? h('p', { class: 'small', style: { color: 'var(--warn)', fontWeight: 600 } }, 'Este material tem estoque antigo ativo. Escolha se quer usar o antigo ou o novo (cada um mantém o preço que foi pago).') : null,
      h('div', { class: 'stack' }, r.itens.map((i, k) => h('div', { class: 'card', style: { padding: '.6rem', background: 'var(--bg)' } },
        h('div', { style: { fontWeight: 600 } }, i.descricao + (i.marca ? ` · ${i.marca}` : '')),
        h('div', { class: 'small muted' }, `Pendente: ${num(Number(i.qtd) - Number(i.atendida || 0))} ${i.unidade || ''} · em estoque: ${num(est(i.item_id).quantidade)} ${est(i.item_id).unidade || ''}${Number(i.fator) > 1 ? ` (1 ${i.unidade} = ${num(i.fator)} ${est(i.item_id).unidade})` : ''}`),
        h('div', { class: 'row', style: { marginTop: '.3rem' } }, h('span', { class: 'small' }, 'Entregar agora:'), inputs[k], h('span', { class: 'small' }, i.unidade || ''), selLotes[k]))))),
    { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Confirmar entrega', cls: 'primary', value: true }] });
    if (!ok) return;
    try { const st = await rpc('atender_requisicao', { p_id: r.id, p_qtds: inputs.map(i => Number(i.value || 0)), p_lotes: selLotes.map(s => s?.value || null) }); toast(st === 'entregue' ? 'Requisição atendida' : 'Atendida parcialmente', 'ok'); detalhe(el, r.id); } catch (e) { erro(e); }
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
        return h('tr', {}, h('td', {}, i.descricao + (i.marca ? ` (${i.marca})` : '')), h('td', {}, e.local || '—'), h('td', { class: 'num' }, `${num(i.qtd)} ${i.unidade || ''}`), h('td', { class: 'num' }, num(i.atendida || 0)),
          h('td', { class: 'num' }, num(pend)), h('td', { class: 'num' }, num(i.devolvida || 0)), h('td', { class: 'num' }, num(i.sucata || 0)),
          h('td', { class: 'num' }, e.quantidade !== undefined ? `${num(e.quantidade)} ${e.unidade || ''}` : '—'),
          h('td', {}, pend <= 0 ? badge('atendido', 'ok') : Number(i.atendida || 0) > 0 ? badge('parcial', 'brand') : badge('pendente', 'warn')));
      }))))),
    h('div', { class: 'card' }, h('h2', {}, 'Histórico'), h('ul', { class: 'list' },
      h('li', {}, h('div', { class: 'grow' }, h('div', { class: 't' }, 'Pedido criado'), h('div', { class: 's' }, `${nomeMembro(membros, r.solicitante)} · ${dt(r.created_at, true)}`))),
      aprov.map(a => h('li', {}, h('div', { class: 'grow' }, h('div', { class: 't' }, a.decisao), h('div', { class: 's' }, `${nomeMembro(membros, a.por)} · ${dt(a.em, true)}${a.comentario ? ' · ' + a.comentario : ''}`)))))));
}
