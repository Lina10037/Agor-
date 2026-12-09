import { h, clear, dt, money, empty, erro, formModal, confirmar, btn, icon, badge } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { pode, ehAdm, SETORES } from '../lib/state.js';

const ST = { planejando: ['Planejando', 'warn'], confirmado: ['Confirmado', 'brand'], realizado: ['Realizado', 'ok'], cancelado: ['Cancelado', 'bad'] };

export default async function render(el) {
  const lista = await q(sb.from('eventos').select('*').order('data', { ascending: true, nullsFirst: false }));
  const g = pode('eventos') || pode('reunioes') || ehAdm();
  const editar = async ev => {
    const v = await formModal(ev ? 'Editar evento' : 'Novo evento', [
      { name: 'nome', label: 'Nome', required: true, placeholder: 'ex.: Festa Junina' },
      { name: 'data', label: 'Data e hora', type: 'datetime-local' },
      { name: 'local', label: 'Local' },
      { name: 'setor', label: 'Setor responsável', type: 'select', options: Object.entries(SETORES).map(([value, label]) => ({ value, label })) },
      { name: 'orcamento', label: 'Orçamento previsto (R$)', type: 'money' },
      { name: 'status', label: 'Situação', type: 'select', required: true, options: Object.entries(ST).map(([value, [label]]) => ({ value, label })) },
      { name: 'descricao', label: 'Descrição / equipe', type: 'textarea' },
    ], ev || { status: 'planejando' });
    if (!v) return;
    try { if (ev) await q(sb.from('eventos').update(v).eq('id', ev.id)); else await q(sb.from('eventos').insert(v)); render(el); } catch (e) { erro(e); }
  };
  const salvarChecklist = async (ev, lst) => {
    try { await q(sb.from('eventos').update({ checklist: lst }).eq('id', ev.id)); ev.checklist = lst; render(el); } catch (e) { erro(e); }
  };
  const addItem = async ev => {
    const v = await formModal('Novo item do checklist', [{ name: 'txt', label: 'O que precisa ser feito', required: true }]);
    if (v) salvarChecklist(ev, [...ev.checklist, { txt: v.txt, ok: false }]);
  };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Eventos'), g ? btn('Novo evento', () => editar(null), 'primary', 'plus') : null),
    lista.length ? h('div', { class: 'grid c2' }, lista.map(ev => {
      const feitos = ev.checklist.filter(c => c.ok).length;
      return h('div', { class: 'card' },
        h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, ev.nome), badge(...ST[ev.status])),
        h('div', { class: 'small muted', style: { margin: '.3rem 0 .6rem' } },
          `${ev.data ? dt(ev.data, true) : 'Sem data'}${ev.local ? ' · ' + ev.local : ''}${ev.setor ? ' · ' + SETORES[ev.setor] : ''}${ev.orcamento ? ' · orçamento ' + money(ev.orcamento) : ''}`),
        ev.descricao ? h('p', { class: 'small', style: { whiteSpace: 'pre-wrap' } }, ev.descricao) : null,
        h('div', { class: 'small', style: { fontWeight: 600 } }, `Checklist ${feitos}/${ev.checklist.length}`),
        ev.checklist.length ? h('div', { class: 'progress', style: { margin: '.35rem 0 .5rem' } }, h('div', { style: { width: (feitos / ev.checklist.length * 100) + '%' } })) : null,
        ev.checklist.map((c, i) => h('label', { class: 'chk' },
          h('input', { type: 'checkbox', checked: c.ok, disabled: !g, onchange: e => salvarChecklist(ev, ev.checklist.map((x, j) => j === i ? { ...x, ok: e.target.checked } : x)) }),
          h('span', { style: { textDecoration: c.ok ? 'line-through' : '' } }, c.txt))),
        g ? h('div', { class: 'row', style: { marginTop: '.5rem' } },
          btn('Item', () => addItem(ev), 'sm', 'plus'),
          h('button', { class: 'btn sm ghost', onclick: () => editar(ev) }, icon('edit')),
          h('button', { class: 'btn sm ghost', onclick: async () => {
            if (await confirmar(`Apagar o evento "${ev.nome}"?`, 'Apagar', 'bad')) { try { await q(sb.from('eventos').delete().eq('id', ev.id)); render(el); } catch (e) { erro(e); } }
          } }, icon('trash'))) : null);
    })) : empty('Nenhum evento planejado.', 'party'));
}
