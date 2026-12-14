import { h, clear, dt, empty, erro, toast, formModal, confirmar, btn, icon, badge, tabs } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S, pode, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarAnexo, urlArquivoPorId } from '../lib/files.js';

// Documentos: escrever no sistema (ou importar um arquivo), revisar e gerar o documento final em PDF
export const TIPOS_DOC = { ata: 'Ata', oficio: 'Ofício', relatorio: 'Relatório', declaracao: 'Declaração', comunicado: 'Comunicado', projeto: 'Projeto', documento: 'Outro documento' };

let purify = null;
async function limpar(html) {
  if (!purify) purify = (await import('https://cdn.jsdelivr.net/npm/dompurify@3.1.6/+esm')).default;
  return purify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'iframe'] });
}
function carregarScript(src) {
  return new Promise((ok, falha) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => falha(new Error('Não foi possível carregar o leitor de Word.')); document.head.append(s); });
}
const hojeExtenso = () => new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function modelo(tipo) {
  const e = esc(S.escola.nome);
  return {
    ata: `<h2>Ata da reunião</h2><p>Aos ${hojeExtenso()}, reuniram-se os membros do Grêmio Estudantil da ${e}, para tratar da seguinte pauta:</p><ol><li>…</li></ol><h3>Deliberações</h3><p>…</p><h3>Encerramento</h3><p>Nada mais havendo a tratar, a reunião foi encerrada e eu, secretário(a), lavrei a presente ata.</p>`,
    oficio: `<p>Ofício nº ___/${new Date().getFullYear()}</p><p>${e}, ${hojeExtenso()}.</p><p>À Direção da ${e}</p><p><b>Assunto:</b> …</p><p>Prezados(as),</p><p>O Grêmio Estudantil vem, respeitosamente, …</p><p>Atenciosamente,</p><p><br>______________________________<br>Presidente do Grêmio Estudantil</p>`,
    relatorio: `<h2>Relatório de atividades</h2><p><b>Período:</b> …</p><h3>1. Objetivo</h3><p>…</p><h3>2. Atividades realizadas</h3><ul><li>…</li></ul><h3>3. Resultados</h3><p>…</p><h3>4. Próximos passos</h3><p>…</p>`,
    declaracao: `<h2 style="text-align:center">Declaração</h2><p>Declaramos, para os devidos fins, que <b>NOME</b>, aluno(a) da turma ___, participou de … promovido pelo Grêmio Estudantil da ${e}.</p><p>${e}, ${hojeExtenso()}.</p><p><br>______________________________<br>Presidente do Grêmio Estudantil</p>`,
    comunicado: `<h2>Comunicado</h2><p>O Grêmio Estudantil informa a todos os estudantes que …</p><p>${hojeExtenso()}.</p>`,
    projeto: `<h2>Projeto: …</h2><h3>Justificativa</h3><p>…</p><h3>Objetivos</h3><ul><li>…</li></ul><h3>Público</h3><p>…</p><h3>Cronograma</h3><table><tr><th>Etapa</th><th>Data</th></tr><tr><td>…</td><td>…</td></tr></table><h3>Orçamento</h3><p>…</p><h3>Responsáveis</h3><p>…</p>`,
    documento: '<p></p>',
  }[tipo] || '<p></p>';
}

export default async function render(el, args, filtro = 'todos') {
  if (args?.[0] === 'novo') return editor(el, null);
  if (args?.[0]) return abrir(el, args[0]);
  const [lista, membros] = await Promise.all([
    q(sb.from('documentos').select('id,numero,tipo,titulo,status,setor,criado_por,atualizado_em,visibilidade').order('atualizado_em', { ascending: false }).limit(300)),
    membrosDaEscola(),
  ]);
  const mostrar = filtro === 'meus' ? lista.filter(d => d.criado_por === S.user.id) : filtro === 'rascunhos' ? lista.filter(d => d.status === 'rascunho') : lista;
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Documentos'), h('div', { class: 'row' },
      btn('Novo documento', () => { location.hash = '#/documentos/novo'; }, 'primary', 'plus'),
      btn('Importar arquivo', () => importar(), '', 'upload'))),
    h('p', { class: 'small muted' }, 'Escreva atas, ofícios, relatórios e declarações aqui mesmo, ou importe um arquivo do Word. Depois de revisar, gere o documento em PDF com o cabeçalho da escola.'),
    tabs([['todos', 'Todos'], ['meus', 'Meus'], ['rascunhos', 'Rascunhos']], filtro, k => render(el, [], k)),
    mostrar.length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, mostrar.map(d => h('li', { class: 'click', onclick: () => { location.hash = '#/documentos/' + d.id; } },
      icon('doc'),
      h('div', { class: 'grow' }, h('div', { class: 't' }, d.titulo),
        h('div', { class: 's' }, `${TIPOS_DOC[d.tipo]} nº ${d.numero} · ${SETORES[d.setor] || 'Escola'} · ${nomeMembro(membros, d.criado_por)} · ${dt(d.atualizado_em, true)}`)),
      d.visibilidade === 'setor' ? badge('só do setor') : null,
      badge(d.status === 'final' ? 'finalizado' : 'rascunho', d.status === 'final' ? 'ok' : 'warn'))))) : empty('Nenhum documento ainda.', 'doc'));
}

async function importar() {
  const v = await formModal('Importar documento', [
    { name: 'arquivo', label: 'Arquivo (Word .docx, .txt ou .html vira texto editável; PDF e outros ficam anexados)', type: 'file', required: true },
    { name: 'tipo', label: 'Tipo', type: 'select', required: true, options: Object.entries(TIPOS_DOC).map(([value, label]) => ({ value, label })) },
  ], { tipo: 'documento' }, { okLabel: 'Importar' });
  if (!v?.arquivo) return;
  const f = v.arquivo, nome = f.name.replace(/\.[^.]+$/, '');
  try {
    let html = '', origem = null;
    if (/\.docx$/i.test(f.name)) {
      toast('Lendo o arquivo do Word…');
      if (!window.mammoth) await carregarScript('https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js');
      html = (await window.mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() })).value;
    } else if (/\.(txt|md)$/i.test(f.name)) {
      html = (await f.text()).split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    } else if (/\.html?$/i.test(f.name)) {
      html = await f.text();
    } else {
      origem = (await enviarAnexo(f, 'documento')).id;
      html = `<p>Documento importado: <b>${esc(f.name)}</b> (veja o arquivo anexado).</p>`;
    }
    const d = await q(sb.from('documentos').insert({ tipo: v.tipo, titulo: nome, conteudo: await limpar(html), arquivo_origem: origem }).select().single());
    toast('Importado. Revise e gere o documento.', 'ok');
    location.hash = '#/documentos/' + d.id + '/editar';
  } catch (e) { erro(e); }
}

async function abrir(el, id) {
  const d = await q(sb.from('documentos').select('*').eq('id', id).maybeSingle());
  if (!d) return clear(el, empty('Documento não encontrado ou sem acesso.'));
  if (location.hash.endsWith('/editar') && d.status === 'rascunho') return editor(el, d);
  const membros = await membrosDaEscola();
  const view = h('div', { class: 'doc-view' });
  view.innerHTML = await limpar(d.conteudo);
  const podeEditar = d.criado_por === S.user.id || d.setor === S.cargo?.setor || pode('atas') || S.adm;
  clear(el,
    h('a', { href: '#/documentos', class: 'small' }, '‹ Documentos'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, d.titulo),
      h('div', { class: 'small muted' }, `${TIPOS_DOC[d.tipo]} nº ${d.numero} · ${nomeMembro(membros, d.criado_por)} · atualizado ${dt(d.atualizado_em, true)}`)),
      badge(d.status === 'final' ? 'finalizado' : 'rascunho', d.status === 'final' ? 'ok' : 'warn')),
    h('div', { class: 'row', style: { marginBottom: '.8rem' } },
      btn('Gerar PDF / imprimir', () => gerarPdf(d, view.innerHTML), 'primary', 'down'),
      d.status === 'rascunho' && podeEditar ? btn('Editar', () => { location.hash = '#/documentos/' + id + '/editar'; editor(el, d); }, '', 'edit') : null,
      d.status === 'rascunho' && podeEditar ? btn('Finalizar', async () => {
        if (!await confirmar('Finalizar este documento? Depois ele fica travado para edição.', 'Finalizar', 'ok')) return;
        try { await q(sb.from('documentos').update({ status: 'final' }).eq('id', id)); abrir(el, id); } catch (e) { erro(e); }
      }, 'ok', 'check') : null,
      d.status === 'final' && (d.criado_por === S.user.id || pode('atas')) ? btn('Reabrir como rascunho', async () => {
        try { await q(sb.from('documentos').update({ status: 'rascunho' }).eq('id', id)); abrir(el, id); } catch (e) { erro(e); }
      }, 'ghost') : null,
      d.arquivo_origem ? btn('Arquivo original', () => urlArquivoPorId(d.arquivo_origem).catch(erro), '', 'file') : null),
    h('div', { class: 'card' }, view));
}

async function editor(el, d) {
  const tipo = h('select', {}, Object.entries(TIPOS_DOC).map(([k, l]) => h('option', { value: k, selected: k === (d?.tipo || 'documento') }, l)));
  const titulo = h('input', { value: d?.titulo || '', placeholder: 'Título do documento' });
  const vis = h('select', {}, h('option', { value: 'todos' }, 'Todos os membros veem'), h('option', { value: 'setor', selected: d?.visibilidade === 'setor' }, 'Só o meu setor vê'));
  const area = h('div', { class: 'editor', contenteditable: 'true' });
  area.innerHTML = d ? await limpar(d.conteudo) : modelo('documento');
  if (!d) tipo.onchange = () => { if (area.textContent.trim().length < 5 || confirm('Trocar pelo modelo deste tipo? O texto atual será substituído.')) area.innerHTML = modelo(tipo.value); };
  const cmd = (c, v = null) => { area.focus(); document.execCommand(c, false, v); };
  const bar = h('div', { class: 'toolbar' },
    [['B', 'bold'], ['I', 'italic'], ['U', 'underline']].map(([l, c]) => h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd(c); } }, l)),
    h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd('formatBlock', 'h2'); } }, 'T1'),
    h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd('formatBlock', 'h3'); } }, 'T2'),
    h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd('formatBlock', 'p'); } }, '¶'),
    h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd('insertUnorderedList'); } }, '• lista'),
    h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd('insertOrderedList'); } }, '1. lista'),
    h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd('justifyCenter'); } }, 'centro'),
    h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd('justifyLeft'); } }, 'esq.'),
    h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd('insertHorizontalRule'); } }, '—'),
    h('button', { type: 'button', onmousedown: e => { e.preventDefault(); cmd('undo'); } }, '↶'));
  const salvar = async (depois) => {
    if (!titulo.value.trim()) return toast('Dê um título ao documento.', 'bad');
    const dados = { tipo: tipo.value, titulo: titulo.value.trim(), conteudo: await limpar(area.innerHTML), visibilidade: vis.value };
    try {
      const r = d ? await q(sb.from('documentos').update(dados).eq('id', d.id).select().single()) : await q(sb.from('documentos').insert(dados).select().single());
      toast('Salvo', 'ok');
      if (depois === 'ver') location.hash = '#/documentos/' + r.id;
      else if (!d) { location.hash = '#/documentos/' + r.id + '/editar'; }
      return r;
    } catch (e) { erro(e); }
  };
  clear(el,
    h('a', { href: d ? '#/documentos/' + d.id : '#/documentos', class: 'small' }, '‹ Voltar'),
    h('div', { class: 'head' }, h('h1', {}, d ? 'Editar documento' : 'Novo documento'),
      h('div', { class: 'row' }, btn('Salvar', () => salvar(), 'primary', 'check'), btn('Salvar e ver', () => salvar('ver'), '', 'doc'))),
    h('div', { class: 'grid c3' }, h('label', { class: 'f' }, h('span', {}, 'Tipo (troca o modelo)'), tipo), h('label', { class: 'f' }, h('span', {}, 'Título'), titulo), h('label', { class: 'f' }, h('span', {}, 'Quem vê'), vis)),
    bar, area,
    h('p', { class: 'small muted' }, 'Dica: cole textos de outros lugares normalmente. Quando terminar, abra o documento e toque em "Gerar PDF".'));
}

export function gerarPdf(d, html) {
  const w = window.open('', '_blank');
  w.document.write(`<html><head><title>${esc(d.titulo)}</title><style>
    body{font-family:Georgia,'Times New Roman',serif;max-width:740px;margin:28px auto;padding:0 22px;line-height:1.6;color:#111}
    .cab{text-align:center;border-bottom:2px solid ${esc(S.escola.cor || '#2f6fed')};padding-bottom:10px;margin-bottom:22px}
    .cab b{font-size:17px}.cab div{font-size:13px;color:#444}
    table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 8px}
    .rod{margin-top:40px;font-size:11px;color:#666;text-align:center;border-top:1px solid #ccc;padding-top:6px}
  </style></head><body><div class="cab"><b>${esc(S.escola.nome)}</b><div>Grêmio Estudantil</div></div>
  <h1 style="font-size:19px;text-align:center">${esc(d.titulo)}</h1>${html}
  <div class="rod">${esc(TIPOS_DOC[d.tipo])} nº ${d.numero} · gerado pelo Agorê em ${new Date().toLocaleString('pt-BR')}${d.status === 'final' ? '' : ' · RASCUNHO'}</div>
  <script>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
}
