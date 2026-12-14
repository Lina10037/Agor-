import { h, clear, dt, empty, erro, toast, formModal, confirmar, btn, badge, tabs, hoje } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S, membrosDaEscola, nomeMembro } from '../lib/state.js';

// Tarefas: as minhas (de todas as salas) e as que eu passei para outras pessoas
const ST = { a_fazer: ['A fazer', 'warn'], fazendo: ['Fazendo', 'brand'], feito: ['Feito', 'ok'] };

export default async function render(el, _a, aba = 'minhas') {
  const [lista, membros, salas] = await Promise.all([
    q(sb.from('tarefas').select('*').order('prazo', { nullsFirst: false }).limit(500)), membrosDaEscola(),
    q(sb.from('salas').select('id,nome,tipo').in('tipo', ['setor', 'geral', 'evento']))]);
  const nova = async () => {
    const v = await formModal('Nova tarefa', [
      { name: 'titulo', label: 'Tarefa', required: true }, { name: 'descricao', label: 'Detalhes', type: 'textarea' },
      { name: 'responsavel', label: 'Para quem', type: 'select', required: true, options: membros.map(m => ({ value: m.id, label: m.id === S.user.id ? 'Eu mesmo(a)' : m.nome })) },
      { name: 'prazo', label: 'Prazo', type: 'date' },
      { name: 'sala_id', label: 'Quadro da sala (opcional)', type: 'select', placeholder: 'Nenhum — só aparece aqui', options: salas.map(s => ({ value: s.id, label: s.nome })) },
    ], { responsavel: S.user.id });
    if (!v) return;
    try { await q(sb.from('tarefas').insert(v)); toast('Tarefa criada', 'ok'); render(el, [], aba); } catch (e) { erro(e); }
  };
  const mudar = async (t, status) => { try { await q(sb.from('tarefas').update({ status }).eq('id', t.id)); render(el, [], aba); } catch (e) { erro(e); } };
  const grupos = {
    minhas: lista.filter(t => t.responsavel === S.user.id && t.status !== 'feito'),
    passei: lista.filter(t => t.criado_por === S.user.id && t.responsavel !== S.user.id),
    feitas: lista.filter(t => t.responsavel === S.user.id && t.status === 'feito'),
  };
  const h0 = hoje();
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Tarefas'), btn('Nova tarefa', nova, 'primary', 'plus')),
    tabs([['minhas', `Comigo (${grupos.minhas.length})`], ['passei', 'Que passei para outros'], ['feitas', 'Feitas']], aba, k => render(el, [], k)),
    grupos[aba].length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, grupos[aba].map(t => h('li', {},
      h('div', { class: 'grow' }, h('div', { class: 't', style: { textDecoration: t.status === 'feito' ? 'line-through' : '' } }, t.titulo),
        h('div', { class: 's' }, [aba === 'passei' ? 'Com ' + nomeMembro(membros, t.responsavel) : t.criado_por !== S.user.id ? 'De ' + nomeMembro(membros, t.criado_por) : null,
          salas.find(s => s.id === t.sala_id)?.nome, t.prazo ? 'até ' + dt(t.prazo) : null].filter(Boolean).join(' · ')),
        t.descricao ? h('div', { class: 's' }, t.descricao) : null),
      t.prazo && t.prazo < h0 && t.status !== 'feito' ? badge('atrasada', 'bad') : badge(...ST[t.status]),
      t.responsavel === S.user.id && t.status !== 'feito' ? btn(t.status === 'a_fazer' ? 'Começar' : 'Concluir', () => mudar(t, t.status === 'a_fazer' ? 'fazendo' : 'feito'), 'sm') : null,
      t.criado_por === S.user.id ? h('button', { class: 'btn sm ghost', onclick: async () => { if (await confirmar('Apagar a tarefa?', 'Apagar', 'bad')) { await q(sb.from('tarefas').delete().eq('id', t.id)); render(el, [], aba); } } }, '×') : null)))) : empty('Nenhuma tarefa aqui.', 'task'));
}
