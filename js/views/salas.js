import { h, clear, icon, dt, bytes, empty, badge, toast, erro, formModal, confirmar, modal, tabs, btn, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, ehAdm, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarArquivo, abrirArquivo, apagarArquivo } from '../lib/files.js';

// Banco de dados próprio de cada setor: modelos de registro
export const MODELOS = {
  presidencia: { tipo: 'pauta_direcao', nome: 'Pautas com a direção', campos: [
    { name: 'assunto', label: 'Assunto', required: true },
    { name: 'status', label: 'Situação', type: 'select', options: ['Aberta', 'Em negociação', 'Conquistada', 'Negada'].map(v => ({ value: v, label: v })) },
    { name: 'obs', label: 'Observações', type: 'textarea' }] },
  secretaria: { tipo: 'oficio', nome: 'Ofícios enviados', campos: [
    { name: 'numero', label: 'Nº do ofício', required: true }, { name: 'destinatario', label: 'Destinatário', required: true },
    { name: 'assunto', label: 'Assunto', required: true }, { name: 'data', label: 'Data', type: 'date' }] },
  tesouraria: { tipo: 'prestacao', nome: 'Prestação de contas por evento', campos: [
    { name: 'evento', label: 'Evento/campanha', required: true }, { name: 'arrecadado', label: 'Arrecadado (R$)', type: 'money' },
    { name: 'gasto', label: 'Gasto (R$)', type: 'money' }, { name: 'obs', label: 'Observações', type: 'textarea' }] },
  imprensa: { tipo: 'post', nome: 'Agenda de publicações', campos: [
    { name: 'rede', label: 'Onde', type: 'select', options: ['Instagram', 'WhatsApp', 'Mural físico', 'TikTok', 'Outro'].map(v => ({ value: v, label: v })) },
    { name: 'data', label: 'Data', type: 'date' }, { name: 'texto', label: 'Texto', type: 'textarea', required: true },
    { name: 'status', label: 'Situação', type: 'select', options: ['Rascunho', 'Agendado', 'Publicado'].map(v => ({ value: v, label: v })) }] },
  cultura: { tipo: 'inscricao', nome: 'Inscrições em atividades', campos: [
    { name: 'atividade', label: 'Atividade', required: true }, { name: 'participante', label: 'Participante', required: true },
    { name: 'turma', label: 'Turma' }] },
  esportes: { tipo: 'treino', nome: 'Treinos e atividades', campos: [
    { name: 'modalidade', label: 'Modalidade', required: true }, { name: 'data', label: 'Data', type: 'date' },
    { name: 'local', label: 'Local' }, { name: 'responsavel', label: 'Responsável' }] },
  social: { tipo: 'acompanhamento', nome: 'Acompanhamento de casos', campos: [
    { name: 'caso', label: 'Caso (sem nomes completos)', required: true }, { name: 'turma', label: 'Turma' },
    { name: 'encaminhamento', label: 'Encaminhamento', type: 'textarea' },
    { name: 'status', label: 'Situação', type: 'select', options: ['Aberto', 'Em acompanhamento', 'Resolvido'].map(v => ({ value: v, label: v })) }] },
  ambiente: { tipo: 'coleta', nome: 'Coleta e reciclagem', campos: [
    { name: 'material', label: 'Material', type: 'select', options: ['Papel', 'Plástico', 'Metal', 'Vidro', 'Óleo', 'Eletrônico', 'Orgânico'].map(v => ({ value: v, label: v })), required: true },
    { name: 'kg', label: 'Quantidade (kg)', type: 'number', step: '0.1', required: true }, { name: 'data', label: 'Data', type: 'date' }] },
  eventos: { tipo: 'pauta_pedagogica', nome: 'Pautas pedagógicas e de infraestrutura', campos: [
    { name: 'tema', label: 'Tema', required: true }, { name: 'proposta', label: 'Proposta', type: 'textarea' },
    { name: 'status', label: 'Situação', type: 'select', options: ['Em estudo', 'Levada à direção', 'Aprovada', 'Recusada'].map(v => ({ value: v, label: v })) }] },
  _padrao: { tipo: 'nota', nome: 'Anotações', campos: [
    { name: 'titulo', label: 'Título', required: true }, { name: 'texto', label: 'Texto', type: 'textarea' }] },
};

export default async function (el, args) {
  if (args[0]) return sala(el, args[0], args[1] || 'chat');
  const [salas, membros, sm] = await Promise.all([
    q(sb.from('salas').select('*').eq('arquivada', false).order('nome')),
    membrosDaEscola(),
    q(sb.from('sala_membros').select('sala_id,membro_id')),
  ]);
  const podeCriar = ehAdm() || pode('reunioes') || pode('eventos');
  const outro = s => nomeMembro(membros, sm.find(x => x.sala_id === s.id && x.membro_id !== S.user.id)?.membro_id);
  const tile = (s, ic, sub) => h('a', { class: 'tile', href: '#/salas/' + s.id }, icon(ic),
    h('div', {}, s.tipo === 'privada' ? outro(s) : s.nome, h('div', { class: 'small muted', style: { fontWeight: 400 } }, sub)),
    s.tipo === 'setor' && s.setor !== S.cargo?.setor ? badge('acesso da presidência') : null);
  const grupo = (titulo, lista, ic, sub) => lista.length ? [h('h2', { style: { margin: '1.1rem 0 .6rem' } }, titulo),
    h('div', { class: 'grid c2' }, lista.map(s => tile(s, ic, sub(s))))] : null;
  const conversa = async () => {
    const v = await formModal('Nova conversa privada', [{ name: 'm', label: 'Conversar com', type: 'select', required: true,
      options: membros.filter(m => m.id !== S.user.id).map(m => ({ value: m.id, label: m.nome })) }], {}, { okLabel: 'Abrir conversa' });
    if (!v) return;
    try { location.hash = '#/salas/' + await rpc('abrir_conversa', { p_membro: v.m }); } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Chat e salas'), h('div', { class: 'row' },
      btn('Conversa privada', conversa, 'primary', 'send'),
      podeCriar ? btn('Novo grupo', () => novaSalaEvento(), '', 'plus') : null)),
    h('p', { class: 'muted small' }, 'Sala Geral é o chat público do grêmio. Cada setor tem sua sala privada (chat, arquivos, tarefas e banco de dados). Grupos juntam setores para um evento. Conversas privadas são só entre duas pessoas.'),
    grupo('Público', salas.filter(s => s.tipo === 'geral'), 'users', () => 'Todos os membros'),
    grupo('Setores', salas.filter(s => s.tipo === 'setor'), 'rooms', s => s.descricao || ''),
    grupo('Grupos', salas.filter(s => s.tipo === 'evento'), 'party', s => s.descricao || 'Grupo de trabalho'),
    grupo('Conversas privadas', salas.filter(s => s.tipo === 'privada'), 'send', () => 'Só vocês dois'),
    salas.length ? null : empty('Nenhuma sala disponível.'));
}

async function novaSalaEvento() {
  const membros = await membrosDaEscola();
  const lista = h('div', {}, membros.filter(m => m.id !== S.user.id).map(m =>
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: m.id }), m.nome)));
  const nome = h('input', { placeholder: 'ex.: Festa Junina 2027', required: true });
  const desc = h('input', { placeholder: 'Quais setores participam?' });
  const ok = await modal('Novo grupo', h('div', {},
    h('label', { class: 'f' }, h('span', {}, 'Nome *'), nome), h('label', { class: 'f' }, h('span', {}, 'Descrição'), desc),
    h('div', { class: 'small muted', style: { marginBottom: '.4rem' } }, 'Quem participa:'), lista),
    { actions: [{ label: 'Cancelar', value: false }, { label: 'Criar', cls: 'primary', value: true }] });
  if (!ok || !nome.value.trim()) return;
  try {
    const s = await q(sb.from('salas').insert({ nome: nome.value.trim(), descricao: desc.value || null, tipo: 'evento' }).select().single());
    const ids = [...lista.querySelectorAll('input:checked')].map(i => ({ sala_id: s.id, membro_id: i.value }));
    if (ids.length) await q(sb.from('sala_membros').insert(ids));
    location.hash = '#/salas/' + s.id;
  } catch (e) { erro(e); }
}

async function sala(el, id, aba) {
  const s = await q(sb.from('salas').select('*').eq('id', id).maybeSingle());
  if (!s) { clear(el, empty('Sala não encontrada ou sem acesso.')); return; }
  const corpo = h('div');
  let cleanup = null;
  const abrir = async k => {
    if (cleanup) { cleanup(); cleanup = null; }
    history.replaceState(null, '', `#/salas/${id}/${k}`);
    clear(corpo, h('div', { class: 'spinner' }));
    try {
      if (k === 'chat') cleanup = await chat(corpo, s);
      if (k === 'arquivos') await arquivos(corpo, s);
      if (k === 'tarefas') await tarefas(corpo, s);
      if (k === 'dados') await dados(corpo, s);
      if (k === 'membros') await membrosSala(corpo, s);
    } catch (e) { clear(corpo, h('p', { class: 'muted' }, e.message)); }
  };
  const abas = s.tipo === 'privada' ? [['chat', 'Chat'], ['arquivos', 'Arquivos']] : [['chat', 'Chat'], ['arquivos', 'Arquivos'], ['tarefas', 'Tarefas'], ['dados', 'Banco de dados']];
  if (s.tipo === 'evento') abas.push(['membros', 'Participantes']);
  clear(el,
    h('div', { class: 'head' }, h('div', {}, h('a', { href: '#/salas', class: 'small' }, '‹ Salas'), h('h1', {}, s.nome),
      h('div', { class: 'small muted' }, s.tipo === 'setor' ? 'Sala privada do setor' : s.tipo === 'geral' ? 'Chat público do grêmio' : s.tipo === 'privada' ? 'Conversa privada' : 'Grupo')),
      s.tipo === 'evento' && (ehAdm() || s.criado_por === S.user.id) ? btn('Arquivar sala', async () => {
        if (!await confirmar('Arquivar esta sala? Ela some da lista, mas os dados ficam guardados.')) return;
        await q(sb.from('salas').update({ arquivada: true }).eq('id', s.id)); location.hash = '#/salas';
      }, 'sm') : null),
    tabs(abas, aba, abrir), corpo);
  await abrir(aba);
  return () => cleanup && cleanup();
}

// ---------- chat em tempo real ----------
async function chat(el, s) {
  const membros = await membrosDaEscola();
  const msgs = await q(sb.from('mensagens').select('*').eq('sala_id', s.id).order('created_at', { ascending: false }).limit(60));
  const box = h('div', { class: 'msgs' });
  const vistos = new Set();
  const add = m => {
    if (vistos.has(m.id)) return; vistos.add(m.id);
    const eu = m.autor === S.user.id;
    box.append(h('div', { class: 'msg' + (eu ? ' me' : '') },
      eu ? null : h('div', { class: 'a' }, nomeMembro(membros, m.autor)),
      h('div', {}, m.texto), h('div', { class: 'w' }, dt(m.created_at, true))));
    box.scrollTop = box.scrollHeight;
  };
  msgs.reverse().forEach(add);
  const input = h('input', { placeholder: 'Escreva uma mensagem…', maxlength: 2000 });
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    const texto = input.value.trim(); if (!texto) return;
    input.value = '';
    try { add(await q(sb.from('mensagens').insert({ sala_id: s.id, texto }).select().single())); }
    catch (err) { erro(err); input.value = texto; }
  } }, input, h('button', { class: 'btn primary', 'aria-label': 'Enviar' }, icon('send')));
  clear(el, h('div', { class: 'card chat' }, msgs.length ? null : h('p', { class: 'muted small' }, 'Nenhuma mensagem ainda. Comece a conversa!'), box, form));
  box.scrollTop = box.scrollHeight;
  // tempo real: um canal só enquanto a sala está aberta (economiza o limite do Supabase)
  const canal = sb.channel('sala-' + s.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensagens', filter: 'sala_id=eq.' + s.id }, p => add(p.new))
    .subscribe();
  return () => sb.removeChannel(canal);
}

// ---------- arquivos privados com transferência ----------
async function arquivos(el, s) {
  const [lista, membros, salas] = await Promise.all([
    q(sb.from('arquivos').select('*').eq('sala_id', s.id).order('created_at', { ascending: false })),
    membrosDaEscola(),
    rpc('salas_da_escola'),
  ]);
  // destinos possíveis: todas as salas da escola, inclusive as de outros setores
  const todasSalas = salas;
  const enviar = async () => {
    const v = await formModal('Enviar arquivo', [
      { name: 'arquivo', label: 'Arquivo (até 3 MB; fotos são comprimidas)', type: 'file', required: true },
      { name: 'categoria', label: 'Categoria', type: 'select', options: ['geral', 'documento oficial', 'nota fiscal', 'orçamento', 'foto', 'modelo'].map(x => ({ value: x, label: x })) },
      { name: 'privado', label: 'Manter só comigo até eu transferir', type: 'checkbox' },
    ], {}, { okLabel: 'Enviar' });
    if (!v) return;
    try { toast('Enviando…'); await enviarArquivo(v.arquivo, s.id, { privado: v.privado, categoria: v.categoria || 'geral' }); toast('Arquivo enviado', 'ok'); arquivos(el, s); }
    catch (e) { erro(e); }
  };
  const transferir = async a => {
    const v = await formModal('Transferir arquivo', [
      { name: 'sala', label: 'Para o setor/sala', type: 'select', placeholder: 'Manter nesta sala', options: todasSalas.filter(x => x.id !== s.id).map(x => ({ value: x.id, label: x.nome })) },
      { name: 'para', label: 'Para um colega (fica privado com ele)', type: 'select', placeholder: 'Ninguém — fica visível para a sala', options: membros.filter(m => m.id !== S.user.id).map(m => ({ value: m.id, label: m.nome })) },
    ], {}, { okLabel: 'Transferir' });
    if (!v) return;
    try { await rpc('transferir_arquivo', { p_id: a.id, p_sala: v.sala, p_para: v.para }); toast('Arquivo transferido', 'ok'); arquivos(el, s); }
    catch (e) { erro(e); }
  };
  clear(el, h('div', { class: 'card' },
    h('div', { class: 'row between', style: { marginBottom: '.5rem' } },
      h('div', { class: 'small muted' }, 'Arquivos marcados como "privado" só aparecem para você até serem transferidos.'),
      btn('Enviar', enviar, 'primary', 'upload')),
    lista.length ? h('ul', { class: 'list' }, lista.map(a => h('li', {},
      icon(a.mime?.startsWith('image') ? 'file' : 'doc'),
      h('div', { class: 'grow' }, h('div', { class: 't' }, a.nome),
        h('div', { class: 's' }, `${bytes(a.tamanho)} · ${a.categoria} · ${nomeMembro(membros, a.enviado_por)} · ${dt(a.created_at)}`),
        a.privado_de ? badge('privado com você', 'warn') : null),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', onclick: () => abrirArquivo(a).catch(erro), title: 'Abrir' }, icon('down')),
        h('button', { class: 'btn sm', onclick: () => transferir(a), title: 'Transferir' }, icon('share')),
        a.privado_de ? h('button', { class: 'btn sm', title: 'Liberar para a sala', onclick: async () => {
          try { await rpc('transferir_arquivo', { p_id: a.id, p_sala: null, p_para: null }); toast('Agora a sala toda vê', 'ok'); arquivos(el, s); } catch (e) { erro(e); }
        } }, icon('users')) : null,
        a.enviado_por === S.user.id || a.privado_de === S.user.id ? h('button', { class: 'btn sm', title: 'Apagar', onclick: async () => {
          if (!await confirmar(`Apagar "${a.nome}"?`, 'Apagar', 'bad')) return;
          try { await apagarArquivo(a); arquivos(el, s); } catch (e) { erro(e); }
        } }, icon('trash')) : null)))) : empty('Nenhum arquivo nesta sala.', 'file')));
}

// ---------- quadro de tarefas ----------
const COLS = [['a_fazer', 'A fazer'], ['fazendo', 'Fazendo'], ['feito', 'Feito']];
async function tarefas(el, s) {
  const [lista, membros] = await Promise.all([
    q(sb.from('tarefas').select('*').eq('sala_id', s.id).order('prazo', { nullsFirst: false })),
    membrosDaEscola(),
  ]);
  const campos = [
    { name: 'titulo', label: 'Tarefa', required: true }, { name: 'descricao', label: 'Detalhes', type: 'textarea' },
    { name: 'responsavel', label: 'Responsável', type: 'select', options: membros.map(m => ({ value: m.id, label: m.nome })) },
    { name: 'prazo', label: 'Prazo', type: 'date' },
  ];
  const editar = async t => {
    const v = await formModal(t ? 'Editar tarefa' : 'Nova tarefa', campos, t || {});
    if (!v) return;
    try {
      if (t) await q(sb.from('tarefas').update(v).eq('id', t.id));
      else await q(sb.from('tarefas').insert({ ...v, sala_id: s.id }));
      tarefas(el, s);
    } catch (e) { erro(e); }
  };
  const mover = async (t, status) => { try { await q(sb.from('tarefas').update({ status }).eq('id', t.id)); tarefas(el, s); } catch (e) { erro(e); } };
  const hojeStr = new Date().toISOString().slice(0, 10);
  clear(el,
    h('div', { class: 'row between', style: { marginBottom: '.75rem' } }, h('div', { class: 'small muted' }, `${lista.length} tarefa(s)`), btn('Nova tarefa', () => editar(null), 'primary', 'plus')),
    h('div', { class: 'kanban' }, COLS.map(([k, l], i) => h('div', { class: 'kcol' },
      h('div', { class: 'row between' }, h('strong', {}, l), badge(String(lista.filter(t => t.status === k).length))),
      lista.filter(t => t.status === k).map(t => h('div', { class: 'kcard' },
        h('div', { class: 't', style: { fontWeight: 600 } }, t.titulo),
        t.descricao ? h('div', { class: 'small muted' }, t.descricao) : null,
        h('div', { class: 'row small', style: { marginTop: '.35rem' } },
          t.responsavel ? badge(nomeMembro(membros, t.responsavel), 'brand') : null,
          t.prazo ? badge('até ' + dt(t.prazo), t.status !== 'feito' && t.prazo < hojeStr ? 'bad' : '') : null),
        h('div', { class: 'row', style: { marginTop: '.5rem' } },
          i > 0 ? h('button', { class: 'btn sm', onclick: () => mover(t, COLS[i - 1][0]) }, '‹') : null,
          i < 2 ? h('button', { class: 'btn sm', onclick: () => mover(t, COLS[i + 1][0]) }, COLS[i + 1][1] + ' ›') : null,
          h('button', { class: 'btn sm ghost', onclick: () => editar(t) }, icon('edit')),
          h('button', { class: 'btn sm ghost', onclick: async () => {
            if (await confirmar('Apagar esta tarefa?', 'Apagar', 'bad')) { await q(sb.from('tarefas').delete().eq('id', t.id)); tarefas(el, s); }
          } }, icon('trash')))))))));
}

// ---------- banco de dados próprio do setor ----------
async function dados(el, s) {
  const modelo = MODELOS[s.setor] || MODELOS._padrao;
  const lista = await q(sb.from('registros').select('*').eq('sala_id', s.id).eq('tipo', modelo.tipo).order('created_at', { ascending: false }).limit(200));
  const editar = async r => {
    const v = await formModal(r ? 'Editar registro' : 'Novo registro', modelo.campos, r?.dados || {});
    if (!v) return;
    try {
      if (r) await q(sb.from('registros').update({ dados: v }).eq('id', r.id));
      else await q(sb.from('registros').insert({ sala_id: s.id, tipo: modelo.tipo, dados: v }));
      dados(el, s);
    } catch (e) { erro(e); }
  };
  const colunas = modelo.campos.filter(c => c.type !== 'textarea' || modelo.campos.length <= 2).slice(0, 4).map(c => ({
    label: c.label, render: r => c.type === 'date' ? dt(r.dados[c.name]) : c.type === 'money' ? (r.dados[c.name] != null ? 'R$ ' + Number(r.dados[c.name]).toFixed(2) : '—') : String(r.dados[c.name] ?? '—').slice(0, 80),
  }));
  let resumo = null;
  if (modelo.tipo === 'coleta' && lista.length) {
    const tot = lista.reduce((a, r) => a + Number(r.dados.kg || 0), 0);
    resumo = h('div', { class: 'card stat' }, h('div', { class: 'v' }, tot.toLocaleString('pt-BR') + ' kg'), h('div', { class: 'l' }, 'Total coletado'));
  }
  clear(el,
    resumo,
    h('div', { class: 'card' },
      h('div', { class: 'row between', style: { marginBottom: '.5rem' } }, h('h2', { style: { margin: 0 } }, modelo.nome),
        btn('Novo', () => editar(null), 'primary', 'plus')),
      h('div', { class: 'small muted', style: { marginBottom: '.5rem' } }, 'Só quem tem acesso a esta sala vê estes registros.'),
      table([...colunas, { label: '', render: r => h('div', { class: 'row' },
        h('button', { class: 'btn sm ghost', onclick: e => { e.stopPropagation(); editar(r); } }, icon('edit')),
        h('button', { class: 'btn sm ghost', onclick: async e => {
          e.stopPropagation();
          if (await confirmar('Apagar este registro?', 'Apagar', 'bad')) { await q(sb.from('registros').delete().eq('id', r.id)); dados(el, s); }
        } }, icon('trash'))) }], lista)));
}

async function membrosSala(el, s) {
  const [membros, atuais] = await Promise.all([membrosDaEscola(), q(sb.from('sala_membros').select('membro_id').eq('sala_id', s.id))]);
  const set = new Set(atuais.map(a => a.membro_id));
  const podeEditar = ehAdm() || s.criado_por === S.user.id;
  clear(el, h('div', { class: 'card' },
    h('p', { class: 'small muted' }, 'A Presidência sempre tem acesso. Quem criou a sala pode mudar os participantes.'),
    h('ul', { class: 'list' }, membros.map(m => h('li', {}, h('div', { class: 'grow' }, m.nome),
      podeEditar && m.id !== s.criado_por ? h('input', { type: 'checkbox', checked: set.has(m.id), onchange: async e => {
        try {
          if (e.target.checked) await q(sb.from('sala_membros').insert({ sala_id: s.id, membro_id: m.id }));
          else await q(sb.from('sala_membros').delete().eq('sala_id', s.id).eq('membro_id', m.id));
        } catch (err) { erro(err); e.target.checked = !e.target.checked; }
      } }) : (set.has(m.id) || m.id === s.criado_por ? badge(m.id === s.criado_por ? 'criador' : 'participa', 'ok') : null))))));
}
