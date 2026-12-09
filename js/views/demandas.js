import { h, clear, dt, empty, erro, toast, formModal, btn, badge, tabs } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { pode, membrosDaEscola, nomeMembro } from '../lib/state.js';

const ST = { recebida: ['Recebida', ''], em_analise: ['Em análise', 'warn'], levada_direcao: ['Levada à direção', 'brand'], resolvida: ['Resolvida', 'ok'], recusada: ['Recusada', 'bad'] };

// Demandas que as turmas trazem para o grêmio (registradas pelos membros)
export default async function render(el, _a, filtro = 'abertas') {
  const [lista, membros] = await Promise.all([
    q(sb.from('demandas').select('*').order('created_at', { ascending: false }).limit(200)),
    membrosDaEscola(),
  ]);
  const nova = async () => {
    const v = await formModal('Registrar demanda', [
      { name: 'turma', label: 'Turma que pediu', placeholder: 'ex.: 2º B' },
      { name: 'titulo', label: 'O que pediram', required: true },
      { name: 'descricao', label: 'Detalhes', type: 'textarea' },
    ]);
    if (!v) return;
    try { await q(sb.from('demandas').insert(v)); toast('Demanda registrada', 'ok'); render(el, _a, filtro); } catch (e) { erro(e); }
  };
  const tratar = async d => {
    const v = await formModal('Atualizar demanda', [
      { name: 'status', label: 'Situação', type: 'select', required: true, options: Object.entries(ST).map(([value, [label]]) => ({ value, label })) },
      { name: 'responsavel', label: 'Responsável', type: 'select', options: membros.map(m => ({ value: m.id, label: m.nome })) },
      { name: 'resposta', label: 'Resposta / encaminhamento', type: 'textarea' },
    ], d);
    if (!v) return;
    try { await q(sb.from('demandas').update(v).eq('id', d.id)); render(el, _a, filtro); } catch (e) { erro(e); }
  };
  const abertas = lista.filter(d => !['resolvida', 'recusada'].includes(d.status));
  const mostrar = filtro === 'abertas' ? abertas : lista;
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Demandas das turmas'), btn('Registrar', nova, 'primary', 'plus')),
    tabs([['abertas', `Abertas (${abertas.length})`], ['todas', 'Todas']], filtro, k => render(el, _a, k)),
    mostrar.length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, mostrar.map(d => h('li', { class: pode('demandas') ? 'click' : '', onclick: pode('demandas') ? () => tratar(d) : null },
      h('div', { class: 'grow' }, h('div', { class: 't' }, d.titulo),
        h('div', { class: 's' }, `${d.turma || 'Turma não informada'} · ${dt(d.created_at)}${d.responsavel ? ' · com ' + nomeMembro(membros, d.responsavel) : ''}`),
        d.resposta ? h('div', { class: 's', style: { marginTop: '.25rem' } }, '↳ ' + d.resposta) : null),
      badge(...ST[d.status]))))) : empty('Nenhuma demanda aqui.', 'inbox'));
}
