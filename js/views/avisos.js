import { h, clear, dt, empty, erro, formModal, confirmar, btn, icon, badge } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { pode, membrosDaEscola, nomeMembro } from '../lib/state.js';

export default async function render(el) {
  const [avisos, membros] = await Promise.all([
    q(sb.from('avisos').select('*').order('fixado', { ascending: false }).order('created_at', { ascending: false }).limit(100)),
    membrosDaEscola(),
  ]);
  const podeEditar = pode('avisos');
  const editar = async a => {
    const v = await formModal(a ? 'Editar aviso' : 'Novo aviso', [
      { name: 'titulo', label: 'Título', required: true },
      { name: 'texto', label: 'Mensagem', type: 'textarea', required: true },
      { name: 'fixado', label: 'Fixar no topo', type: 'checkbox' },
    ], a || {});
    if (!v) return;
    try {
      if (a) await q(sb.from('avisos').update(v).eq('id', a.id));
      else await q(sb.from('avisos').insert(v));
      render(el);
    } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Avisos internos'), podeEditar ? btn('Novo aviso', () => editar(null), 'primary', 'plus') : null),
    avisos.length ? h('div', { class: 'stack' }, avisos.map(a => h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, a.titulo), a.fixado ? badge('fixado', 'brand') : null),
      h('p', { style: { whiteSpace: 'pre-wrap' } }, a.texto),
      h('div', { class: 'row between' }, h('div', { class: 'small muted' }, `${nomeMembro(membros, a.autor)} · ${dt(a.created_at, true)}`),
        podeEditar ? h('div', { class: 'row' },
          h('button', { class: 'btn sm ghost', onclick: () => editar(a) }, icon('edit')),
          h('button', { class: 'btn sm ghost', onclick: async () => {
            if (await confirmar('Apagar este aviso?', 'Apagar', 'bad')) { await q(sb.from('avisos').delete().eq('id', a.id)); render(el); }
          } }, icon('trash'))) : null)))) : empty('Nenhum aviso publicado.', 'bell'));
}
