import { h, clear, dt, money, num, empty, erro, toast, formModal, btn, icon, badge } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { pode, SETORES } from '../lib/state.js';

export default async function render(el) {
  const [camps, doacoes] = await Promise.all([
    q(sb.from('campanhas').select('*').order('ativa', { ascending: false }).order('created_at', { ascending: false })),
    q(sb.from('doacoes').select('*').order('created_at', { ascending: false }).limit(500)),
  ]);
  const gerir = pode('campanhas') || pode('caixa');
  const editar = async c => {
    const v = await formModal(c ? 'Editar campanha' : 'Nova campanha', [
      { name: 'nome', label: 'Nome', required: true, placeholder: 'ex.: Agasalho Solidário' },
      { name: 'descricao', label: 'Descrição', type: 'textarea' },
      { name: 'unidade', label: 'O que é arrecadado', required: true, placeholder: 'R$, kg, peças, latas…' },
      { name: 'meta', label: 'Meta (na unidade acima)', type: 'number', step: '0.01' },
      { name: 'setor', label: 'Setor responsável', type: 'select', options: Object.entries(SETORES).map(([value, label]) => ({ value, label })) },
      { name: 'ativa', label: 'Campanha ativa', type: 'checkbox', value: true },
    ], c || { unidade: 'R$', ativa: true });
    if (!v) return;
    try { if (c) await q(sb.from('campanhas').update(v).eq('id', c.id)); else await q(sb.from('campanhas').insert(v)); render(el); } catch (e) { erro(e); }
  };
  const doar = async c => {
    const dinheiro = c.unidade.trim().toUpperCase() === 'R$';
    const v = await formModal(`Registrar doação — ${c.nome}`, dinheiro ? [
      { name: 'valor', label: 'Valor (R$)', type: 'money', required: true, min: 0.01 },
      { name: 'doador', label: 'Doador (opcional)' }, { name: 'anonimo', label: 'Doação anônima', type: 'checkbox' },
    ] : [
      { name: 'item_desc', label: 'O que foi doado', required: true }, { name: 'quantidade', label: `Quantidade (${c.unidade})`, type: 'number', step: '0.01', required: true },
      { name: 'doador', label: 'Doador (opcional)' }, { name: 'anonimo', label: 'Doação anônima', type: 'checkbox' },
    ], {}, { okLabel: 'Registrar' });
    if (!v) return;
    try {
      await q(sb.from('doacoes').insert({ ...v, campanha_id: c.id, tipo: dinheiro ? 'dinheiro' : 'item', doador: v.anonimo ? null : v.doador }));
      toast(dinheiro ? 'Registrada. A Tesouraria confirma quando o dinheiro chegar.' : 'Doação registrada', 'ok'); render(el);
    } catch (e) { erro(e); }
  };
  const confirmarDoacao = async d => {
    try { await rpc('confirmar_doacao', { p_id: d.id }); toast(d.tipo === 'dinheiro' ? 'Confirmada e lançada no caixa' : 'Confirmada', 'ok'); render(el); } catch (e) { erro(e); }
  };
  const total = c => doacoes.filter(d => d.campanha_id === c.id && d.confirmado)
    .reduce((s, d) => s + Number(d.tipo === 'dinheiro' ? d.valor : d.quantidade || 0), 0);
  const pendentes = doacoes.filter(d => !d.confirmado);
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Campanhas e doações'), gerir ? btn('Nova campanha', () => editar(null), 'primary', 'plus') : null),
    pendentes.length && pode('caixa') ? h('div', { class: 'card' }, h('h2', {}, `Doações aguardando confirmação (${pendentes.length})`),
      h('ul', { class: 'list' }, pendentes.map(d => h('li', {},
        h('div', { class: 'grow' }, h('div', { class: 't' }, d.tipo === 'dinheiro' ? money(d.valor) : `${num(d.quantidade)} — ${d.item_desc}`),
          h('div', { class: 's' }, `${camps.find(c => c.id === d.campanha_id)?.nome || 'Sem campanha'} · ${d.anonimo ? 'anônimo' : d.doador || 'sem nome'} · ${dt(d.created_at)}`)),
        btn('Confirmar', () => confirmarDoacao(d), 'sm ok'))))) : null,
    camps.length ? h('div', { class: 'grid c2', style: { marginTop: '.85rem' } }, camps.map(c => {
      const t = total(c); const pct = c.meta ? Math.min(100, Math.round(t / c.meta * 100)) : null;
      const unid = c.unidade.trim().toUpperCase() === 'R$';
      return h('div', { class: 'card' },
        h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, c.nome), c.ativa ? badge('ativa', 'ok') : badge('encerrada')),
        c.descricao ? h('p', { class: 'small' }, c.descricao) : null,
        h('div', { class: 'total-big', style: { fontSize: '1.5rem' } }, unid ? money(t) : `${num(t)} ${c.unidade}`),
        c.meta ? [h('div', { class: 'progress', style: { margin: '.4rem 0' } }, h('div', { style: { width: pct + '%' } })),
          h('div', { class: 'small muted' }, `${pct}% da meta de ${unid ? money(c.meta) : num(c.meta) + ' ' + c.unidade}`)] : null,
        h('div', { class: 'small muted' }, `${SETORES[c.setor] || ''} · ${doacoes.filter(d => d.campanha_id === c.id).length} doações`),
        gerir ? h('div', { class: 'row', style: { marginTop: '.7rem' } },
          c.ativa ? btn('Registrar doação', () => doar(c), 'primary sm', 'plus') : null,
          h('button', { class: 'btn sm ghost', onclick: () => editar(c) }, icon('edit'))) : null);
    })) : empty('Nenhuma campanha criada.', 'heart'));
}
