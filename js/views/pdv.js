import { h, clear, dt, money, empty, erro, toast, formModal, confirmar, modal, btn, icon, badge, tabs, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { pode, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { brcode, qrDataUrl } from '../lib/pix.js';

export default async function (el) {
  if (!pode('pdv')) return clear(el, empty('Você não tem acesso ao PDV.', 'pos'));
  const corpo = h('div');
  const abrir = k => ({ vender, produtos, vendas }[k])(corpo).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'PDV — vendas em eventos')),
    tabs([['vender', 'Vender'], ['produtos', 'Produtos'], ['vendas', 'Vendas e fechamento']], 'vender', abrir), corpo);
  await abrir('vender');
}

async function vender(el) {
  const [prods, pix] = await Promise.all([
    q(sb.from('produtos_pdv').select('*').eq('ativo', true).order('nome')),
    q(sb.from('pix_config').select('chave,tipo,nome_recebedor,cidade').maybeSingle()),
  ]);
  if (!prods.length) return clear(el, empty('Cadastre os produtos na aba "Produtos" para começar a vender.', 'pos'));
  const evento = h('input', { value: localStorage.getItem('agore_pdv_evento') || '', placeholder: 'Nome do evento (ex.: Festa Junina)', onchange: e => localStorage.setItem('agore_pdv_evento', e.target.value.trim()) });
  const carrinho = new Map();
  const lista = h('ul', { class: 'list' });
  const total = h('div', { class: 'total-big' }, money(0));
  let forma = 'dinheiro';
  const formaBtns = h('div', { class: 'row' });
  const desenharForma = () => clear(formaBtns, ['dinheiro', 'pix'].map(f =>
    h('button', { class: 'btn grow ' + (forma === f ? 'primary' : ''), onclick: () => { forma = f; desenharForma(); } }, f === 'dinheiro' ? 'Dinheiro' : 'Pix')));
  const soma = () => [...carrinho.values()].reduce((s, i) => s + i.preco * i.qtd, 0);
  const desenhar = () => {
    clear(lista, carrinho.size ? [...carrinho.values()].map(i => h('li', {},
      h('div', { class: 'grow' }, h('div', { class: 't' }, i.nome), h('div', { class: 's' }, `${i.qtd} × ${money(i.preco)}`)),
      h('button', { class: 'btn sm', onclick: () => { i.qtd--; if (!i.qtd) carrinho.delete(i.id); desenhar(); } }, '−'),
      h('button', { class: 'btn sm', onclick: () => { i.qtd++; desenhar(); } }, '+'))) : h('li', { class: 'muted' }, 'Toque nos produtos para adicionar.'));
    total.textContent = money(soma());
  };
  const registrar = async () => {
    const ev = evento.value.trim();
    if (!ev) return toast('Informe o nome do evento.', 'bad');
    if (!carrinho.size) return toast('Carrinho vazio.', 'bad');
    const tot = soma();
    if (forma === 'pix') {
      if (!pix?.chave) return toast('A chave Pix ainda não foi aprovada. Use dinheiro ou cadastre a chave.', 'bad');
      const img = h('img', { alt: 'QR Code Pix', style: { width: '240px', maxWidth: '100%', display: 'block', margin: '0 auto' } });
      img.src = await qrDataUrl(brcode({ ...pix, nome: pix.nome_recebedor, valor: tot }));
      const ok = await modal('Pagamento por Pix', h('div', { style: { textAlign: 'center' } },
        h('div', { class: 'total-big' }, money(tot)), img,
        h('p', { class: 'small muted' }, 'Mostre o QR Code. O dinheiro cai direto na conta do grêmio — confirme no extrato depois.')),
        { actions: [{ label: 'Cancelar', value: false }, { label: 'Registrar venda', cls: 'primary', value: true }] });
      if (!ok) return;
    }
    try {
      await q(sb.from('vendas_pdv').insert({ evento: ev, forma, total: tot, itens: [...carrinho.values()].map(({ nome, preco, qtd }) => ({ nome, preco, qtd })), confirmado: forma === 'dinheiro' }));
      localStorage.setItem('agore_pdv_evento', ev);
      carrinho.clear(); desenhar(); forma = 'dinheiro'; desenharForma();
      toast('Venda registrada: ' + money(tot), 'ok');
    } catch (e) { erro(e); }
  };
  desenhar(); desenharForma();
  clear(el, h('label', { class: 'f' }, h('span', {}, 'Evento'), evento),
    h('div', { class: 'pdv' },
      h('div', { class: 'pdv-prods' }, prods.map(p => h('button', { onclick: () => {
        const it = carrinho.get(p.id) || { id: p.id, nome: p.nome, preco: Number(p.preco), qtd: 0 };
        it.qtd++; carrinho.set(p.id, it); desenhar();
      } }, p.nome, h('small', {}, money(p.preco))))),
      h('div', { class: 'card' }, h('h2', {}, 'Venda atual'), lista,
        h('div', { class: 'row between', style: { margin: '1rem 0' } }, h('span', { class: 'muted' }, 'Total'), total),
        formaBtns, h('div', { style: { height: '.6rem' } }),
        h('button', { class: 'btn primary block', onclick: registrar }, icon('check'), 'Registrar venda'))));
}

async function produtos(el) {
  const lista = await q(sb.from('produtos_pdv').select('*').order('ativo', { ascending: false }).order('nome'));
  const editar = async p => {
    const v = await formModal(p ? 'Editar produto' : 'Novo produto', [
      { name: 'nome', label: 'Nome', required: true }, { name: 'preco', label: 'Preço (R$)', type: 'money', required: true, min: 0 },
      { name: 'ativo', label: 'À venda', type: 'checkbox', value: true },
    ], p || { ativo: true });
    if (!v) return;
    try { if (p) await q(sb.from('produtos_pdv').update(v).eq('id', p.id)); else await q(sb.from('produtos_pdv').insert(v)); produtos(el); } catch (e) { erro(e); }
  };
  clear(el, h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Novo produto', () => editar(null), 'primary', 'plus')),
    h('div', { class: 'card' }, table([
      { label: 'Produto', key: 'nome' }, { label: 'Preço', num: true, render: p => money(p.preco) },
      { label: '', render: p => p.ativo ? badge('à venda', 'ok') : badge('pausado') },
    ], lista, editar)));
}

async function vendas(el) {
  const [abertas, fechamentos, membros] = await Promise.all([
    q(sb.from('vendas_pdv').select('*').is('fechamento_id', null).order('created_at', { ascending: false })),
    q(sb.from('fechamentos_pdv').select('*').order('created_at', { ascending: false }).limit(30)),
    membrosDaEscola(),
  ]);
  const porEvento = new Map();
  abertas.forEach(v => { if (!porEvento.has(v.evento)) porEvento.set(v.evento, []); porEvento.get(v.evento).push(v); });
  const fechar = async (ev, lst) => {
    const tot = lst.reduce((s, v) => s + Number(v.total), 0);
    const din = lst.filter(v => v.forma === 'dinheiro').reduce((s, v) => s + Number(v.total), 0);
    const pend = lst.filter(v => v.forma === 'pix' && !v.confirmado).length;
    const r = await formModal(`Fechar caixa — ${ev}`, [
      { name: 'contado', label: `Total conferido (dinheiro contado + Pix no extrato). Sistema: ${money(tot)} (dinheiro ${money(din)})`, type: 'money', required: true, value: tot },
    ], {}, { okLabel: 'Fechar caixa' });
    if (!r) return;
    if (pend && !await confirmar(`Ainda há ${pend} venda(s) por Pix sem confirmação. Fechar mesmo assim?`)) return;
    try {
      await rpc('fechar_caixa_pdv', { p_evento: ev, p_contado: r.contado });
      const dif = r.contado - tot;
      toast(dif === 0 ? 'Caixa fechado sem diferença!' : `Caixa fechado. Diferença: ${money(dif)}`, dif === 0 ? 'ok' : 'bad');
      vendas(el);
    } catch (e) { erro(e); }
  };
  clear(el,
    porEvento.size ? [...porEvento].map(([ev, lst]) => h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, ev), btn('Fechar caixa', () => fechar(ev, lst), 'primary')),
      h('div', { class: 'small muted', style: { margin: '.3rem 0 .6rem' } }, `${lst.length} vendas · ${money(lst.reduce((s, v) => s + Number(v.total), 0))}`),
      table([
        { label: 'Hora', render: v => dt(v.created_at, true) },
        { label: 'Itens', render: v => v.itens.map(i => `${i.qtd}× ${i.nome}`).join(', ') },
        { label: 'Total', num: true, render: v => money(v.total) },
        { label: 'Forma', render: v => v.forma === 'pix'
          ? (v.confirmado ? badge('Pix confirmado', 'ok') : h('button', { class: 'btn sm', onclick: async () => {
            try { await q(sb.from('vendas_pdv').update({ confirmado: true }).eq('id', v.id)); vendas(el); } catch (e) { erro(e); }
          } }, 'Confirmar Pix'))
          : badge('dinheiro') },
        { label: '', render: v => h('button', { class: 'btn sm ghost', title: 'Cancelar venda', onclick: async () => {
          if (await confirmar('Cancelar esta venda?', 'Cancelar venda', 'bad')) { try { await q(sb.from('vendas_pdv').delete().eq('id', v.id)); vendas(el); } catch (e) { erro(e); } }
        } }, icon('trash')) },
      ], lst))) : h('div', { class: 'card' }, empty('Nenhuma venda em aberto.', 'pos')),
    h('div', { class: 'card' }, h('h2', {}, 'Fechamentos anteriores'), table([
      { label: 'Data', render: f => dt(f.created_at, true) }, { label: 'Evento', key: 'evento' },
      { label: 'Sistema', num: true, render: f => money(f.total_sistema) }, { label: 'Contado', num: true, render: f => money(f.total_contado) },
      { label: 'Diferença', num: true, render: f => badge(money(f.diferenca), Number(f.diferenca) === 0 ? 'ok' : 'bad') },
      { label: 'Por', render: f => nomeMembro(membros, f.por) },
    ], fechamentos)));
}
