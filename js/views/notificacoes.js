import { h, clear, dt, empty, erro, btn, icon } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S } from '../lib/state.js';
import { atualizarSino } from '../app.js';

// Central de notificações do usuário
export default async function render(el) {
  const lista = await q(sb.from('notificacoes').select('*').eq('para', S.user.id).order('created_at', { ascending: false }).limit(100));
  const marcar = async ids => { if (!ids.length) return; try { await q(sb.from('notificacoes').update({ lida: true }).in('id', ids)); atualizarSino(); } catch (e) { erro(e); } };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Notificações'), h('div', { class: 'row' },
      btn('Marcar todas como lidas', async () => { await marcar(lista.filter(n => !n.lida).map(n => n.id)); render(el); }, '', 'check'),
      btn('Limpar lidas', async () => { try { await q(sb.from('notificacoes').delete().eq('para', S.user.id).eq('lida', true)); atualizarSino(); render(el); } catch (e) { erro(e); } }, 'ghost', 'trash'))),
    lista.length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, lista.map(n => h('li', { class: 'click', style: { opacity: n.lida ? 0.6 : 1 }, onclick: async () => {
      await marcar([n.id]); if (n.link) location.hash = n.link; else render(el);
    } }, icon(n.tipo === 'tecnico' ? 'shield' : n.tipo === 'suporte' ? 'help' : 'bell'),
      h('div', { class: 'grow' }, h('div', { class: 't' }, (n.lida ? '' : '● ') + n.titulo), n.texto ? h('div', { class: 's' }, n.texto) : null, h('div', { class: 's' }, dt(n.created_at, true))))))) : empty('Nenhuma notificação.', 'bell'));
  // abrir a central já marca como lidas as que foram vistas
  setTimeout(() => marcar(lista.filter(n => !n.lida).map(n => n.id)), 1500);
}
