import { h, clear, dt, empty, erro, toast, formModal, confirmar, modal, btn, icon, badge, tabs } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S, pode, membrosDaEscola, nomeMembro } from '../lib/state.js';

const TIPOS = { reuniao: 'Reunião da diretoria', assembleia: 'Assembleia geral', com_direcao: 'Reunião com a direção' };

export default async function (el) {
  const corpo = h('div');
  const abrir = k => (k === 'atas' ? atas(corpo) : reunioes(corpo)).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Reuniões e atas')), tabs([['reunioes', 'Reuniões'], ['atas', 'Atas']], 'reunioes', abrir), corpo);
  await abrir('reunioes');
}

async function reunioes(el) {
  const lista = await q(sb.from('reunioes').select('*').order('data', { ascending: false }).limit(100));
  const podeEditar = pode('reunioes');
  const agora = new Date().toISOString();
  const editar = async r => {
    const campos = [
      { name: 'titulo', label: 'Título', required: true },
      { name: 'tipo', label: 'Tipo', type: 'select', required: true, options: Object.entries(TIPOS).map(([value, label]) => ({ value, label })) },
      { name: 'data', label: 'Data e hora', type: 'datetime-local', required: true },
      { name: 'local', label: 'Local' },
      { name: 'pauta', label: 'Pauta', type: 'textarea', placeholder: '1. Abertura\n2. ...' },
    ];
    if (!r && pode('avisos')) campos.push({ name: 'avisar', label: 'Publicar aviso de convocação para todos', type: 'checkbox', value: true });
    const v = await formModal(r ? 'Editar reunião' : 'Convocar reunião', campos, r || { tipo: 'reuniao' });
    if (!v) return;
    const { avisar, ...dados } = v;
    try {
      if (r) await q(sb.from('reunioes').update(dados).eq('id', r.id));
      else {
        await q(sb.from('reunioes').insert(dados));
        if (avisar) await q(sb.from('avisos').insert({ titulo: `Convocação: ${dados.titulo}`, texto: `${TIPOS[dados.tipo]} em ${dt(dados.data, true)}${dados.local ? ' — ' + dados.local : ''}.\n\nPauta:\n${dados.pauta || 'a definir'}` }));
      }
      toast('Reunião salva', 'ok'); reunioes(el);
    } catch (e) { erro(e); }
  };
  const item = r => h('li', {},
    h('div', { class: 'grow' }, h('div', { class: 't' }, r.titulo), h('div', { class: 's' }, `${TIPOS[r.tipo]} · ${dt(r.data, true)}${r.local ? ' · ' + r.local : ''}`),
      r.pauta ? h('div', { class: 's', style: { whiteSpace: 'pre-wrap', marginTop: '.3rem' } }, r.pauta) : null),
    podeEditar ? h('div', { class: 'row' },
      h('button', { class: 'btn sm ghost', onclick: () => editar(r) }, icon('edit')),
      h('button', { class: 'btn sm ghost', onclick: async () => {
        if (await confirmar('Apagar esta reunião?', 'Apagar', 'bad')) { try { await q(sb.from('reunioes').delete().eq('id', r.id)); reunioes(el); } catch (e) { erro(e); } }
      } }, icon('trash'))) : null);
  const futuras = lista.filter(r => r.data >= agora).reverse();
  const passadas = lista.filter(r => r.data < agora);
  clear(el,
    podeEditar ? h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Convocar reunião', () => editar(null), 'primary', 'plus')) : null,
    h('div', { class: 'card' }, h('h2', {}, 'Próximas'), futuras.length ? h('ul', { class: 'list' }, futuras.map(item)) : empty('Nenhuma reunião marcada.', 'cal')),
    h('div', { class: 'card' }, h('h2', {}, 'Anteriores'), passadas.length ? h('ul', { class: 'list' }, passadas.map(item)) : empty('Nenhuma reunião ainda.', 'cal')));
}

async function atas(el) {
  const [lista, reus, membros] = await Promise.all([
    q(sb.from('atas').select('*').order('created_at', { ascending: false }).limit(100)),
    q(sb.from('reunioes').select('id,titulo,data,pauta').order('data', { ascending: false }).limit(50)),
    membrosDaEscola(),
  ]);
  const editor = async (ata, base = null) => {
    const reuSel = h('select', {}, h('option', { value: '' }, 'Sem reunião vinculada'),
      reus.map(r => h('option', { value: r.id, selected: (ata?.reuniao_id || base?.reuniao_id) === r.id }, `${dt(r.data)} — ${r.titulo}`)));
    const titulo = h('input', { value: ata?.titulo || base?.titulo || '', required: true });
    const modelo = `Aos ${new Date().toLocaleDateString('pt-BR')}, reuniram-se os membros do Grêmio Estudantil da ${S.escola.nome}...\n\nPauta:\n\nDeliberações:\n\nEncerramento:`;
    const texto = h('textarea', { style: { minHeight: '220px' } }, ata?.texto ?? base?.texto ?? modelo);
    const presentes = new Set(ata?.presentes || base?.presentes || []);
    const lista = h('div', { class: 'grid c3' }, membros.map(m => h('label', { class: 'chk' },
      h('input', { type: 'checkbox', checked: presentes.has(m.id), onchange: e => e.target.checked ? presentes.add(m.id) : presentes.delete(m.id) }), m.nome)));
    reuSel.onchange = () => { const r = reus.find(x => x.id === reuSel.value); if (r && !titulo.value) titulo.value = 'Ata — ' + r.titulo; };
    const ok = await modal(ata ? 'Editar ata' : base ? `Nova versão (v${base.versao + 1})` : 'Nova ata', h('div', {},
      h('label', { class: 'f' }, h('span', {}, 'Reunião'), reuSel), h('label', { class: 'f' }, h('span', {}, 'Título *'), titulo),
      h('label', { class: 'f' }, h('span', {}, 'Texto da ata'), texto),
      h('div', { class: 'row between', style: { marginBottom: '.4rem' } }, h('span', { class: 'small muted' }, 'Lista de presença'),
        h('button', { class: 'btn sm', type: 'button', onclick: async () => {
          if (!reuSel.value) return toast('Escolha a reunião primeiro.', 'bad');
          const pres = await q(sb.from('presencas').select('socios(membro_id,nome)').eq('reuniao_id', reuSel.value));
          let n = 0;
          pres.forEach(p => { const id = p.socios?.membro_id; if (id && !presentes.has(id)) { presentes.add(id); n++; } });
          lista.querySelectorAll('input').forEach((i, k) => { i.checked = presentes.has(membros[k].id); });
          const extras = pres.filter(p => !p.socios?.membro_id).map(p => p.socios?.nome).filter(Boolean);
          if (extras.length) texto.value += `\n\nOutros presentes (portaria): ${extras.join(', ')}.`;
          toast(`${n} membro(s) marcados${extras.length ? ` e ${extras.length} outro(s) adicionados ao texto` : ''}`, 'ok');
        } }, 'Importar da portaria')), lista),
      { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Salvar rascunho', cls: 'primary', value: true }] });
    if (!ok || !titulo.value.trim()) return;
    const dados = { titulo: titulo.value.trim(), texto: texto.value, reuniao_id: reuSel.value || null, presentes: [...presentes] };
    try {
      if (ata) await q(sb.from('atas').update(dados).eq('id', ata.id));
      else await q(sb.from('atas').insert(base ? { ...dados, anterior: base.id, versao: base.versao + 1 } : dados));
      toast('Ata salva', 'ok'); atas(el);
    } catch (e) { erro(e); }
  };
  const imprimir = a => {
    const w = window.open('', '_blank');
    const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    w.document.write(`<html><head><title>${esc(a.titulo)}</title><style>body{font-family:Georgia,serif;max-width:720px;margin:40px auto;line-height:1.6;padding:0 20px}h1{font-size:20px;text-align:center}.ass{margin-top:60px;display:flex;flex-wrap:wrap;gap:40px}.ass div{border-top:1px solid #000;width:200px;text-align:center;padding-top:4px;font-size:13px}</style></head><body>
      <h1>${esc(S.escola.nome)}<br>Grêmio Estudantil</h1><h2 style="text-align:center;font-size:17px">${esc(a.titulo)} ${a.versao > 1 ? '(versão ' + a.versao + ')' : ''}</h2>
      <div style="white-space:pre-wrap">${esc(a.texto)}</div>
      <p><b>Presentes (${a.presentes.length}):</b> ${esc(a.presentes.map(id => nomeMembro(membros, id)).join(', ') || '—')}</p>
      <p>${a.status === 'aprovada' ? 'Aprovada por ' + esc(nomeMembro(membros, a.aprovada_por)) + ' em ' + dt(a.aprovada_em, true) : 'RASCUNHO — não aprovada'}</p>
      <div class="ass">${a.presentes.map(id => `<div>${esc(nomeMembro(membros, id))}</div>`).join('')}</div>
      <script>window.print()<\/script></body></html>`);
    w.document.close();
  };
  clear(el,
    pode('atas') ? h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Nova ata', () => editor(null), 'primary', 'plus')) : null,
    h('div', { class: 'card' }, lista.length ? h('ul', { class: 'list' }, lista.map(a => h('li', {},
      icon('doc'),
      h('div', { class: 'grow' }, h('div', { class: 't' }, a.titulo + (a.versao > 1 ? ` (v${a.versao})` : '')),
        h('div', { class: 's' }, `${dt(a.created_at)} · ${a.presentes.length} presentes`)),
      badge(a.status === 'aprovada' ? 'aprovada' : 'rascunho', a.status === 'aprovada' ? 'ok' : 'warn'),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', onclick: () => imprimir(a), title: 'Imprimir / PDF' }, icon('down')),
        a.status === 'rascunho' && pode('atas') ? h('button', { class: 'btn sm', onclick: () => editor(a) }, icon('edit')) : null,
        a.status === 'rascunho' && pode('aprovar_atas') ? h('button', { class: 'btn sm ok', onclick: async () => {
          if (!await confirmar('Aprovar esta ata? Depois de aprovada ela fica travada.', 'Aprovar', 'ok')) return;
          try { await q(sb.from('atas').update({ status: 'aprovada' }).eq('id', a.id)); toast('Ata aprovada', 'ok'); atas(el); } catch (e) { erro(e); }
        } }, 'Aprovar') : null,
        a.status === 'aprovada' && pode('atas') ? h('button', { class: 'btn sm', onclick: () => editor(null, a) }, 'Corrigir (nova versão)') : null,
        a.status === 'rascunho' && pode('atas') ? h('button', { class: 'btn sm ghost', onclick: async () => {
          if (await confirmar('Apagar este rascunho?', 'Apagar', 'bad')) { try { await q(sb.from('atas').delete().eq('id', a.id)); atas(el); } catch (e) { erro(e); } }
        } }, icon('trash')) : null)))) : empty('Nenhuma ata registrada.', 'doc')));
}
