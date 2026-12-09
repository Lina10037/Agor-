import { h, clear, icon } from '../lib/ui.js';
import { itensVisiveis, sair } from '../app.js';

// Menu completo em blocos grandes (pensado para o celular)
export default async function (el) {
  clear(el,
    itensVisiveis().map(g => [
      h('div', { class: 'small muted', style: { textTransform: 'uppercase', letterSpacing: '.06em', margin: '1rem 0 .5rem', fontWeight: 600 } }, g.grp),
      h('div', { class: 'grid tiles' }, g.items.map(([r, l, ic]) => h('a', { class: 'tile', href: '#/' + r }, icon(ic), l)))]),
    h('div', { style: { marginTop: '1.5rem' } }, h('button', { class: 'btn block', onclick: sair }, icon('out'), 'Sair')));
}
