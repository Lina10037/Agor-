import { h, clear, dt, empty, erro, toast, badge, tabs } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S, eqPode } from '../lib/state.js';
import { conversa, TIPOS, STATUS } from './suporte.js';

const PRIORIDADE = { baixa: ['Baixa', ''], normal: ['Normal', 'brand'], alta: ['Alta', 'warn'], urgente: ['Urgente', 'bad'] };

// Central de atendimento da Avaplix: tickets de todas as escolas
export default async function render(el, args, filtro = 'abertos') {
  if (!eqPode('suporte')) return clear(el, empty('Você não tem acesso ao atendimento.', 'shield'));
  if (args?.[0]) return detalhe(el, args[0]);
  const [lista, escs, equipe] = await Promise.all([
    q(sb.from('chamados').select('*').order('updated_at', { ascending: false }).limit(300)),
    q(sb.from('escolas').select('id,nome,codigo')),
    q(sb.from('platform_admins').select('user_id,nome')),
  ]);
  const grupos = {
    abertos: lista.filter(c => c.status === 'aberto' || c.status === 'em_atendimento'),
    meus: lista.filter(c => c.atribuido_a === S.user.id && c.status !== 'fechado'),
    respondidos: lista.filter(c => c.status === 'respondido'),
    fechados: lista.filter(c => c.status === 'fechado'),
  };
  const mostrar = grupos[filtro];
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Atendimento Avaplix')),
    tabs([['abertos', `Aguardando (${grupos.abertos.length})`], ['meus', `Comigo (${grupos.meus.length})`], ['respondidos', 'Respondidos'], ['fechados', 'Fechados']],
      filtro, k => render(el, [], k)),
    mostrar.length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, mostrar.map(c => h('li', { class: 'click', onclick: () => { location.hash = '#/atendimento/' + c.id; } },
      h('div', { class: 'grow' }, h('div', { class: 't' }, c.assunto),
        h('div', { class: 's' }, `${escs.find(e => e.id === c.escola_id)?.nome || '—'} · ${TIPOS[c.tipo] || c.tipo} · ${dt(c.updated_at || c.created_at, true)}`),
        c.atribuido_a ? h('div', { class: 's' }, 'Com ' + (equipe.find(x => x.user_id === c.atribuido_a)?.nome || '—')) : null),
      h('div', { class: 'row' }, badge(...PRIORIDADE[c.prioridade] || ['—']), badge(...STATUS[c.status])))))) : empty('Nenhum ticket aqui.', 'help'));
}

async function detalhe(el, id) {
  const [ch, equipe] = await Promise.all([
    q(sb.from('chamados').select('*').eq('id', id).maybeSingle()),
    q(sb.from('platform_admins').select('user_id,nome,ativo').eq('ativo', true).order('nome')),
  ]);
  if (!ch) return clear(el, empty('Ticket não encontrado.'));
  const [esc, oss] = await Promise.all([q(sb.from('escolas').select('id,nome,codigo,responsavel,telefone').eq('id', ch.escola_id).single()),
    q(sb.from('os_suporte').select('numero,status,titulo').eq('chamado_id', id))]);
  const atualizar = async dados => {
    try { await q(sb.from('chamados').update({ ...dados, updated_at: new Date().toISOString() }).eq('id', id)); Object.assign(ch, dados); toast('Ticket atualizado', 'ok'); }
    catch (e) { erro(e); }
  };
  const sel = (opts, atual, campo) => h('select', { style: { width: 'auto' }, onchange: e => atualizar({ [campo]: e.target.value || null }) },
    opts.map(([v, l]) => h('option', { value: v, selected: v === (atual || '') }, l)));
  const corpo = h('div');
  clear(el,
    h('a', { href: '#/atendimento', class: 'small' }, '‹ Atendimento'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, ch.assunto),
      h('div', { class: 'small muted' }, `${esc.nome} (${esc.codigo}) · responsável ${esc.responsavel || '—'}${esc.telefone ? ' · ' + esc.telefone : ''}`),
      h('a', { href: '#/empresa/' + esc.id, class: 'small' }, 'Abrir ficha da escola'))),
    h('div', { class: 'card row' },
      h('label', {}, h('span', { class: 'small muted' }, 'Situação '), sel(Object.entries(STATUS).map(([k, [l]]) => [k, l]), ch.status, 'status')),
      h('label', {}, h('span', { class: 'small muted' }, 'Prioridade '), sel(Object.entries(PRIORIDADE).map(([k, [l]]) => [k, l]), ch.prioridade, 'prioridade')),
      h('label', {}, h('span', { class: 'small muted' }, 'Responsável '), sel([['', 'Ninguém'], ...equipe.map(x => [x.user_id, x.nome])], ch.atribuido_a, 'atribuido_a')),
      ch.atribuido_a !== S.user.id ? h('button', { class: 'btn sm', onclick: async () => { await atualizar({ atribuido_a: S.user.id, status: 'em_atendimento' }); detalhe(el, id); } }, 'Pegar para mim') : null),
    h('div', { class: 'card row' }, oss.length ? oss.map(o => badge(`O.S. nº ${o.numero} — ${o.status}`, o.status === 'concluida' ? 'ok' : 'warn')) : h('span', { class: 'small muted' }, 'Sem O.S. de suporte.'),
      h('button', { class: 'btn sm', onclick: async () => { const { novaOSSuporte } = await import('./ossuporte.js'); if (await novaOSSuporte(ch.escola_id, ch.id, { titulo: ch.assunto, descricao: ch.texto, tipo: ch.tipo === 'problema' ? 'defeito' : 'duvida' })) detalhe(el, id); } }, 'Abrir O.S. de suporte'),
      h('a', { class: 'btn sm', href: '#/ossuporte' }, 'Ver O.S.')),
    h('div', { class: 'card' }, corpo));
  await conversa(corpo, ch, { equipe: true });
}
