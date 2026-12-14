import { h, clear, empty, badge, btn, erro, toast, formModal, confirmar } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S, membrosDaEscola } from '../lib/state.js';

// Agenda única: compromissos, reuniões, eventos, reservas de espaço, jogos e prazos de tarefas
export default async function render(el) {
  const ini = new Date(); ini.setHours(0, 0, 0, 0);
  const fim = new Date(ini.getTime() + 60 * 864e5);
  const I = ini.toISOString(), F = fim.toISOString();
  const [reu, eve, par, tar, comp, res] = await Promise.all([
    q(sb.from('reunioes').select('id,titulo,data,local,tipo').gte('data', I).lte('data', F)),
    q(sb.from('eventos').select('id,nome,data,local,status').gte('data', I).lte('data', F)),
    q(sb.from('partidas').select('id,data,local,torneio_id,torneios(nome),a:times!partidas_time_a_fkey(nome),b:times!partidas_time_b_fkey(nome)').gte('data', I).lte('data', F)),
    q(sb.from('tarefas').select('id,titulo,prazo,sala_id,status,responsavel').eq('responsavel', S.user.id).neq('status', 'feito').gte('prazo', I.slice(0, 10)).lte('prazo', F.slice(0, 10))),
    q(sb.from('compromissos').select('*').gte('inicio', I).lte('inicio', F)),
    q(sb.from('solicitacoes').select('id,titulo,inicio,fim,espacos(nome)').eq('tipo', 'reserva').eq('status', 'aprovada').gte('inicio', I).lte('inicio', F)),
  ]);
  const novo = async (c = null) => {
    const membros = await membrosDaEscola();
    const v = await formModal(c ? 'Editar compromisso' : 'Novo compromisso', [
      { name: 'titulo', label: 'O quê', required: true }, { name: 'inicio', label: 'Início', type: 'datetime-local', required: true },
      { name: 'fim', label: 'Fim', type: 'datetime-local' }, { name: 'local', label: 'Onde' }, { name: 'descricao', label: 'Detalhes', type: 'textarea' },
      { name: 'visibilidade', label: 'Quem vê', type: 'select', required: true, options: [{ value: 'pessoal', label: 'Só eu (e os participantes)' }, { value: 'setor', label: 'Meu setor' }, { value: 'todos', label: 'Todo o grêmio' }] },
      { name: 'participante', label: 'Convidar alguém (opcional)', type: 'select', options: membros.filter(m => m.id !== S.user.id).map(m => ({ value: m.id, label: m.nome })) },
    ], c || { visibilidade: 'pessoal' });
    if (!v) return;
    const { participante, ...dados } = v;
    dados.setor = S.cargo?.setor || null;
    if (participante) dados.participantes = [...new Set([...(c?.participantes || []), participante])];
    try { if (c) await q(sb.from('compromissos').update(dados).eq('id', c.id)); else await q(sb.from('compromissos').insert(dados)); toast('Salvo na agenda', 'ok'); render(el); } catch (e) { erro(e); }
  };
  async function editarOuApagar(c) {
    const r = await formModal(c.titulo, [{ name: 'acao', label: 'O que deseja fazer?', type: 'select', required: true, options: [{ value: 'editar', label: 'Editar' }, { value: 'apagar', label: 'Apagar' }] }], { acao: 'editar' }, { okLabel: 'Continuar' });
    if (!r) return;
    if (r.acao === 'editar') return novo(c);
    if (await confirmar('Apagar este compromisso?', 'Apagar', 'bad')) { await q(sb.from('compromissos').delete().eq('id', c.id)); render(el); }
  }
  const itens = [
    ...comp.map(c => ({ d: c.inicio, t: c.titulo, s: [c.local, c.visibilidade === 'pessoal' ? 'pessoal' : c.visibilidade === 'setor' ? 'do setor' : 'do grêmio'].filter(Boolean).join(' · '), k: 'Compromisso', c: 'brand',
      acao: c.criado_por === S.user.id ? () => editarOuApagar(c) : null })),
    ...reu.map(r => ({ d: r.data, t: r.titulo, s: r.local, k: r.tipo === 'assembleia' ? 'Assembleia' : 'Reunião', c: 'brand', go: '#/reunioes' })),
    ...eve.map(e => ({ d: e.data, t: e.nome, s: e.local, k: 'Evento', c: 'ok', go: '#/eventos' })),
    ...res.map(r => ({ d: r.inicio, t: r.titulo, s: `${r.espacos?.nome || ''} até ${new Date(r.fim).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, k: 'Reserva', c: '', go: '#/solicitacoes/' + r.id })),
    ...par.map(p => ({ d: p.data, t: `${p.a?.nome || '?'} x ${p.b?.nome || '?'}`, s: `${p.torneios?.nome || ''}${p.local ? ' · ' + p.local : ''}`, k: 'Jogo', c: 'warn', go: '#/esportes/' + p.torneio_id })),
    ...tar.map(t => ({ d: t.prazo + 'T23:59:00', t: t.titulo, s: 'Prazo da sua tarefa', k: 'Tarefa', c: '', go: '#/tarefas', semHora: true })),
  ].filter(i => i.d).sort((a, b) => a.d.localeCompare(b.d));
  const porDia = new Map();
  for (const i of itens) {
    const dia = new Date(i.d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
    if (!porDia.has(dia)) porDia.set(dia, []);
    porDia.get(dia).push(i);
  }
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Agenda'), h('div', { class: 'row' }, btn('Compromisso', () => novo(), 'primary', 'plus'), btn('Tarefas', () => { location.hash = '#/tarefas'; }, '', 'task'))),
    h('p', { class: 'muted small' }, 'Próximos 60 dias: seus compromissos, reuniões, eventos, reservas de espaço, jogos e prazos das suas tarefas.'),
    itens.length ? h('div', { class: 'card' }, [...porDia].map(([dia, lista]) => [
      h('div', { class: 'cal-day' }, dia),
      h('ul', { class: 'list' }, lista.map(i => h('li', { class: 'click', onclick: () => { if (i.acao) i.acao(); else if (i.go) location.hash = i.go; } },
        h('div', { style: { width: '52px', fontWeight: 700 } }, i.semHora ? '—' : new Date(i.d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })),
        h('div', { class: 'grow' }, h('div', { class: 't' }, i.t), i.s ? h('div', { class: 's' }, i.s) : null),
        badge(i.k, i.c))))])) : empty('Nada marcado para os próximos 60 dias.', 'cal'));
}
