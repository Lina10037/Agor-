import { h, clear, empty, badge } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';

// Agenda única: reuniões, eventos, jogos e prazos de tarefas
export default async function (el) {
  const ini = new Date(); ini.setHours(0, 0, 0, 0);
  const fim = new Date(ini.getTime() + 60 * 864e5);
  const [reu, eve, par, tar] = await Promise.all([
    q(sb.from('reunioes').select('id,titulo,data,local,tipo').gte('data', ini.toISOString()).lte('data', fim.toISOString())),
    q(sb.from('eventos').select('id,nome,data,local,status').gte('data', ini.toISOString()).lte('data', fim.toISOString())),
    q(sb.from('partidas').select('id,data,local,torneio_id,time_a,time_b,torneios(nome),a:times!partidas_time_a_fkey(nome),b:times!partidas_time_b_fkey(nome)')
      .gte('data', ini.toISOString()).lte('data', fim.toISOString())),
    q(sb.from('tarefas').select('id,titulo,prazo,sala_id,status').neq('status', 'feito').gte('prazo', ini.toISOString().slice(0, 10)).lte('prazo', fim.toISOString().slice(0, 10))),
  ]);
  const itens = [
    ...reu.map(r => ({ d: r.data, t: r.titulo, s: r.local, k: r.tipo === 'assembleia' ? 'Assembleia' : 'Reunião', c: 'brand', go: '#/reunioes' })),
    ...eve.map(e => ({ d: e.data, t: e.nome, s: e.local, k: 'Evento', c: 'ok', go: '#/eventos' })),
    ...par.map(p => ({ d: p.data, t: `${p.a?.nome || '?'} x ${p.b?.nome || '?'}`, s: `${p.torneios?.nome || ''}${p.local ? ' · ' + p.local : ''}`, k: 'Jogo', c: 'warn', go: '#/esportes/' + p.torneio_id })),
    ...tar.map(t => ({ d: t.prazo + 'T23:59:00', t: t.titulo, s: 'Prazo de tarefa', k: 'Tarefa', c: '', go: '#/salas/' + t.sala_id + '/tarefas', semHora: true })),
  ].filter(i => i.d).sort((a, b) => a.d.localeCompare(b.d));

  const porDia = new Map();
  for (const i of itens) {
    const dia = new Date(i.d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
    if (!porDia.has(dia)) porDia.set(dia, []);
    porDia.get(dia).push(i);
  }
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Agenda'), h('span', { class: 'muted small' }, 'Próximos 60 dias')),
    itens.length ? h('div', { class: 'card' }, [...porDia].map(([dia, lista]) => [
      h('div', { class: 'cal-day' }, dia),
      h('ul', { class: 'list' }, lista.map(i => h('li', { class: 'click', onclick: () => { location.hash = i.go; } },
        h('div', { style: { width: '52px', fontWeight: 700 } }, i.semHora ? '—' : new Date(i.d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })),
        h('div', { class: 'grow' }, h('div', { class: 't' }, i.t), i.s ? h('div', { class: 's' }, i.s) : null),
        badge(i.k, i.c))))])) : empty('Nada marcado para os próximos 60 dias.', 'cal'));
}
