// Requisição de compra completa: aprovações com assinatura, cotação por fornecedor, pedidos, recebimento com NF, devoluções
import { h, clear, dt, money, num, hoje, empty, erro, toast, formModal, confirmar, modal, btn, icon, badge } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, ehAdm, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarArquivo, urlArquivoPorId, minhaSalaId } from '../lib/files.js';
import { blocoAssinaturas, assinaturasHTML, janelaImpressao, esc } from '../lib/assinatura.js';
import { editarFornecedor, endereco, STATUS_PEDIDO, REEMBOLSO, CANAIS } from './fornecedores.js';

export const DESTINOS = {
  material: 'Material de consumo', materia_prima: 'Matéria-prima (para produzir algo)', ferramenta: 'Ferramenta',
  patrimonio: 'Patrimônio / equipamento', projeto: 'Para um projeto específico', outro: 'Outros',
};
export const PAGAMENTOS = { pix: 'Pix', dinheiro: 'Dinheiro', cartao_credito: 'Cartão de crédito', cartao_debito: 'Cartão de débito', boleto: 'Boleto', transferencia: 'Transferência', credito_loja: 'Crédito na loja', outros: 'Outros' };
export const RECURSOS = { caixa: 'Caixa do grêmio', verba: 'Verba (escola / programa)', doacao: 'Doação', patrocinio: 'Patrocínio', outros: 'Outros' };
export const MODALIDADES = { presencial: 'Compra presencial (já trouxe)', retirada: 'Vai buscar na loja', entrega: 'Entrega' };
export const ST_COMPRA = {
  pendente_presidencia: ['Aguardando Presidência', 'warn'], pendente_financeiro: ['Aguardando Financeiro', 'warn'], pendente_escola: ['Aguardando responsável da escola', 'warn'],
  aprovada: ['Aprovada — comprar', 'brand'], em_compra: ['Comprando (parte já comprada)', 'brand'], comprada: ['Comprada — aguardando chegar', 'brand'],
  recebida: ['Recebida', 'ok'], recusada: ['Recusada', 'bad'], cancelada: ['Cancelada', ''],
};
const ETAPA = { pendente_presidencia: 'Presidência', pendente_financeiro: 'Financeiro', pendente_escola: 'Responsável da escola', compra: 'Compra', recebimento: 'Recebimento', devolucao: 'Devolução' };
export const possoComprar = () => pode('aprovar_financeiro') || pode('caixa');

async function salaTesouraria() {
  return (await q(sb.from('salas').select('id').eq('setor', 'tesouraria').maybeSingle()))?.id || await minhaSalaId();
}
async function enviarNF(file) { return (await enviarArquivo(file, await salaTesouraria(), { categoria: 'nota fiscal' })).id; }

// Última compra de cada material (fornecedor, valor, data)
export async function ultimasCompras(ids) {
  if (!ids.length) return {};
  const rows = await q(sb.from('compra_itens').select('item_id,valor_unit,unidade,marca,created_at,pedidos_compra(fornecedor_id,fornecedor_nome,data_compra,status)')
    .in('item_id', ids).order('created_at', { ascending: false }).limit(400));
  const out = {};
  rows.filter(r => r.pedidos_compra?.status !== 'cancelado').forEach(r => { if (!out[r.item_id]) out[r.item_id] = r; });
  return out;
}

// ---------------- nova requisição de compra ----------------
export async function novaCompra(pre = {}) {
  const [itensCad, forns, projetos] = await Promise.all([
    q(sb.from('itens').select('id,nome,unidade,conversoes,unidade_compra,marca,fornecedor_padrao').eq('ativo', true).order('nome')),
    q(sb.from('fornecedores').select('id,nome').eq('ativo', true).order('nome')),
    q(sb.from('solicitacoes').select('id,numero,titulo,tipo').in('tipo', ['projeto', 'orcamento']).eq('status', 'aprovada').order('created_at', { ascending: false }).limit(50))]);
  const ult = await ultimasCompras(itensCad.map(i => i.id).slice(0, 300));
  const dlItens = h('datalist', { id: 'dl-itens' }, itensCad.map(i => h('option', { value: i.nome })));
  const dlForn = h('datalist', { id: 'dl-forn' }, forns.map(f => h('option', { value: f.nome })));
  const linhas = h('div', { class: 'stack' });
  const total = h('b', {}, money(0));
  const recalcular = () => { let t = 0; linhas.querySelectorAll('[data-l]').forEach(l => { t += Number(l.querySelector('[data-k=qtd]').value || 0) * Number(l.querySelector('[data-k=valor]').value || 0); }); total.textContent = money(t); };
  const addLinha = (v = {}) => {
    const nome = h('input', { list: 'dl-itens', placeholder: 'Material ou peça (escolha ou digite um novo)', value: v.descricao || '', 'data-k': 'descricao' });
    const un = h('select', { 'data-k': 'unidade', style: { width: '110px' } });
    const unLivre = h('input', { placeholder: 'un', style: { width: '80px' }, 'data-k': 'unidade_livre', value: v.unidade || 'un' });
    const info = h('div', { class: 'small muted' });
    const qtd = h('input', { type: 'number', min: '0.01', step: '0.01', value: v.qtd || 1, style: { width: '80px' }, 'data-k': 'qtd', oninput: recalcular });
    const valor = h('input', { type: 'number', min: '0', step: '0.01', placeholder: 'R$ un. estim.', value: v.valor || '', style: { width: '120px' }, 'data-k': 'valor', oninput: recalcular });
    const marca = h('input', { placeholder: 'Marca (opcional)', value: v.marca || '', style: { width: '140px' }, 'data-k': 'marca' });
    const forn = h('input', { list: 'dl-forn', placeholder: 'Fornecedor sugerido (opcional)', value: v.fornecedor_nome || '', 'data-k': 'fornecedor_nome' });
    const atualizar = () => {
      const it = itensCad.find(i => i.nome.toLowerCase() === nome.value.trim().toLowerCase());
      ln.dataset.item = it?.id || '';
      if (it) {
        const uns = [it.unidade, ...(it.conversoes || []).map(c => c.unidade)];
        clear(un, uns.map(u => h('option', { value: u, selected: u === (v.unidade || it.unidade_compra || it.unidade) }, u + (u === it.unidade ? '' : ` (${(it.conversoes.find(c => c.unidade === u) || {}).fator} ${it.unidade})`))));
        un.style.display = ''; unLivre.style.display = 'none';
        if (!marca.value && it.marca) marca.value = it.marca;
        const u = ult[it.id];
        clear(info, u ? `Última compra: ${money(u.valor_unit)}/${u.unidade || it.unidade} em ${u.pedidos_compra?.fornecedor_nome} (${dt(u.pedidos_compra?.data_compra)})` : 'Ainda não foi comprado pelo sistema.');
        if (u && !valor.value) { valor.value = u.valor_unit; recalcular(); }
        if (u && !forn.value) forn.value = u.pedidos_compra?.fornecedor_nome || '';
      } else {
        un.style.display = 'none'; unLivre.style.display = '';
        clear(info, nome.value.trim() ? 'Material novo — será cadastrado no almoxarifado quando for comprado.' : '');
      }
    };
    nome.addEventListener('change', atualizar); nome.addEventListener('blur', atualizar);
    const ln = h('div', { class: 'card linha-compra', 'data-l': '1', style: { padding: '.6rem', background: 'var(--bg)' } },
      h('div', { class: 'row' }, h('div', { class: 'grow' }, nome), h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { ln.remove(); recalcular(); } }, icon('x'))),
      h('div', { class: 'row', style: { marginTop: '.4rem' } }, qtd, un, unLivre, valor, marca),
      h('div', { style: { marginTop: '.4rem' } }, forn), info);
    linhas.append(ln);
    atualizar(); recalcular();
  };
  (pre.itens?.length ? pre.itens : [{}]).forEach(addLinha);
  const titulo = h('input', { value: pre.titulo || '', placeholder: 'ex.: Material para a feira de ciências' });
  const destino = h('select', {}, Object.entries(DESTINOS).map(([k, l]) => h('option', { value: k, selected: k === (pre.destino || 'material') }, l)));
  const projeto = h('input', { value: pre.projeto || '', placeholder: 'Nome do projeto / para que vai produzir' });
  const vinculo = h('select', {}, h('option', { value: '' }, 'Nenhum'), projetos.map(p => h('option', { value: p.id, selected: p.id === pre.solicitacao_id }, `${p.tipo === 'projeto' ? 'Projeto' : 'Orçamento'} nº ${p.numero} — ${p.titulo}`)));
  const prioridade = h('select', {}, h('option', { value: 'normal' }, 'Normal'), h('option', { value: 'urgente' }, 'Urgente'));
  const ate = h('input', { type: 'date' });
  const just = h('textarea', { placeholder: 'Para que é a compra, por que é necessária…' }, pre.justificativa || '');
  const orc = h('input', { type: 'file', accept: 'image/*,application/pdf' });
  const ok = await modal('Requisição de compra', h('div', {}, dlItens, dlForn,
    h('label', { class: 'f' }, h('span', {}, 'Título *'), titulo),
    h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, 'A compra é de'), destino), h('label', { class: 'f' }, h('span', {}, 'Projeto / produção'), projeto)),
    h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, 'Ligada a projeto ou orçamento aprovado'), vinculo),
      h('div', { class: 'row' }, h('label', { class: 'f grow' }, h('span', {}, 'Prioridade'), prioridade), h('label', { class: 'f grow' }, h('span', {}, 'Precisa até'), ate))),
    h('div', { class: 'small', style: { fontWeight: 700, margin: '.4rem 0' } }, 'Itens'), linhas,
    h('div', { class: 'row between', style: { margin: '.5rem 0 1rem' } }, h('button', { class: 'btn sm', type: 'button', onclick: () => addLinha() }, icon('plus'), 'Adicionar item'), h('span', {}, 'Estimado: ', total)),
    h('label', { class: 'f' }, h('span', {}, 'Justificativa / detalhes *'), just),
    h('label', { class: 'f' }, h('span', {}, 'Orçamento (foto ou PDF, opcional)'), orc),
    h('p', { class: 'small muted' }, 'Caminho: Presidência aprova → Financeiro aprova → (responsável da escola, quando precisar) → Financeiro compra → recebe com nota fiscal → entra no almoxarifado.')),
  { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Enviar requisição', cls: 'primary', value: true }] });
  if (!ok) return null;
  const itens = [...linhas.querySelectorAll('[data-l]')].map(ln => {
    const g = k => ln.querySelector(`[data-k=${k}]`);
    const it = itensCad.find(i => i.id === ln.dataset.item);
    const fn = g('fornecedor_nome').value.trim();
    const f = forns.find(x => x.nome.toLowerCase() === fn.toLowerCase());
    return { item_id: it?.id || null, descricao: it?.nome || g('descricao').value.trim(), qtd: Number(g('qtd').value || 0), unidade: it ? g('unidade').value : (g('unidade_livre').value.trim() || 'un'),
      valor: Number(g('valor').value || 0), marca: g('marca').value.trim() || null, fornecedor_id: f?.id || null, fornecedor_nome: fn || null };
  }).filter(i => i.descricao && i.qtd > 0);
  if (!titulo.value.trim() || !itens.length || !just.value.trim()) { toast('Preencha título, justificativa e pelo menos um item.', 'bad'); return null; }
  try {
    let orcamento_arquivo = null;
    if (orc.files[0]) orcamento_arquivo = (await enviarArquivo(orc.files[0], await minhaSalaId(), { categoria: 'orçamento' })).id;
    const r = await q(sb.from('requisicoes').insert({
      tipo: 'compra', titulo: titulo.value.trim(), justificativa: just.value.trim(), itens, orcamento_arquivo, destino: destino.value,
      projeto: projeto.value.trim() || null, solicitacao_id: vinculo.value || null, prioridade: prioridade.value, necessario_ate: ate.value || null,
    }).select().single());
    toast('Requisição enviada para a Presidência', 'ok');
    location.hash = '#/requisicoes/' + r.id;
    return r;
  } catch (e) { erro(e); return null; }
}

// ---------------- detalhe ----------------
export async function detalheCompra(el, r, aprov, membros) {
  const [pedidos, citens, forns, devol, vinc] = await Promise.all([
    q(sb.from('pedidos_compra').select('*').eq('requisicao_id', r.id).order('created_at')),
    q(sb.from('compra_itens').select('*').eq('requisicao_id', r.id).order('idx')),
    q(sb.from('fornecedores').select('*').eq('ativo', true).order('nome')),
    q(sb.from('devolucoes_fornecedor').select('*').in('pedido_id', (await q(sb.from('pedidos_compra').select('id').eq('requisicao_id', r.id))).map(p => p.id).concat(['00000000-0000-0000-0000-000000000000'])).order('created_at')),
    r.solicitacao_id ? q(sb.from('solicitacoes').select('id,numero,titulo,tipo').eq('id', r.solicitacao_id).maybeSingle()) : null]);
  const recarregar = () => import('./requisicoes.js').then(m => m.default(el, [r.id]));
  const st = ST_COMPRA[r.status] || [r.status, ''];
  const decide = (r.status === 'pendente_presidencia' && pode('aprovar_presidencia')) || (r.status === 'pendente_financeiro' && pode('aprovar_financeiro')) || (r.status === 'pendente_escola' && ehAdm());
  const comprando = ['aprovada', 'em_compra'].includes(r.status) && possoComprar();
  const semPedido = r.itens.map((it, k) => ({ ...it, idx: k + 1 })).filter(it => !it.pedido_id);
  const pedidoDe = id => pedidos.find(p => p.id === id);

  const decidir = async aprovar => {
    const c = h('textarea', { placeholder: aprovar ? 'Comentário (opcional)' : 'Motivo da recusa' });
    const esc2 = h('input', { type: 'checkbox' });
    const ok = await modal(aprovar ? 'Aprovar e assinar' : 'Recusar', h('div', {},
      h('label', { class: 'f' }, h('span', {}, aprovar ? 'Comentário' : 'Motivo *'), c),
      aprovar && r.status === 'pendente_financeiro' ? h('label', { class: 'chk' }, esc2, 'Precisa também da aprovação do responsável da escola') : null,
      aprovar ? h('p', { class: 'small muted' }, S.membro?.assinatura_img ? 'Sua assinatura (do Perfil) vai junto com a aprovação.' : 'Você ainda não desenhou sua assinatura no Perfil — a aprovação fica registrada com seu nome e um código.') : null),
    { actions: [{ label: 'Cancelar', value: false }, { label: aprovar ? 'Aprovar e assinar' : 'Recusar', cls: aprovar ? 'ok' : 'bad', value: true }] });
    if (!ok) return;
    try { const novo = await rpc('decidir_requisicao', { p_id: r.id, p_aprovar: aprovar, p_comentario: c.value.trim() || null, p_enviar_escola: esc2.checked }); toast(ST_COMPRA[novo]?.[0] || novo, 'ok'); recarregar(); }
    catch (e) { erro(e); }
  };

  const linha = (k, v) => v ? h('tr', {}, h('th', {}, k), h('td', {}, v)) : null;
  const atrasado = p => ['aguardando_entrega', 'aguardando_retirada', 'recebido_parcial'].includes(p.status) && p.prazo_entrega && p.prazo_entrega < hoje();
  const pagosTot = pedidos.filter(p => p.status !== 'cancelado').reduce((s, p) => s + Number(p.valor_total), 0);

  clear(el,
    h('a', { href: '#/requisicoes', class: 'small' }, '‹ Requisições'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, `Requisição de compra nº ${r.numero}`), h('div', { class: 'small muted' }, r.titulo)),
      h('div', { class: 'row' }, r.prioridade === 'urgente' ? badge('URGENTE', 'bad') : null, badge(...st))),
    h('div', { class: 'row', style: { marginBottom: '.8rem' } },
      decide ? [btn('Aprovar e assinar', () => decidir(true), 'ok', 'check'), btn('Recusar', () => decidir(false), 'bad', 'x')] : null,
      comprando && semPedido.length ? btn('Registrar compra', () => registrarPedido(r, semPedido, forns, recarregar), 'primary', 'cart') : null,
      btn('Imprimir', () => imprimir(r, pedidos, citens, aprov, membros), '', 'down'),
      r.orcamento_arquivo ? btn('Ver orçamento', () => urlArquivoPorId(r.orcamento_arquivo).catch(erro), '', 'file') : null,
      r.solicitante === S.user.id && r.status.startsWith('pendente') ? btn('Cancelar requisição', async () => {
        if (!await confirmar('Cancelar esta requisição?')) return; try { await rpc('cancelar_requisicao', { p_id: r.id }); recarregar(); } catch (e) { erro(e); } }, 'ghost') : null),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('h2', {}, 'Dados'), h('table', { class: 'tbl' }, h('tbody', {},
        linha('Compra de', DESTINOS[r.destino] || '—'), linha('Projeto / produção', r.projeto),
        linha('Vinculada a', vinc ? h('a', { href: '#/solicitacoes/' + vinc.id }, `${vinc.tipo === 'projeto' ? 'Projeto' : 'Orçamento'} nº ${vinc.numero} — ${vinc.titulo}`) : null),
        linha('Solicitante', `${nomeMembro(membros, r.solicitante)} · ${SETORES[r.setor] || 'Escola'}`), linha('Aberta em', dt(r.created_at, true)),
        linha('Precisa até', r.necessario_ate ? dt(r.necessario_ate) : null), linha('Justificativa', r.justificativa),
        linha('Estimado', money(r.valor_total)), linha('Comprado', pedidos.length ? money(pagosTot) : null),
        linha('Diferença', pedidos.length ? h('span', { style: { color: pagosTot > r.valor_total ? 'var(--bad)' : 'var(--ok)' } }, money(pagosTot - r.valor_total)) : null)))),
      h('div', { class: 'card' }, h('h2', {}, 'Aprovações e assinaturas'),
        h('ul', { class: 'list' },
          h('li', {}, icon('plus'), h('div', { class: 'grow' }, h('div', { class: 't' }, 'Requisição criada'), h('div', { class: 's' }, `${nomeMembro(membros, r.solicitante)} · ${dt(r.created_at, true)}`))),
          aprov.map(a => h('li', {}, icon(/recus|cancel/.test(a.decisao) ? 'x' : 'check'),
            h('div', { class: 'grow' }, h('div', { class: 't' }, `${ETAPA[a.etapa] || a.etapa}: ${a.decisao}`),
              h('div', { class: 's' }, `${a.assinante_nome || nomeMembro(membros, a.por)}${a.assinante_cargo ? ' (' + a.assinante_cargo + ')' : ''} · ${dt(a.em, true)}`),
              a.comentario ? h('div', { class: 's' }, '“' + a.comentario + '”') : null))),
          r.status.startsWith('pendente') ? h('li', {}, icon('help'), h('div', { class: 'grow s' }, 'Próxima etapa: ' + st[0])) : null),
        blocoAssinaturas(aprov.filter(a => ['pendente_presidencia', 'pendente_financeiro', 'pendente_escola'].includes(a.etapa))))),
    h('div', { class: 'card' }, h('h2', {}, 'Itens'), h('div', { class: 'scroll-x' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, ['#', 'Material', 'Qtd', 'Marca', 'Estimado', 'Fornecedor sugerido', 'Situação'].map((t, k) => h('th', { class: [2, 4].includes(k) ? 'num' : '' }, t)))),
      h('tbody', {}, r.itens.map((it, k) => {
        const p = pedidoDe(it.pedido_id);
        return h('tr', {}, h('td', {}, String(k + 1)),
          h('td', {}, it.item_id ? h('a', { href: '#/almoxarifado/item/' + it.item_id }, it.descricao) : it.descricao),
          h('td', { class: 'num' }, `${num(it.qtd)} ${it.unidade || ''}`), h('td', {}, it.marca || '—'),
          h('td', { class: 'num' }, money(Number(it.qtd) * Number(it.valor || 0))), h('td', {}, it.fornecedor_nome || '—'),
          h('td', {}, p ? badge(`${p.fornecedor_nome}: ${STATUS_PEDIDO[p.status][0].toLowerCase()}`, STATUS_PEDIDO[p.status][1]) : badge(['aprovada', 'em_compra'].includes(r.status) ? 'a comprar' : '—', ['aprovada', 'em_compra'].includes(r.status) ? 'warn' : '')));
      }))))),
    pedidos.length ? h('div', {}, h('h2', { style: { margin: '1rem 0 .5rem' } }, 'Pedidos / compras'),
      pedidos.map(p => cartaoPedido(p, citens.filter(c => c.pedido_id === p.id), forns, devol, atrasado(p), recarregar))) : null,
    devol.length ? h('div', { class: 'card' }, h('h2', {}, 'Devoluções ao fornecedor'), h('ul', { class: 'list' }, devol.map(d => {
      const ci = citens.find(c => c.id === d.compra_item_id) || {};
      return h('li', {}, h('div', { class: 'grow' }, h('div', { class: 't' }, `${num(d.qtd)}× ${ci.descricao} — ${d.motivo}`),
        h('div', { class: 's' }, `${REEMBOLSO[d.reembolso]} · ${money(d.valor)}${d.previsto_em ? ' · previsto ' + dt(d.previsto_em) : ''} · ${dt(d.created_at)}`)),
      d.status === 'concluida' ? badge(d.reembolso === 'credito_loja' ? 'crédito lançado' : 'concluída', 'ok')
        : possoComprar() || pode('almoxarifado') ? btn(d.reembolso === 'dinheiro' ? 'Dinheiro devolvido' : 'Troca recebida', async () => {
          if (!await confirmar(d.reembolso === 'dinheiro' ? `Confirmar que a loja devolveu ${money(d.valor)}? Entra no caixa.` : 'Confirmar que o item da troca chegou? Volta para o estoque.')) return;
          try { await rpc('concluir_devolucao', { p_id: d.id }); toast('Devolução concluída', 'ok'); recarregar(); } catch (e) { erro(e); } }, 'sm ok') : badge('aguardando', 'warn'));
    }))) : null);
}

function cartaoPedido(p, itens, forns, devol, atraso, recarregar) {
  const f = forns.find(x => x.id === p.fornecedor_id);
  const aberto = ['aguardando_retirada', 'aguardando_entrega', 'recebido_parcial'].includes(p.status);
  const gerir = possoComprar() || pode('almoxarifado');
  const linha = (k, v) => v ? h('tr', {}, h('th', {}, k), h('td', {}, v)) : null;
  return h('div', { class: 'card' },
    h('div', { class: 'row between' }, h('div', {}, h('h2', { style: { margin: 0 } }, `${p.fornecedor_nome} — pedido ${p.numero_pedido || 's/ nº'}`),
      h('div', { class: 'small muted' }, `${MODALIDADES[p.modalidade]} · comprado em ${dt(p.data_compra)}`)),
    h('div', { class: 'row' }, atraso ? badge('ATRASADO', 'bad') : null, badge(...STATUS_PEDIDO[p.status]))),
    h('div', { class: 'grid c2', style: { marginTop: '.6rem' } },
      h('table', { class: 'tbl' }, h('tbody', {},
        linha('Valor', `${money(p.valor_itens)}${Number(p.frete) ? ' + frete ' + money(p.frete) : ''}${Number(p.desconto) ? ' − desc. ' + money(p.desconto) : ''} = ${money(p.valor_total)}`),
        linha('Pagamento', `${PAGAMENTOS[p.forma_pagamento]}${p.pagamento_obs ? ' · ' + p.pagamento_obs : ''}`),
        linha('Recurso', `${RECURSOS[p.recurso]}${p.recurso_obs ? ' · ' + p.recurso_obs : ''}`),
        linha('Prazo de entrega', p.prazo_entrega ? dt(p.prazo_entrega) : null), linha('Rastreio', p.rastreio),
        linha(p.modalidade === 'retirada' ? 'Buscar em' : 'Endereço', p.local_retirada || (f ? endereco(f) : null)),
        linha('Loja', f ? h('span', {}, [CANAIS[f.canal], f.plataforma, f.telefone || f.whatsapp].filter(Boolean).join(' · '), f.url ? [' · ', h('a', { href: f.url, target: '_blank', rel: 'noopener' }, 'abrir site')] : null) : null))),
      h('table', { class: 'tbl' }, h('tbody', {},
        linha('Nota fiscal', p.sem_nf ? 'Sem nota fiscal' : p.nf_numero ? 'NF ' + p.nf_numero : 'pendente'),
        linha('Recebido por', p.recebido_por ? `${p.recebido_por} em ${dt(p.recebido_em)}` : null),
        linha('Conferência', p.conferido ? (p.conferido === 'completo' ? 'Veio tudo' : 'Veio incompleto') : null),
        linha('Obs.', p.obs_recebimento), linha('Avaliação', p.avaliacao ? '★'.repeat(p.avaliacao) + '☆'.repeat(5 - p.avaliacao) : null)))),
    h('div', { class: 'scroll-x' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, ['Item', 'Qtd', 'Unit.', 'Total', 'Recebida', 'Devolvida', ''].map((t, k) => h('th', { class: k && k < 6 ? 'num' : '' }, t)))),
      h('tbody', {}, itens.map(c => h('tr', {}, h('td', {}, c.descricao + (c.marca ? ` (${c.marca})` : '')),
        h('td', { class: 'num' }, `${num(c.qtd)} ${c.unidade || ''}`), h('td', { class: 'num' }, money(c.valor_unit)), h('td', { class: 'num' }, money(c.qtd * c.valor_unit)),
        h('td', { class: 'num' }, num(c.recebida)), h('td', { class: 'num' }, num(c.devolvida)),
        h('td', {}, gerir && Number(c.recebida) - Number(c.devolvida) > 0 ? h('button', { class: 'btn sm ghost', onclick: () => devolverItem(c, p, recarregar) }, 'Devolver') : null)))))),
    h('div', { class: 'row', style: { marginTop: '.6rem' } },
      gerir && aberto ? btn(p.modalidade === 'retirada' ? 'Registrar retirada' : 'Registrar recebimento', () => receber(p, itens, recarregar), 'primary', 'box') : null,
      possoComprar() && aberto ? btn('Prazo / rastreio / nº', () => completar(p, recarregar), 'sm', 'edit') : null,
      p.nf_arquivo ? btn('Ver nota fiscal', () => urlArquivoPorId(p.nf_arquivo).catch(erro), 'sm', 'file') : null,
      possoComprar() && ['aguardando_retirada', 'aguardando_entrega'].includes(p.status) ? btn('Cancelar pedido', async () => {
        const v = await formModal('Cancelar pedido', [{ name: 'm', label: 'Motivo', type: 'textarea', required: true }], {}, { okLabel: 'Cancelar pedido' });
        if (!v) return; try { await rpc('cancelar_pedido', { p_pedido: p.id, p_motivo: v.m }); toast('Pedido cancelado e valor estornado', 'ok'); recarregar(); } catch (e) { erro(e); } }, 'sm ghost') : null),
    devol.some(d => d.pedido_id === p.id && d.status === 'aguardando') ? h('p', { class: 'small', style: { color: 'var(--warn)' } }, 'Há item deste pedido em devolução.') : null);
}

// Registrar um pedido: fornecedor, itens com preço (último preço / preço do fornecedor), pagamento, recurso e como chega
async function registrarPedido(r, itens, forns, recarregar) {
  const ids = itens.map(i => i.item_id).filter(Boolean);
  const [ult, precos, itensCad] = await Promise.all([ultimasCompras(ids),
    ids.length ? q(sb.from('precos_fornecedor').select('*').in('item_id', ids)) : [],
    ids.length ? q(sb.from('itens').select('id,nome,unidade,conversoes').in('id', ids)) : []]);
  let fornecedores = forns;
  const fSel = h('select', {}, h('option', { value: '' }, '— não cadastrado (digite o nome) —'));
  const desenharForn = sel => clear(fSel, h('option', { value: '' }, '— não cadastrado (digite o nome) —'), fornecedores.map(f => h('option', { value: f.id, selected: f.id === sel }, f.nome + (Number(f.saldo_credito) > 0 ? ` (crédito ${money(f.saldo_credito)})` : ''))));
  const sugerido = itens.find(i => i.fornecedor_id)?.fornecedor_id || '';
  desenharForn(sugerido);
  const fNome = h('input', { placeholder: 'Nome do fornecedor não cadastrado', value: itens.find(i => i.fornecedor_nome && !i.fornecedor_id)?.fornecedor_nome || '' });
  const novoF = h('button', { class: 'btn sm', type: 'button', onclick: async () => { const n = await editarFornecedor(null); if (n) { fornecedores = [...fornecedores, n]; desenharForn(n.id); trocarForn(); } } }, icon('plus'), 'Cadastrar fornecedor');
  const totalEl = h('b', {});
  const linhas = itens.map(it => {
    const cad = itensCad.find(c => c.id === it.item_id);
    const chk = h('input', { type: 'checkbox', checked: true, onchange: somar });
    const qtd = h('input', { type: 'number', step: '0.01', min: '0.01', value: it.qtd, style: { width: '80px' }, oninput: somar });
    const un = cad ? h('select', { style: { width: '100px' } }, [cad.unidade, ...(cad.conversoes || []).map(c => c.unidade)].map(u => h('option', { value: u, selected: u === it.unidade }, u)))
      : h('input', { value: it.unidade || 'un', style: { width: '80px' } });
    const valor = h('input', { type: 'number', step: '0.01', min: '0', value: it.valor || '', style: { width: '110px' }, oninput: () => { somar(); avisoPreco(); } });
    const marca = h('input', { value: it.marca || '', placeholder: 'marca', style: { width: '120px' } });
    const atualizar = h('input', { type: 'checkbox', checked: true });
    const info = h('div', { class: 'small muted' });
    const aviso = h('div', { class: 'small' });
    const precoForn = () => precos.find(p => p.item_id === it.item_id && p.fornecedor_id === fSel.value);
    function avisoPreco() {
      const pf = precoForn();
      clear(aviso, pf && Number(valor.value) !== Number(pf.valor)
        ? h('label', { class: 'chk', style: { color: 'var(--warn)' } }, atualizar, `Preço mudou neste fornecedor (era ${money(pf.valor)}). Atualizar o preço cadastrado`)
        : !pf && fSel.value && it.item_id ? h('span', { class: 'muted' }, 'Primeira compra deste material neste fornecedor — o preço será guardado.') : null);
    }
    const preencher = () => {
      const u = ult[it.item_id], pf = precoForn();
      clear(info, [u ? `Última compra: ${money(u.valor_unit)}/${u.unidade || cad?.unidade || 'un'} em ${u.pedidos_compra?.fornecedor_nome} (${dt(u.pedidos_compra?.data_compra)})` : 'Sem compra anterior.',
        pf ? ` · Preço neste fornecedor: ${money(pf.valor)}/${pf.unidade || cad?.unidade || 'un'} (${dt(pf.atualizado_em)})` : ''].join(''));
      if (pf) valor.value = pf.valor; else if (!valor.value && u) valor.value = u.valor_unit;
      avisoPreco(); somar();
    };
    const el = h('div', { class: 'card', style: { padding: '.6rem', background: 'var(--bg)' } },
      h('label', { class: 'chk', style: { fontWeight: 600 } }, chk, `${it.idx}. ${it.descricao}`),
      h('div', { class: 'row', style: { marginTop: '.3rem' } }, qtd, un, valor, marca), info, aviso);
    return { it, el, chk, qtd, un, valor, marca, atualizar, preencher, pegar: () => ({ idx: it.idx, item_id: it.item_id || null, descricao: it.descricao, qtd: Number(qtd.value), unidade: un.value, valor_unit: Number(valor.value || 0), marca: marca.value.trim() || null, atualizar_preco: !precoForn() || atualizar.checked }) };
  });
  const frete = h('input', { type: 'number', step: '0.01', min: 0, value: 0, oninput: somar });
  const desconto = h('input', { type: 'number', step: '0.01', min: 0, value: 0, oninput: somar });
  function somar() {
    const t = linhas.filter(l => l.chk.checked).reduce((s, l) => s + Number(l.qtd.value || 0) * Number(l.valor.value || 0), 0);
    totalEl.textContent = money(t + Number(frete.value || 0) - Number(desconto.value || 0));
  }
  function trocarForn() { fNome.style.display = fSel.value ? 'none' : ''; linhas.forEach(l => l.preencher()); local.value = fSel.value ? endereco(fornecedores.find(f => f.id === fSel.value) || {}) : ''; }
  fSel.addEventListener('change', trocarForn);
  const numero = h('input', { placeholder: 'nº do pedido / da venda' });
  const data = h('input', { type: 'date', value: hoje() });
  const pag = h('select', {}, Object.entries(PAGAMENTOS).map(([k, l]) => h('option', { value: k }, l)));
  const pagObs = h('input', { placeholder: 'ex.: 3x no cartão, pago por fulano…' });
  const rec = h('select', {}, Object.entries(RECURSOS).map(([k, l]) => h('option', { value: k }, l)));
  const recObs = h('input', { placeholder: 'ex.: verba PDDE, doação da APM…' });
  const mod = h('select', {}, Object.entries(MODALIDADES).map(([k, l]) => h('option', { value: k }, l)));
  const local = h('input', { placeholder: 'Onde buscar' });
  const prazo = h('input', { type: 'date' });
  const rastreio = h('input', { placeholder: 'código de rastreio (opcional)' });
  const nfNum = h('input', { placeholder: 'número da NF' });
  const nfFoto = h('input', { type: 'file', accept: 'image/*,application/pdf' });
  const semNf = h('input', { type: 'checkbox' });
  const quem = h('input', { value: S.membro?.nome || '' });
  const blocos = {
    presencial: h('div', {}, h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, 'Nota fiscal nº *'), nfNum), h('label', { class: 'f' }, h('span', {}, 'Foto da nota'), nfFoto)),
      h('label', { class: 'chk' }, semNf, 'Sem nota fiscal'), h('label', { class: 'f' }, h('span', {}, 'Quem comprou / trouxe'), quem)),
    retirada: h('div', {}, h('label', { class: 'f' }, h('span', {}, 'Local de retirada'), local), h('p', { class: 'small muted' }, 'Fica aguardando retirada. Quando buscar, registre a nota fiscal (número e foto).')),
    entrega: h('div', {}, h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, 'Prazo de entrega *'), prazo), h('label', { class: 'f' }, h('span', {}, 'Rastreio'), rastreio)),
      h('p', { class: 'small muted' }, 'Fica aguardando entrega. Quando chegar, registre quem recebeu, a data, se veio tudo e a nota fiscal.')),
  };
  const area = h('div');
  const trocarMod = () => { clear(area, blocos[mod.value]); };
  mod.addEventListener('change', trocarMod); trocarMod();
  trocarForn();
  const ok = await modal(`Registrar compra — requisição nº ${r.numero}`, h('div', {},
    h('label', { class: 'f' }, h('span', {}, 'Fornecedor'), h('div', { class: 'row' }, h('div', { class: 'grow' }, fSel), novoF)), fNome,
    h('div', { class: 'small', style: { fontWeight: 700, margin: '.8rem 0 .3rem' } }, 'Itens deste pedido (desmarque o que vai comprar em outro fornecedor)'),
    h('div', { class: 'stack' }, linhas.map(l => l.el)),
    h('div', { class: 'grid c2', style: { marginTop: '.8rem' } },
      h('label', { class: 'f' }, h('span', {}, 'Nº do pedido'), numero), h('label', { class: 'f' }, h('span', {}, 'Data da compra'), data),
      h('label', { class: 'f' }, h('span', {}, 'Forma de pagamento'), pag), h('label', { class: 'f' }, h('span', {}, 'Detalhe do pagamento'), pagObs),
      h('label', { class: 'f' }, h('span', {}, 'Dinheiro de onde'), rec), h('label', { class: 'f' }, h('span', {}, 'Detalhe do recurso'), recObs),
      h('label', { class: 'f' }, h('span', {}, 'Frete (R$)'), frete), h('label', { class: 'f' }, h('span', {}, 'Desconto (R$)'), desconto)),
    h('label', { class: 'f' }, h('span', {}, 'Como chega'), mod), area,
    h('p', { style: { textAlign: 'right', fontSize: '1.1rem' } }, 'Total do pedido: ', totalEl)),
  { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Registrar compra', cls: 'primary', value: true }] });
  if (!ok) return;
  const escolhidos = linhas.filter(l => l.chk.checked).map(l => l.pegar());
  if (!escolhidos.length) return toast('Marque pelo menos um item.', 'bad');
  if (!fSel.value && !fNome.value.trim()) return toast('Informe o fornecedor.', 'bad');
  try {
    let nf = null;
    if (mod.value === 'presencial' && nfFoto.files[0]) nf = await enviarNF(nfFoto.files[0]);
    await rpc('registrar_pedido', { p_req: r.id, p_itens: escolhidos, p_dados: {
      fornecedor_id: fSel.value || null, fornecedor_nome: fNome.value.trim() || null, numero_pedido: numero.value.trim(), data_compra: data.value,
      forma_pagamento: pag.value, pagamento_obs: pagObs.value.trim(), recurso: rec.value, recurso_obs: recObs.value.trim(), modalidade: mod.value,
      frete: Number(frete.value || 0), desconto: Number(desconto.value || 0), prazo_entrega: prazo.value || null, local_retirada: local.value.trim(), rastreio: rastreio.value.trim(),
      nf_numero: nfNum.value.trim(), nf_arquivo: nf, sem_nf: semNf.checked, recebido_por: quem.value.trim() } });
    toast(mod.value === 'presencial' ? 'Compra registrada e itens no almoxarifado' : 'Compra registrada — aguardando ' + (mod.value === 'retirada' ? 'retirada' : 'entrega'), 'ok');
    recarregar();
  } catch (e) { erro(e); }
}

async function receber(p, itens, recarregar) {
  const membros = await membrosDaEscola();
  const quem = h('input', { list: 'dl-membros', value: S.membro?.nome || '' });
  const dl = h('datalist', { id: 'dl-membros' }, membros.map(m => h('option', { value: m.nome })));
  const data = h('input', { type: 'date', value: hoje() });
  const nfNum = h('input', { value: p.nf_numero || '', placeholder: 'número da NF' });
  const nfFoto = h('input', { type: 'file', accept: 'image/*,application/pdf' });
  const semNf = h('input', { type: 'checkbox' });
  const conf = h('select', {}, h('option', { value: 'completo' }, 'Sim, veio tudo certo'), h('option', { value: 'incompleto' }, 'Não, veio faltando / com problema'));
  const obs = h('textarea', { placeholder: 'O que faltou, avaria, observações…' });
  const nota = h('select', {}, h('option', { value: '' }, '—'), [5, 4, 3, 2, 1].map(n => h('option', { value: n }, '★'.repeat(n))));
  const qtds = itens.map(c => h('input', { type: 'number', step: '0.01', min: 0, value: Number(c.qtd) - Number(c.recebida), style: { width: '90px' } }));
  const ok = await modal(p.modalidade === 'retirada' ? 'Registrar retirada' : 'Registrar recebimento', h('div', {}, dl,
    h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, p.modalidade === 'retirada' ? 'Quem buscou *' : 'Quem recebeu *'), quem), h('label', { class: 'f' }, h('span', {}, 'Data'), data)),
    h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Item'), h('th', { class: 'num' }, 'Falta chegar'), h('th', { class: 'num' }, 'Chegou agora'))),
      h('tbody', {}, itens.map((c, k) => h('tr', {}, h('td', {}, c.descricao), h('td', { class: 'num' }, `${num(c.qtd - c.recebida)} ${c.unidade || ''}`), h('td', { class: 'num' }, qtds[k]))))),
    h('label', { class: 'f' }, h('span', {}, 'Está tudo aqui?'), conf),
    h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, 'Nota fiscal nº *'), nfNum), h('label', { class: 'f' }, h('span', {}, 'Foto da nota fiscal *'), nfFoto)),
    h('label', { class: 'chk' }, semNf, 'Sem nota fiscal (não precisa preencher a nota)'),
    h('label', { class: 'f' }, h('span', {}, 'Observações'), obs), h('label', { class: 'f' }, h('span', {}, 'Avaliação do fornecedor'), nota),
    h('p', { class: 'small muted' }, 'O saldo só entra no almoxarifado agora, com o recebimento.')),
  { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Confirmar', cls: 'primary', value: true }] });
  if (!ok) return;
  try {
    const nf = nfFoto.files[0] ? await enviarNF(nfFoto.files[0]) : null;
    const st = await rpc('receber_pedido', { p_pedido: p.id, p_qtds: qtds.map(i => Number(i.value || 0)), p_dados: {
      recebido_por: quem.value.trim(), recebido_em: data.value, nf_numero: nfNum.value.trim(), nf_arquivo: nf, sem_nf: semNf.checked,
      conferido: conf.value, obs: obs.value.trim(), avaliacao: nota.value || null } });
    toast(st === 'recebido' ? 'Recebido — estoque atualizado' : 'Recebido em parte — o resto continua aguardando', 'ok'); recarregar();
  } catch (e) { erro(e); }
}

async function completar(p, recarregar) {
  const v = await formModal('Dados do pedido', [
    { name: 'numero_pedido', label: 'Nº do pedido' }, { name: 'prazo_entrega', label: 'Prazo de entrega', type: 'date' },
    { name: 'rastreio', label: 'Código de rastreio' }, { name: 'local_retirada', label: 'Local de retirada' }], p);
  if (!v) return;
  try { await q(sb.from('pedidos_compra').update(v).eq('id', p.id)); recarregar(); } catch (e) { erro(e); }
}

async function devolverItem(c, p, recarregar) {
  const max = Number(c.recebida) - Number(c.devolvida);
  const v = await formModal(`Devolver ao fornecedor: ${c.descricao}`, [
    { name: 'qtd', label: `Quantidade (máx. ${num(max)} ${c.unidade || ''})`, type: 'number', step: '0.01', required: true, value: max },
    { name: 'motivo', label: 'Motivo', type: 'textarea', required: true, placeholder: 'defeito, veio errado, sobrou…' },
    { name: 'reembolso', label: 'O fornecedor vai…', type: 'select', required: true, options: Object.entries(REEMBOLSO).filter(([k]) => k !== 'credito_loja' || p.fornecedor_id).map(([value, label]) => ({ value, label })) },
    { name: 'valor', label: 'Valor a receber/creditar (R$)', type: 'money', value: (max * c.valor_unit).toFixed(2) },
    { name: 'previsto', label: 'Quando (previsão)', type: 'date' },
  ], { reembolso: 'dinheiro' }, { okLabel: 'Registrar devolução' });
  if (!v) return;
  try {
    await rpc('devolver_ao_fornecedor', { p_item: c.id, p_qtd: v.qtd, p_motivo: v.motivo, p_reembolso: v.reembolso, p_valor: v.valor, p_previsto: v.previsto });
    toast(v.reembolso === 'credito_loja' ? 'Devolvido — valor ficou como crédito na loja' : 'Devolução registrada', 'ok'); recarregar();
  } catch (e) { erro(e); }
}

// ---------------- impressão: requisição + onde está cada pedido ----------------
function imprimir(r, pedidos, citens, aprov, membros) {
  const itensHtml = `<table><tr><th>#</th><th>Material</th><th class="n">Qtd</th><th>Marca</th><th class="n">Estimado</th><th>Pedido</th></tr>${r.itens.map((it, k) => {
    const p = pedidos.find(x => x.id === it.pedido_id);
    return `<tr><td>${k + 1}</td><td>${esc(it.descricao)}</td><td class="n">${num(it.qtd)} ${esc(it.unidade || '')}</td><td>${esc(it.marca || '')}</td><td class="n">${money(it.qtd * (it.valor || 0))}</td><td>${p ? esc(p.fornecedor_nome + ' — ' + (p.numero_pedido || 's/ nº')) : 'a comprar'}</td></tr>`;
  }).join('')}</table>`;
  const pedHtml = pedidos.filter(p => p.status !== 'cancelado').map(p => `<div class="box"><b>${esc(p.fornecedor_nome)}</b> — pedido <b>${esc(p.numero_pedido || 's/ nº')}</b> <span class="tag">${esc(STATUS_PEDIDO[p.status][0])}</span>
    <div>${esc(MODALIDADES[p.modalidade])}${p.local_retirada ? ' · <b>Buscar em:</b> ' + esc(p.local_retirada) : ''}${p.prazo_entrega ? ' · Prazo: ' + esc(dt(p.prazo_entrega)) : ''}${p.rastreio ? ' · Rastreio: ' + esc(p.rastreio) : ''}</div>
    <div>Pagamento: ${esc(PAGAMENTOS[p.forma_pagamento])} · Recurso: ${esc(RECURSOS[p.recurso])} · Total: ${money(p.valor_total)} · NF: ${p.sem_nf ? 'sem nota' : esc(p.nf_numero || 'pendente')}</div>
    <table><tr><th>Item</th><th class="n">Qtd</th><th class="n">Unit.</th><th class="n">Recebida</th></tr>${citens.filter(c => c.pedido_id === p.id).map(c => `<tr><td>${esc(c.descricao)}</td><td class="n">${num(c.qtd)} ${esc(c.unidade || '')}</td><td class="n">${money(c.valor_unit)}</td><td class="n">${num(c.recebida)}</td></tr>`).join('')}</table></div>`).join('');
  janelaImpressao(`Requisição de compra nº ${r.numero}`, `<h1>Requisição de compra nº ${r.numero} — ${esc(r.titulo)}</h1>
    <div class="mt">${esc(ST_COMPRA[r.status]?.[0] || r.status)} · Solicitante: ${esc(nomeMembro(membros, r.solicitante))} · ${esc(SETORES[r.setor] || '')} · Aberta em ${esc(dt(r.created_at, true))}</div>
    <p><b>Compra de:</b> ${esc(DESTINOS[r.destino] || '—')}${r.projeto ? ' · <b>Projeto:</b> ' + esc(r.projeto) : ''}${r.necessario_ate ? ' · <b>Precisa até:</b> ' + esc(dt(r.necessario_ate)) : ''}</p>
    <p><b>Justificativa:</b> ${esc(r.justificativa || '')}</p><h2>Itens</h2>${itensHtml}
    ${pedHtml ? '<h2>Pedidos — onde está cada um</h2>' + pedHtml : ''}<h2>Aprovações</h2>${assinaturasHTML(aprov)}`, S.escola?.nome) || toast('Permita pop-ups para imprimir.', 'bad');
}

// ---------------- painel: pedidos aguardando chegar e devoluções ----------------
export async function acompanhar(el) {
  const [peds, devol] = await Promise.all([
    q(sb.from('pedidos_compra').select('*, requisicoes(numero,titulo)').in('status', ['aguardando_retirada', 'aguardando_entrega', 'recebido_parcial']).order('prazo_entrega', { nullsFirst: false })),
    q(sb.from('devolucoes_fornecedor').select('*, compra_itens(descricao,requisicao_id), pedidos_compra(fornecedor_nome)').eq('status', 'aguardando').order('previsto_em', { nullsFirst: false }))]);
  const h0 = hoje();
  clear(el,
    h('div', { class: 'card' }, h('h2', {}, 'Pedidos aguardando chegar'), peds.length ? h('ul', { class: 'list' }, peds.map(p => h('li', { class: 'click', onclick: () => { location.hash = '#/requisicoes/' + p.requisicao_id; } },
      icon(p.modalidade === 'retirada' ? 'box' : 'cart'),
      h('div', { class: 'grow' }, h('div', { class: 't' }, `${p.fornecedor_nome} — pedido ${p.numero_pedido || 's/ nº'}`),
        h('div', { class: 's' }, `Req. nº ${p.requisicoes?.numero} ${p.requisicoes?.titulo || ''} · ${money(p.valor_total)}${p.prazo_entrega ? ' · prazo ' + dt(p.prazo_entrega) : ''}${p.local_retirada && p.modalidade === 'retirada' ? ' · buscar em ' + p.local_retirada : ''}`)),
      p.prazo_entrega && p.prazo_entrega < h0 ? badge('atrasado', 'bad') : badge(...STATUS_PEDIDO[p.status])))) : empty('Nenhum pedido aguardando.', 'box')),
    h('div', { class: 'card' }, h('h2', {}, 'Devoluções aguardando reembolso ou troca'), devol.length ? h('ul', { class: 'list' }, devol.map(d => h('li', { class: 'click', onclick: () => { location.hash = '#/requisicoes/' + d.compra_itens?.requisicao_id; } },
      h('div', { class: 'grow' }, h('div', { class: 't' }, `${num(d.qtd)}× ${d.compra_itens?.descricao} — ${d.pedidos_compra?.fornecedor_nome}`),
        h('div', { class: 's' }, `${REEMBOLSO[d.reembolso]} · ${money(d.valor)}${d.previsto_em ? ' · previsto ' + dt(d.previsto_em) : ''}`)),
      d.previsto_em && d.previsto_em < h0 ? badge('atrasado', 'bad') : badge('aguardando', 'warn')))) : empty('Nenhuma devolução pendente.', 'refresh')));
}
