import { h, clear, dt, money, empty, erro, toast, formModal, btn, badge, table, hoje } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S, pode, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarAnexo, abrirArquivo } from '../lib/files.js';

// Controle de patrimônio: cadastro, localização, responsável, manutenções, baixa e inventário
export const ESTADOS = { bom: ['Bom', 'ok'], regular: ['Regular', ''], ruim: ['Ruim', 'warn'], em_manutencao: ['Em manutenção', 'brand'], baixado: ['Baixado', 'bad'] };

export default async function render(el, args) {
  if (args?.[0]) return ficha(el, args[0]);
  const [bens, membros] = await Promise.all([q(sb.from('bens').select('*').order('nome')), membrosDaEscola()]);
  let filtro = '', local = '';
  const corpo = h('div');
  const locais = [...new Set(bens.map(b => b.local).filter(Boolean))].sort();
  const ativos = bens.filter(b => b.estado !== 'baixado');
  const desenhar = () => {
    const f = filtro.toLowerCase();
    const rows = bens.filter(b => (!local || b.local === local) && (!f || [b.nome, b.plaqueta, b.categoria, b.numero_serie].some(x => (x || '').toLowerCase().includes(f))));
    clear(corpo, h('div', { class: 'card' }, table([
      { label: 'Bem', render: b => h('div', {}, h('div', { style: { fontWeight: 600 } }, b.nome), h('div', { class: 'small muted' }, [b.plaqueta && 'Plaqueta ' + b.plaqueta, b.categoria].filter(Boolean).join(' · '))) },
      { label: 'Local', render: b => b.local || '—' },
      { label: 'Responsável', render: b => b.responsavel ? nomeMembro(membros, b.responsavel) : '—' },
      { label: 'Valor', num: true, render: b => b.valor ? money(b.valor) : '—' },
      { label: 'Estado', render: b => badge(...ESTADOS[b.estado]) },
    ], rows, b => { location.hash = '#/patrimonio/' + b.id; })));
  };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Patrimônio'), h('div', { class: 'row' },
      pode('patrimonio') ? btn('Cadastrar bem', async () => { const b = await formBem(null, membros); if (b) location.hash = '#/patrimonio/' + b.id; }, 'primary', 'plus') : null,
      btn('Relatório de inventário', () => inventario(bens, membros), '', 'down'))),
    h('div', { class: 'grid stats' },
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, String(ativos.length)), h('div', { class: 'l' }, 'Bens ativos')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, money(ativos.reduce((s, b) => s + Number(b.valor || 0), 0))), h('div', { class: 'l' }, 'Valor total')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, String(bens.filter(b => b.estado === 'em_manutencao').length)), h('div', { class: 'l' }, 'Em manutenção'))),
    h('div', { class: 'row', style: { margin: '.85rem 0' } },
      h('input', { class: 'grow', placeholder: 'Buscar por nome, plaqueta, categoria…', oninput: e => { filtro = e.target.value; desenhar(); } }),
      h('select', { style: { width: 'auto' }, onchange: e => { local = e.target.value; desenhar(); } }, h('option', { value: '' }, 'Todos os locais'), locais.map(l => h('option', { value: l }, l)))),
    corpo);
  desenhar();
}

async function formBem(b, membros) {
  const v = await formModal(b ? 'Editar bem' : 'Cadastrar bem', [
    { name: 'nome', label: 'Nome', required: true, placeholder: 'ex.: Caixa de som JBL' },
    { name: 'plaqueta', label: 'Nº de patrimônio / plaqueta' }, { name: 'categoria', label: 'Categoria', placeholder: 'Som, esporte, móveis, informática…' },
    { name: 'descricao', label: 'Descrição', type: 'textarea' }, { name: 'numero_serie', label: 'Número de série' },
    { name: 'valor', label: 'Valor de aquisição (R$)', type: 'money' }, { name: 'data_aquisicao', label: 'Data da compra', type: 'date' },
    { name: 'local', label: 'Onde fica', placeholder: 'Sala do grêmio, quadra, depósito…' },
    { name: 'responsavel', label: 'Responsável', type: 'select', options: membros.map(m => ({ value: m.id, label: m.nome })) },
    { name: 'estado', label: 'Estado', type: 'select', required: true, options: Object.entries(ESTADOS).filter(([k]) => k !== 'baixado').map(([value, [label]]) => ({ value, label })) },
    { name: 'foto', label: 'Foto (opcional)', type: 'file', accept: 'image/*' },
    { name: 'nota', label: 'Nota fiscal (opcional)', type: 'file', accept: 'image/*,application/pdf' },
    !b && pode('caixa') ? { name: 'lancar', label: 'Lançar a compra como saída no caixa', type: 'checkbox' } : null,
  ].filter(Boolean), b || { estado: 'bom', data_aquisicao: hoje() });
  if (!v) return null;
  try {
    const { foto, nota, lancar, ...dados } = v;
    if (foto) dados.foto_arquivo = (await enviarAnexo(foto, 'foto')).id;
    if (nota) dados.nota_arquivo = (await enviarAnexo(nota, 'nota fiscal')).id;
    if (b) return await q(sb.from('bens').update(dados).eq('id', b.id).select().single());
    const novo = await q(sb.from('bens').insert(dados).select().single());
    if (lancar && dados.valor > 0) {
      await q(sb.from('lancamentos').insert({ tipo: 'saida', valor: dados.valor, descricao: 'Patrimônio: ' + dados.nome, categoria: 'patrimonio', data: dados.data_aquisicao || hoje(), nota_arquivo: dados.nota_arquivo || null }));
    }
    toast('Bem cadastrado', 'ok');
    return novo;
  } catch (e) { erro(e); return null; }
}

async function ficha(el, id) {
  const [b, hist, oss, membros] = await Promise.all([
    q(sb.from('bens').select('*').eq('id', id).maybeSingle()),
    q(sb.from('bens_historico').select('*').eq('bem_id', id).order('em', { ascending: false })),
    q(sb.from('ordens_servico').select('id,numero,titulo,status,custo_final,created_at').eq('bem_id', id).order('created_at', { ascending: false })),
    membrosDaEscola(),
  ]);
  if (!b) return clear(el, empty('Bem não encontrado.'));
  const g = pode('patrimonio') && b.estado !== 'baixado';
  const foto = h('div');
  if (b.foto_arquivo) {
    q(sb.from('arquivos').select('*').eq('id', b.foto_arquivo).maybeSingle()).then(async a => {
      if (!a) return;
      const { signedUrl } = await q(sb.storage.from('arquivos').createSignedUrl(a.path, 600));
      clear(foto, h('img', { src: signedUrl, alt: b.nome, style: { width: '100%', maxHeight: '260px', objectFit: 'cover', borderRadius: '12px', marginBottom: '.6rem' } }));
    }).catch(() => {});
  }
  const transferir = async () => {
    const v = await formModal('Transferir', [
      { name: 'local', label: 'Novo local' },
      { name: 'responsavel', label: 'Novo responsável', type: 'select', options: membros.map(m => ({ value: m.id, label: m.nome })) },
    ], b);
    if (!v) return;
    try { await q(sb.from('bens').update(v).eq('id', id)); toast('Transferido', 'ok'); ficha(el, id); } catch (e) { erro(e); }
  };
  const baixa = async () => {
    const v = await formModal('Dar baixa no bem', [{ name: 'baixa_motivo', label: 'Motivo (quebrou sem conserto, doado, perdido…)', required: true }], {}, { okLabel: 'Dar baixa' });
    if (!v) return;
    try { await q(sb.from('bens').update({ estado: 'baixado', baixa_motivo: v.baixa_motivo }).eq('id', id)); ficha(el, id); } catch (e) { erro(e); }
  };
  clear(el,
    h('a', { href: '#/patrimonio', class: 'small' }, '‹ Patrimônio'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, b.nome), h('div', { class: 'small muted' }, b.plaqueta ? 'Plaqueta ' + b.plaqueta : '')), badge(...ESTADOS[b.estado])),
    h('div', { class: 'row', style: { marginBottom: '.8rem' } },
      g ? [btn('Editar', async () => { if (await formBem(b, membros)) ficha(el, id); }, 'sm', 'edit'), btn('Transferir', transferir, 'sm', 'share')] : null,
      b.estado !== 'baixado' ? btn('Abrir O.S. de manutenção', () => { location.hash = '#/os/nova/patrimonio/' + id; }, 'sm primary', 'gear') : null,
      g ? btn('Dar baixa', baixa, 'sm ghost', 'trash') : null,
      b.nota_arquivo ? btn('Nota fiscal', () => q(sb.from('arquivos').select('*').eq('id', b.nota_arquivo).single()).then(abrirArquivo).catch(erro), 'sm', 'file') : null),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, foto,
        h('table', { class: 'tbl' }, h('tbody', {}, [
          ['Categoria', b.categoria], ['Descrição', b.descricao], ['Nº de série', b.numero_serie], ['Valor', b.valor ? money(b.valor) : null],
          ['Compra', b.data_aquisicao ? dt(b.data_aquisicao) : null], ['Local', b.local], ['Responsável', b.responsavel ? nomeMembro(membros, b.responsavel) : null],
          b.estado === 'baixado' ? ['Baixa', `${dt(b.baixado_em)} — ${b.baixa_motivo || ''}`] : null,
        ].filter(x => x && x[1]).map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v)))))),
      h('div', {},
        h('div', { class: 'card' }, h('h2', {}, 'Manutenções (O.S.)'), oss.length ? h('ul', { class: 'list' }, oss.map(o => h('li', { class: 'click', onclick: () => { location.hash = '#/os/' + o.id; } },
          h('div', { class: 'grow' }, h('div', { class: 't' }, `#${o.numero} ${o.titulo}`), h('div', { class: 's' }, dt(o.created_at) + (o.custo_final ? ' · ' + money(o.custo_final) : ''))), badge(o.status)))) : empty('Nenhuma O.S. para este bem.', 'gear')),
        h('div', { class: 'card' }, h('h2', {}, 'Histórico'), h('ul', { class: 'list' }, hist.map(x => h('li', {},
          h('div', { class: 'grow' }, h('div', { class: 't' }, x.tipo), h('div', { class: 's' }, `${x.descricao || ''}${x.custo ? ' · ' + money(x.custo) : ''}`), h('div', { class: 's' }, `${dt(x.em, true)} · ${nomeMembro(membros, x.por)}`)))))))));
}

function inventario(bens, membros) {
  const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const ativos = bens.filter(b => b.estado !== 'baixado');
  const total = ativos.reduce((s, b) => s + Number(b.valor || 0), 0);
  const w = window.open('', '_blank');
  w.document.write(`<html><head><title>Inventário de patrimônio</title><style>body{font-family:sans-serif;max-width:900px;margin:24px auto;padding:0 16px;font-size:13px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:5px;text-align:left}.n{text-align:right}</style></head><body>
  <h2>${esc(S.escola.nome)} — Grêmio Estudantil</h2><h3>Relatório de inventário de patrimônio — ${new Date().toLocaleDateString('pt-BR')}</h3>
  <p>${ativos.length} bens ativos · valor total ${money(total)} · ${bens.length - ativos.length} baixado(s)</p>
  <table><tr><th>Plaqueta</th><th>Bem</th><th>Categoria</th><th>Local</th><th>Responsável</th><th>Estado</th><th class="n">Valor</th></tr>
  ${bens.map(b => `<tr><td>${esc(b.plaqueta || '')}</td><td>${esc(b.nome)}</td><td>${esc(b.categoria || '')}</td><td>${esc(b.local || '')}</td><td>${esc(b.responsavel ? nomeMembro(membros, b.responsavel) : '')}</td><td>${esc(ESTADOS[b.estado][0])}</td><td class="n">${b.valor ? money(b.valor) : ''}</td></tr>`).join('')}
  </table><p style="margin-top:50px">______________________________<br>Tesoureiro(a)-Geral</p><p>______________________________<br>Presidente</p>
  <script>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
}
