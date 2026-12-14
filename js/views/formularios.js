import { h, clear, dt, empty, erro, toast, confirmar, btn, icon, badge, tabs, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';

// Formulários internos: quem cria escolhe os setores ou pessoas que devem responder
const TIPOS_CAMPO = { texto: 'Texto curto', paragrafo: 'Texto longo', numero: 'Número', data: 'Data', escolha: 'Escolha uma opção', varias: 'Várias opções', simnao: 'Sim / Não' };

export default async function render(el, args, filtro = 'para_mim') {
  if (args?.[0] === 'novo') return construtor(el, null);
  if (args?.[0] && args[1] === 'respostas') return respostas(el, args[0]);
  if (args?.[0]) return responder(el, args[0]);
  const [forms, minhas] = await Promise.all([
    q(sb.from('formularios').select('*').order('created_at', { ascending: false }).limit(200)),
    q(sb.from('respostas_formulario').select('formulario_id').eq('membro_id', S.user.id)),
  ]);
  const respondi = new Set(minhas.map(r => r.formulario_id));
  const paraMim = forms.filter(f => f.criado_por !== S.user.id && f.ativo && (f.para_todos || f.destino_setores.includes(S.cargo?.setor) || f.destino_membros.includes(S.user.id)));
  const criados = forms.filter(f => f.criado_por === S.user.id);
  const mostrar = filtro === 'criados' ? criados : paraMim;
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Formulários'), btn('Criar formulário', () => { location.hash = '#/formularios/novo'; }, 'primary', 'plus')),
    tabs([['para_mim', `Para eu responder (${paraMim.filter(f => !respondi.has(f.id)).length})`], ['criados', 'Criados por mim']], filtro, k => render(el, [], k)),
    mostrar.length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, mostrar.map(f => h('li', { class: 'click', onclick: () => { location.hash = '#/formularios/' + f.id + (filtro === 'criados' ? '/respostas' : ''); } },
      icon('task'),
      h('div', { class: 'grow' }, h('div', { class: 't' }, f.titulo), h('div', { class: 's' }, `${f.campos.length} pergunta(s)${f.prazo ? ' · até ' + dt(f.prazo) : ''}`)),
      filtro === 'criados' ? badge(f.ativo ? 'recebendo' : 'encerrado', f.ativo ? 'ok' : '') : respondi.has(f.id) ? badge('respondido', 'ok') : badge('responder', 'warn'))))) : empty(filtro === 'criados' ? 'Você ainda não criou formulários.' : 'Nenhum formulário para você agora.', 'task'));
}

async function construtor(el) {
  const membros = await membrosDaEscola();
  const setores = await rpc('setores_da_escola');
  const campos = [];
  const lista = h('div', { class: 'stack' });
  const desenhar = () => clear(lista, campos.map((c, i) => h('div', { class: 'kcard' },
    h('div', { class: 'row' },
      h('input', { class: 'grow', value: c.label, placeholder: `Pergunta ${i + 1}`, oninput: e => { c.label = e.target.value; } }),
      h('select', { style: { width: 'auto' }, onchange: e => { c.tipo = e.target.value; desenhar(); } }, Object.entries(TIPOS_CAMPO).map(([k, l]) => h('option', { value: k, selected: k === c.tipo }, l))),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { campos.splice(i, 1); desenhar(); } }, '×')),
    ['escolha', 'varias'].includes(c.tipo) ? h('input', { style: { marginTop: '.4rem' }, value: c.opcoes.join('; '), placeholder: 'Opções separadas por ponto e vírgula', oninput: e => { c.opcoes = e.target.value.split(';').map(x => x.trim()).filter(Boolean); } }) : null,
    h('label', { class: 'chk', style: { marginTop: '.4rem' } }, h('input', { type: 'checkbox', checked: c.obrigatorio, onchange: e => { c.obrigatorio = e.target.checked; } }), 'Obrigatória'))));
  const add = () => { campos.push({ id: 'c' + Date.now().toString(36) + campos.length, label: '', tipo: 'texto', opcoes: [], obrigatorio: false }); desenhar(); };
  add();
  const titulo = h('input', { placeholder: 'ex.: Pesquisa sobre a festa junina' });
  const desc = h('textarea', { placeholder: 'Explique para que serve (opcional)', style: { minHeight: '70px' } });
  const prazo = h('input', { type: 'date' });
  const todos = h('input', { type: 'checkbox' });
  const boxSet = h('div', { class: 'grid c3' }, setores.map(s => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: s.setor }), s.nome)));
  const boxMem = h('div', { class: 'grid c3' }, membros.filter(m => m.id !== S.user.id).map(m => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: m.id }), m.nome)));
  const salvar = async () => {
    const cs = campos.filter(c => c.label.trim());
    if (!titulo.value.trim() || !cs.length) return toast('Dê um título e pelo menos uma pergunta.', 'bad');
    const destino_setores = [...boxSet.querySelectorAll('input:checked')].map(i => i.value);
    const destino_membros = [...boxMem.querySelectorAll('input:checked')].map(i => i.value);
    if (!todos.checked && !destino_setores.length && !destino_membros.length) return toast('Escolha quem vai responder.', 'bad');
    try {
      await q(sb.from('formularios').insert({ titulo: titulo.value.trim(), descricao: desc.value || null, campos: cs, prazo: prazo.value || null,
        para_todos: todos.checked, destino_setores, destino_membros }));
      toast('Formulário enviado', 'ok'); location.hash = '#/formularios';
    } catch (e) { erro(e); }
  };
  clear(el,
    h('a', { href: '#/formularios', class: 'small' }, '‹ Formulários'),
    h('div', { class: 'head' }, h('h1', {}, 'Novo formulário'), btn('Enviar formulário', salvar, 'primary', 'send')),
    h('div', { class: 'card' }, h('label', { class: 'f' }, h('span', {}, 'Título *'), titulo), h('label', { class: 'f' }, h('span', {}, 'Descrição'), desc),
      h('label', { class: 'f' }, h('span', {}, 'Responder até'), prazo)),
    h('div', { class: 'card' }, h('h2', {}, 'Perguntas'), lista, h('div', { style: { marginTop: '.6rem' } }, btn('Adicionar pergunta', add, 'sm', 'plus'))),
    h('div', { class: 'card' }, h('h2', {}, 'Quem responde'),
      h('label', { class: 'chk' }, todos, 'Todos os membros do grêmio'),
      h('div', { class: 'small muted', style: { margin: '.6rem 0 .3rem' } }, 'Setores'), boxSet,
      h('div', { class: 'small muted', style: { margin: '.6rem 0 .3rem' } }, 'Pessoas específicas'), boxMem));
}

function campoInput(c, valor) {
  if (c.tipo === 'paragrafo') return h('textarea', { 'data-c': c.id }, valor || '');
  if (c.tipo === 'numero') return h('input', { type: 'number', 'data-c': c.id, value: valor ?? '' });
  if (c.tipo === 'data') return h('input', { type: 'date', 'data-c': c.id, value: valor || '' });
  if (c.tipo === 'simnao') c = { ...c, tipo: 'escolha', opcoes: ['Sim', 'Não'] };
  if (c.tipo === 'escolha') return h('div', { 'data-c': c.id, 'data-t': 'radio' }, c.opcoes.map(o => h('label', { class: 'chk' }, h('input', { type: 'radio', name: c.id, value: o, checked: valor === o }), o)));
  if (c.tipo === 'varias') return h('div', { 'data-c': c.id, 'data-t': 'check' }, c.opcoes.map(o => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: o, checked: (valor || []).includes(o) }), o)));
  return h('input', { 'data-c': c.id, value: valor || '' });
}

async function responder(el, id) {
  const [f, minha] = await Promise.all([
    q(sb.from('formularios').select('*').eq('id', id).maybeSingle()),
    q(sb.from('respostas_formulario').select('*').eq('formulario_id', id).eq('membro_id', S.user.id).maybeSingle()),
  ]);
  if (!f) return clear(el, empty('Formulário não encontrado.'));
  if (f.criado_por === S.user.id) return respostas(el, id);
  const form = h('div', {}, f.campos.map(c => h('label', { class: 'f' }, h('span', {}, c.label + (c.obrigatorio ? ' *' : '')), campoInput(c, minha?.respostas?.[c.id]))));
  const enviar = async () => {
    const r = {};
    for (const c of f.campos) {
      const box = form.querySelector(`[data-c="${c.id}"]`);
      let v;
      if (box.dataset.t === 'radio') v = box.querySelector('input:checked')?.value || null;
      else if (box.dataset.t === 'check') v = [...box.querySelectorAll('input:checked')].map(i => i.value);
      else v = box.value.trim() || null;
      if (c.obrigatorio && (v === null || (Array.isArray(v) && !v.length))) return toast(`Responda: ${c.label}`, 'bad');
      r[c.id] = v;
    }
    try {
      if (minha) await q(sb.from('respostas_formulario').update({ respostas: r }).eq('id', minha.id));
      else await q(sb.from('respostas_formulario').insert({ formulario_id: id, respostas: r }));
      toast('Resposta enviada. Obrigado!', 'ok'); location.hash = '#/formularios';
    } catch (e) { erro(e); }
  };
  clear(el, h('a', { href: '#/formularios', class: 'small' }, '‹ Formulários'),
    h('div', { class: 'head' }, h('h1', {}, f.titulo), minha ? badge('você já respondeu — pode corrigir', 'ok') : null),
    f.descricao ? h('p', { class: 'muted' }, f.descricao) : null,
    h('div', { class: 'card' }, form, f.ativo ? btn(minha ? 'Atualizar resposta' : 'Enviar resposta', enviar, 'primary block', 'send') : h('p', { class: 'muted' }, 'Este formulário foi encerrado.')));
}

async function respostas(el, id) {
  const [f, rs, membros] = await Promise.all([
    q(sb.from('formularios').select('*').eq('id', id).single()),
    q(sb.from('respostas_formulario').select('*').eq('formulario_id', id).order('created_at')),
    membrosDaEscola(),
  ]);
  const fmt = v => Array.isArray(v) ? v.join(', ') : (v ?? '—');
  const csv = () => {
    const linhas = [['Pessoa', 'Quando', ...f.campos.map(c => c.label)], ...rs.map(r => [nomeMembro(membros, r.membro_id), dt(r.created_at, true), ...f.campos.map(c => fmt(r.respostas[c.id]))])];
    const txt = linhas.map(l => l.map(x => `"${String(x).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + txt], { type: 'text/csv' })), download: f.titulo + '.csv' }); a.click();
  };
  clear(el, h('a', { href: '#/formularios', class: 'small' }, '‹ Formulários'),
    h('div', { class: 'head' }, h('h1', {}, f.titulo), h('div', { class: 'row' },
      btn('Planilha (CSV)', csv, '', 'down'),
      btn(f.ativo ? 'Encerrar' : 'Reabrir', async () => { await q(sb.from('formularios').update({ ativo: !f.ativo }).eq('id', id)); respostas(el, id); }),
      btn('Apagar', async () => { if (await confirmar('Apagar o formulário e todas as respostas?', 'Apagar', 'bad')) { await q(sb.from('formularios').delete().eq('id', id)); location.hash = '#/formularios'; } }, 'ghost', 'trash'))),
    h('p', { class: 'small muted' }, `${rs.length} resposta(s). Destino: ${f.para_todos ? 'todos' : [...f.destino_setores.map(s => SETORES[s] || s), ...f.destino_membros.map(m => nomeMembro(membros, m))].join(', ')}`),
    h('div', { class: 'card' }, table([{ label: 'Pessoa', render: r => nomeMembro(membros, r.membro_id) },
      ...f.campos.map(c => ({ label: c.label, render: r => String(fmt(r.respostas[c.id])).slice(0, 120) }))], rs)));
}
