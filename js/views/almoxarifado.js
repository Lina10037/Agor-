import { h, clear, dt, num, money, empty, erro, toast, formModal, modal, btn, icon, badge, tabs, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarArquivo, minhaSalaId, urlAssinadaPorId } from '../lib/files.js';
import { novaCompra } from './compras.js';

export default async function (el, args) {
  if (args?.[0] === 'item' && args[1]) return ficha(el, args[1]);
  const corpo = h('div');
  const abrir = k => ({ itens, ferramentas, emprestimos, movimentos }[k])(corpo).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Almoxarifado')),
    tabs([['itens', 'Itens e estoque'], ['ferramentas', 'Controle de ferramentas'], ['emprestimos', 'Empréstimos'], ['movimentos', 'Movimentações']], 'itens', abrir), corpo);
  await abrir('itens');
}

export const CATEGORIAS = {
  material: ['Material (papel, tinta, cartolina…)', 'Material'], materia_prima: ['Matéria-prima (tecido, madeira, isopor…)', 'Matéria-prima'],
  ferramenta: ['Ferramenta (martelo, furadeira, tesoura…)', 'Ferramenta'], patrimonio: ['Equipamento emprestável (bola, jogo, som…)', 'Equipamento'],
  consumo: ['Consumo geral', 'Consumo'],
};
const EMPRESTAVEL = ['ferramenta', 'patrimonio'];

const CAMPOS_ITEM = [
  { name: 'nome', label: 'Nome', required: true },
  { name: 'codigo', label: 'Código interno (opcional)' },
  { name: 'categoria', label: 'Tipo', type: 'select', required: true, options: Object.entries(CATEGORIAS).map(([value, [label]]) => ({ value, label })) },
  { name: 'descricao', label: 'Descrição / especificação', type: 'textarea' },
  { name: 'marca', label: 'Marca principal' }, { name: 'modelo', label: 'Modelo / referência' },
  { name: 'unidade', label: 'Unidade de estoque (a menor que você conta)', placeholder: 'un, folha, m, kg…' },
  { name: 'conv', label: 'Outras unidades (como é comprado ou baixado)', placeholder: 'ex.: saco=50; caixa=100', help: 'Quanto cada uma vale na unidade de estoque. Ex.: comprado em saco com 50 unidades → saco=50.' },
  { name: 'unidade_baixa', label: 'Unidade padrão para baixa (requisição)', placeholder: 'igual à de estoque se vazio' },
  { name: 'unidade_compra', label: 'Unidade padrão de compra', placeholder: 'ex.: saco' },
  { name: 'minimo', label: 'Estoque mínimo (avisa quando chegar nele)', type: 'number', step: '0.01' },
  { name: 'local', label: 'Onde fica guardado' },
  { name: 'estado', label: 'Estado', type: 'select', required: true, options: [{ value: 'bom', label: 'Bom' }, { value: 'gasto', label: 'Gasto' }, { value: 'quebrado', label: 'Quebrado' }] },
  { name: 'exige_os', label: 'Só sai com ordem de serviço (exige O.S. para dar baixa)', type: 'checkbox' },
  { name: 'ativo', label: 'Item ativo', type: 'checkbox' },
  { name: 'foto', label: 'Foto (opcional)', type: 'file', accept: 'image/*' },
];
const convTexto = c => (c || []).map(x => `${x.unidade}=${x.fator}`).join('; ');
function lerConv(t) {
  return (t || '').split(/[;,\n]/).map(x => x.trim()).filter(Boolean).map(x => {
    const [u, f] = x.split('=').map(y => y.trim());
    if (!u || !(Number(String(f).replace(',', '.')) > 0)) throw new Error(`Unidade inválida: "${x}". Use o formato saco=50`);
    return { unidade: u, fator: Number(String(f).replace(',', '.')) };
  });
}

export async function editarItem(it, depois) {
  const v = await formModal(it ? 'Editar material' : 'Novo material', it ? CAMPOS_ITEM : [...CAMPOS_ITEM, { name: 'quantidade', label: 'Quantidade inicial', type: 'number', step: '0.01', value: 0 }],
    it ? { ...it, conv: convTexto(it.conversoes) } : { categoria: 'material', estado: 'bom', unidade: 'un', ativo: true }, { wide: true });
  if (!v) return;
  try {
    v.unidade = v.unidade || 'un'; v.minimo = v.minimo || 0;
    v.conversoes = lerConv(v.conv); delete v.conv;
    const uns = [v.unidade, ...v.conversoes.map(c => c.unidade)];
    for (const k of ['unidade_baixa', 'unidade_compra']) if (v[k] && !uns.includes(v[k])) throw new Error(`"${v[k]}" não está entre as unidades do material (${uns.join(', ')})`);
    if (v.foto) v.foto_arquivo = (await enviarArquivo(v.foto, await minhaSalaId(), { categoria: 'foto de material' })).id;
    delete v.foto;
    if (it) await q(sb.from('itens').update(v).eq('id', it.id));
    else {
      const qtd = v.quantidade || 0; delete v.quantidade;
      const novo = await q(sb.from('itens').insert(v).select().single());
      if (qtd > 0) await q(sb.from('movimentos').insert({ item_id: novo.id, tipo: 'entrada', quantidade: qtd, motivo: 'Cadastro inicial' }));
    }
    depois?.();
  } catch (e) { erro(e); }
}

async function itens(el, cat = '') {
  const [todos, emp] = await Promise.all([
    q(sb.from('itens').select('*').order('nome')),
    q(sb.from('emprestimos').select('item_id,quantidade').is('devolvido_em', null)),
  ]);
  const lista = cat ? todos.filter(i => i.categoria === cat) : todos;
  const fora = {};
  emp.forEach(e => { fora[e.item_id] = (fora[e.item_id] || 0) + Number(e.quantidade); });
  const gerir = pode('almoxarifado');
  const editar = it => editarItem(it, () => itens(el, cat));
  const comprarMinimo = async () => {
    const lista = await rpc('itens_para_comprar');
    if (!lista.length) return toast('Nenhum material abaixo do mínimo.', 'ok');
    novaCompra({ titulo: 'Reposição de estoque', destino: 'material', justificativa: 'Materiais abaixo do estoque mínimo.',
      itens: lista.map(i => ({ item_id: i.item_id, descricao: i.nome, qtd: Math.max(1, Number(i.minimo) * 2 - Number(i.quantidade)), unidade: i.ultima_unidade || i.unidade, valor: i.ultimo_valor || '', fornecedor_nome: i.ultimo_fornecedor_nome || '' })) });
  };
  const mover = async it => {
    const v = await formModal(`Movimentar: ${it.nome}`, [
      { name: 'tipo', label: 'Tipo', type: 'select', required: true, options: [{ value: 'entrada', label: 'Entrada (chegou)' }, { value: 'saida', label: 'Saída (usou/gastou)' }, { value: 'ajuste', label: 'Ajuste (contagem real)' }] },
      { name: 'quantidade', label: 'Quantidade', type: 'number', step: '0.01', required: true, min: 0 },
      { name: 'motivo', label: 'Motivo' },
    ], { tipo: 'entrada' });
    if (!v) return;
    try { await q(sb.from('movimentos').insert({ ...v, item_id: it.id })); toast('Estoque atualizado', 'ok'); itens(el); } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'row', style: { marginBottom: '.8rem' } },
      gerir ? btn('Novo material', () => editar(null), 'primary', 'plus') : h('span', { class: 'small muted' }, 'Para retirar algo, faça um pedido de material em Requisições.'),
      gerir || pode('caixa') ? btn('Comprar o que está abaixo do mínimo', comprarMinimo, '', 'cart') : null,
      h('select', { style: { width: 'auto' }, onchange: e => itens(el, e.target.value) }, h('option', { value: '' }, 'Todas as categorias'),
        Object.entries(CATEGORIAS).map(([k, [, l]]) => h('option', { value: k, selected: k === cat }, l)))),
    h('div', { class: 'card' }, table([
      { label: 'Item', render: i => h('div', {}, h('div', { style: { fontWeight: 600 } }, i.nome, i.ativo === false ? ' (inativo)' : ''), h('div', { class: 'small muted' }, [CATEGORIAS[i.categoria]?.[1] || i.categoria, i.marca, i.local, i.exige_os ? 'exige O.S.' : null].filter(Boolean).join(' · '))) },
      { label: 'Disponível', num: true, render: i => {
        const disp = Number(i.quantidade) - (fora[i.id] || 0);
        return h('div', {}, badge(`${num(disp)} ${i.unidade}`, Number(i.minimo) > 0 && Number(i.quantidade) <= Number(i.minimo) ? 'bad' : 'ok'),
          fora[i.id] ? h('div', { class: 'small muted' }, `${num(fora[i.id])} emprestado(s)`) : null);
      } },
      { label: 'Estado', render: i => badge(i.estado, i.estado === 'bom' ? '' : i.estado === 'gasto' ? 'warn' : 'bad') },
      gerir ? { label: '', render: i => h('div', { class: 'row' },
        h('button', { class: 'btn sm', onclick: e => { e.stopPropagation(); mover(i); } }, '±'),
        h('button', { class: 'btn sm ghost', onclick: e => { e.stopPropagation(); editar(i); } }, icon('edit'))) } : null,
    ].filter(Boolean), lista, i => { location.hash = '#/almoxarifado/item/' + i.id; })));
}

async function emprestimos(el) {
  const [lista, itensP] = await Promise.all([
    q(sb.from('emprestimos').select('*, itens(nome,unidade)').order('devolvido_em', { nullsFirst: true }).order('created_at', { ascending: false }).limit(150)),
    q(sb.from('itens').select('id,nome,quantidade').in('categoria', EMPRESTAVEL).order('nome')),
  ]);
  const membros = await membrosDaEscola();
  const gerir = pode('almoxarifado');
  const agora = new Date().toISOString();
  const novo = async () => {
    if (!itensP.length) return toast('Cadastre ferramentas ou equipamentos emprestáveis primeiro.', 'bad');
    const fim = new Date(); fim.setHours(fim.getHours() + 1);
    const v = await formModal('Novo empréstimo', [
      { name: 'item_id', label: 'Item', type: 'select', required: true, options: itensP.map(i => ({ value: i.id, label: i.nome })) },
      { name: 'quantidade', label: 'Quantidade', type: 'number', value: 1, required: true, min: 1 },
      { name: 'membro_id', label: 'Quem pegou (membro do grêmio)', type: 'select', options: membros.map(m => ({ value: m.id, label: m.nome })) },
      { name: 'quem', label: 'Ou nome de quem pegou (aluno, professor…)' }, { name: 'turma', label: 'Turma' },
      { name: 'prazo', label: 'Devolver até', type: 'datetime-local', value: fim.toISOString() },
    ]);
    if (!v) return;
    if (!v.membro_id && !v.quem) return toast('Informe quem pegou.', 'bad');
    v.quem = v.quem || nomeMembro(membros, v.membro_id);
    try { await q(sb.from('emprestimos').insert(v)); toast('Empréstimo registrado', 'ok'); emprestimos(el); } catch (e) { erro(e); }
  };
  clear(el,
    gerir ? h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Emprestar', novo, 'primary', 'plus')) : null,
    h('div', { class: 'card' }, lista.length ? h('ul', { class: 'list' }, lista.map(e => h('li', {},
      h('div', { class: 'grow' }, h('div', { class: 't' }, `${num(e.quantidade)}× ${e.itens?.nome}`),
        h('div', { class: 's' }, `${e.quem}${e.turma ? ' (' + e.turma + ')' : ''} · saiu ${dt(e.created_at, true)}${e.prazo ? ' · até ' + dt(e.prazo, true) : ''}`)),
      e.devolvido_em ? h('div', { style: { textAlign: 'right' } }, badge('devolvido ' + dt(e.devolvido_em), 'ok'),
        h('div', { class: 'small muted' }, `por ${e.devolvido_por || e.quem}${e.recebido_por ? ' · recebido por ' + nomeMembro(membros, e.recebido_por) : ''}${e.estado_devolucao ? ' · ' + e.estado_devolucao : ''}`))
        : [e.prazo && e.prazo < agora ? badge('atrasado', 'bad') : badge('emprestado', 'warn'),
          gerir ? h('button', { class: 'btn sm ok', onclick: async () => {
            const v = await formModal('Registrar devolução', [
              { name: 'devolvido_por', label: 'Quem devolveu', required: true, value: e.quem },
              { name: 'estado_devolucao', label: 'Como voltou', type: 'select', required: true, options: ['Em bom estado', 'Com defeito', 'Faltando peças', 'Quebrado'].map(x => ({ value: x, label: x })) },
            ], {}, { okLabel: 'Confirmar devolução' });
            if (!v) return;
            try { await q(sb.from('emprestimos').update({ ...v, devolvido_em: new Date().toISOString(), recebido_por: S.user.id }).eq('id', e.id));
              if (v.estado_devolucao !== 'Em bom estado') toast('Devolvido com problema — abra uma O.S. de manutenção se precisar.', 'bad');
              emprestimos(el); } catch (er) { erro(er); }
          } }, 'Devolvido') : null]))) : empty('Nenhum empréstimo registrado.', 'box')));
}

async function movimentos(el) {
  const [lista, membros, reqs] = await Promise.all([
    q(sb.from('movimentos').select('*, itens(nome,unidade)').order('created_at', { ascending: false }).limit(150)),
    membrosDaEscola(),
    q(sb.from('requisicoes').select('id,numero,solicitante').limit(500)),
  ]);
  const req = id => reqs.find(r => r.id === id);
  clear(el, h('div', { class: 'card' }, table([
    { label: 'Quando', render: m => dt(m.created_at, true) },
    { label: 'Item', render: m => m.itens?.nome },
    { label: 'Tipo', render: m => badge(m.tipo, m.tipo === 'entrada' ? 'ok' : m.tipo === 'saida' ? 'warn' : '') },
    { label: 'Qtd', num: true, render: m => `${num(m.quantidade)} ${m.itens?.unidade || ''}` },
    { label: 'Motivo', render: m => m.motivo || '—' },
    { label: 'Quem pediu', render: m => m.requisicao_id && req(m.requisicao_id) ? nomeMembro(membros, req(m.requisicao_id).solicitante) : '—' },
    { label: 'Registrado por', render: m => nomeMembro(membros, m.por) },
  ], lista)));
}

// ---------- controle de ferramentas: tudo que sai num controle volta junto ----------
async function ferramentas(el, filtro = 'em_uso') {
  const [lista, tools, membros, setores] = await Promise.all([
    q(sb.from('controles_ferramentas').select('*').order('numero', { ascending: false }).limit(300)),
    q(sb.from('itens').select('id,nome,quantidade,unidade,estado').eq('categoria', 'ferramenta').order('nome')),
    membrosDaEscola(), rpc('setores_da_escola')]);
  const g = pode('ferramentas') || pode('almoxarifado');
  const emUso = {};
  lista.filter(c => c.status === 'em_uso').forEach(c => c.itens.forEach(i => { emUso[i.item_id] = (emUso[i.item_id] || 0) + Number(i.qtd || 1); }));
  const entregar = async () => {
    if (!tools.length) return toast('Cadastre itens do tipo "Ferramenta" na aba Itens e estoque.', 'bad');
    const membroSel = h('select', {}, h('option', { value: '' }, '— pessoa de fora (digite o nome) —'), membros.map(m => h('option', { value: m.id }, m.nome)));
    const nome = h('input', { placeholder: 'Nome de quem leva (se não for membro)' });
    const setor = h('select', {}, h('option', { value: '' }, '—'), setores.map(x => h('option', { value: x.setor, selected: x.setor === S.cargo?.setor }, x.nome)));
    const linhas = h('div', { class: 'stack' });
    const add = () => {
      const ln = h('div', { class: 'row', 'data-l': '1' },
        h('select', { class: 'grow' }, tools.map(t => h('option', { value: t.id }, `${t.nome} (livres: ${num(Number(t.quantidade) - (emUso[t.id] || 0))})`))),
        h('input', { type: 'number', min: 1, step: 1, value: 1, style: { width: '80px' } }),
        h('button', { class: 'btn sm ghost', type: 'button', onclick: () => ln.remove() }, '×'));
      linhas.append(ln);
    };
    add();
    const conserto = h('input', { type: 'checkbox' });
    const obs = h('textarea', { style: { minHeight: '70px' } });
    const ok = await modal('Entregar ferramentas', h('div', {},
      h('div', { class: 'grid c2' }, h('label', { class: 'f' }, h('span', {}, 'Funcionário / membro'), membroSel), h('label', { class: 'f' }, h('span', {}, 'Ou nome'), nome)),
      h('label', { class: 'f' }, h('span', {}, 'Setor'), setor),
      h('div', { class: 'small muted' }, 'Ferramentas'), linhas, h('button', { class: 'btn sm', type: 'button', style: { margin: '.5rem 0 1rem' }, onclick: add }, '+ ferramenta'),
      h('label', { class: 'chk' }, conserto, 'Saiu para conserto'),
      h('label', { class: 'f' }, h('span', {}, 'Observação'), obs),
      h('p', { class: 'small', style: { fontWeight: 700 } }, 'Todas as ferramentas entregues neste controle deverão ser devolvidas juntas.')),
      { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Gravar entrega', cls: 'primary', value: true }] });
    if (!ok) return;
    const itensSel = [...linhas.querySelectorAll('[data-l]')].map(ln => { const id = ln.querySelector('select').value; return { item_id: id, nome: tools.find(t => t.id === id)?.nome, qtd: Number(ln.querySelector('input').value || 1) }; });
    const pessoa = membroSel.value ? nomeMembro(membros, membroSel.value) : nome.value.trim();
    if (!pessoa) return toast('Informe quem está levando.', 'bad');
    if (!itensSel.length) return toast('Escolha pelo menos uma ferramenta.', 'bad');
    try {
      const c = await q(sb.from('controles_ferramentas').insert({ membro_id: membroSel.value || null, pessoa_nome: pessoa, setor: setor.value || null, itens: itensSel, conserto: conserto.checked, obs_entrega: obs.value || null }).select().single());
      toast(`Controle nº ${c.numero} gravado`, 'ok'); ferramentas(el, filtro);
    } catch (e) { erro(e); }
  };
  const devolver = async c => {
    const v = await formModal(`Retorno do controle nº ${c.numero}`, [
      { name: 'estado', label: 'Ferramentas voltaram', type: 'select', required: true, options: [{ value: 'bom', label: 'Em bom estado' }, { value: 'danificada', label: 'Danificada' }] },
      { name: 'obs', label: 'Observação', type: 'textarea' },
    ], { estado: 'bom' }, { okLabel: 'Gravar retorno' });
    if (!v) return;
    try {
      await rpc('devolver_ferramentas', { p_id: c.id, p_estado: v.estado, p_obs: v.obs });
      if (v.estado === 'danificada') toast('Retorno gravado. Abra uma O.S. de manutenção para a ferramenta danificada.', 'bad'); else toast('Retorno gravado', 'ok');
      ferramentas(el, filtro);
    } catch (e) { erro(e); }
  };
  const busca = h('input', { type: 'number', placeholder: 'Nº do controle', style: { maxWidth: '150px' }, onkeydown: e => { if (e.key === 'Enter') { const c = lista.find(x => x.numero === Number(e.target.value)); if (c) ver(c); else toast('Controle não encontrado', 'bad'); } } });
  const ver = c => modal(`Controle de ferramentas nº ${c.numero}`, h('table', { class: 'tbl' }, h('tbody', {},
    [['Funcionário', c.pessoa_nome], ['Setor', SETORES[c.setor] || c.setor || '—'], ['Ferramentas', c.itens.map(i => `${i.qtd}× ${i.nome}`).join(', ')],
      ['Entrega', `${dt(c.entrega_em, true)} · almoxarife ${nomeMembro(membros, c.entregue_por)}${c.conserto ? ' · saiu para conserto' : ''}`], ['Obs. entrega', c.obs_entrega || '—'],
      ['Retorno', c.retorno_em ? `${dt(c.retorno_em, true)} · almoxarife ${nomeMembro(membros, c.recebido_por)}` : 'ainda em uso'],
      ['Estado no retorno', c.estado_retorno === 'danificada' ? 'Danificada' : c.estado_retorno === 'bom' ? 'Em bom estado' : '—'], ['Obs. retorno', c.obs_retorno || '—']]
      .map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v))))), { actions: [{ label: 'Fechar', value: true }] });
  const mostrar = filtro === 'todos' ? lista : lista.filter(c => c.status === filtro);
  clear(el,
    h('div', { class: 'row', style: { marginBottom: '.8rem' } }, g ? btn('Entregar ferramentas', entregar, 'primary', 'plus') : null, busca,
      h('select', { style: { width: 'auto' }, onchange: e => ferramentas(el, e.target.value) }, [['em_uso', 'Em uso'], ['devolvido', 'Devolvidos'], ['todos', 'Todos']].map(([k, l]) => h('option', { value: k, selected: k === filtro }, l)))),
    h('div', { class: 'card' }, table([
      { label: 'Nº', render: c => h('b', {}, String(c.numero)) },
      { label: 'Com quem', render: c => h('div', {}, c.pessoa_nome, h('div', { class: 'small muted' }, SETORES[c.setor] || '')) },
      { label: 'Ferramentas', render: c => c.itens.map(i => `${i.qtd}× ${i.nome}`).join(', ') },
      { label: 'Entrega', render: c => dt(c.entrega_em, true) + (c.conserto ? ' · conserto' : '') },
      { label: '', render: c => c.status === 'em_uso' ? (g ? btn('Retorno', ev => { ev.stopPropagation(); devolver(c); }, 'sm ok') : badge('em uso', 'warn'))
        : badge(c.estado_retorno === 'danificada' ? 'voltou danificada' : 'devolvido', c.estado_retorno === 'danificada' ? 'bad' : 'ok') },
    ], mostrar, ver)));
}

// ---------- ficha completa do material: dados, lotes (preço de cada compra), fornecedores, compras e uso ----------
async function ficha(el, id) {
  const [it, lotes, precos, compras, movs, membros, reqs] = await Promise.all([
    q(sb.from('itens').select('*').eq('id', id).maybeSingle()),
    q(sb.from('lotes').select('*, fornecedores(nome)').eq('item_id', id).order('entrada_em', { ascending: false }).limit(50)),
    q(sb.from('precos_fornecedor').select('*, fornecedores(nome)').eq('item_id', id).order('valor')),
    q(sb.from('compra_itens').select('*, pedidos_compra(fornecedor_id,fornecedor_nome,data_compra,numero_pedido,status,requisicao_id)').eq('item_id', id).order('created_at', { ascending: false }).limit(30)),
    q(sb.from('movimentos').select('*').eq('item_id', id).order('created_at', { ascending: false }).limit(40)),
    membrosDaEscola(),
    q(sb.from('requisicoes').select('id,numero,solicitante,setor,os_id').eq('tipo', 'material').order('created_at', { ascending: false }).limit(300))]);
  if (!it) return clear(el, empty('Material não encontrado.'));
  const ativos = lotes.filter(l => Number(l.saldo) > 0);
  const valorEstoque = ativos.reduce((s, l) => s + Number(l.saldo) * Number(l.valor_unit), 0);
  const semLote = Number(it.quantidade) - ativos.reduce((s, l) => s + Number(l.saldo), 0);
  const req = rid => reqs.find(r => r.id === rid);
  const foto = h('div');
  if (it.foto_arquivo) urlAssinadaPorId(it.foto_arquivo).then(u => { if (u) clear(foto, h('img', { src: u, alt: '', style: { maxWidth: '100%', maxHeight: '180px', borderRadius: '10px' } })); }).catch(() => {});
  const lin = (k, v) => v ? h('tr', {}, h('th', {}, k), h('td', {}, v)) : null;
  const gerir = pode('almoxarifado');
  clear(el,
    h('a', { href: '#/almoxarifado', class: 'small' }, '‹ Almoxarifado'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, it.nome), h('div', { class: 'small muted' }, [CATEGORIAS[it.categoria]?.[1], it.codigo ? 'cód. ' + it.codigo : null, it.exige_os ? 'exige O.S. para baixa' : null].filter(Boolean).join(' · '))),
      h('div', { class: 'row' }, gerir ? btn('Editar', () => editarItem(it, () => ficha(el, id)), '', 'edit') : null,
        btn('Pedir compra', () => novaCompra({ titulo: 'Compra de ' + it.nome, destino: it.categoria === 'consumo' ? 'material' : it.categoria, itens: [{ item_id: it.id, descricao: it.nome, qtd: 1, unidade: it.unidade_compra || it.unidade, marca: it.marca }] }), 'primary', 'cart'))),
    h('div', { class: 'grid stats' },
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, `${num(it.quantidade)} ${it.unidade}`), h('div', { class: 'l' }, 'Em estoque')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, money(valorEstoque)), h('div', { class: 'l' }, 'Valor do estoque (pelos lotes)')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, String(ativos.length)), h('div', { class: 'l' }, 'Lotes ativos')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, num(it.minimo)), h('div', { class: 'l' }, 'Estoque mínimo'))),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('h2', {}, 'Dados do material'), foto, h('table', { class: 'tbl' }, h('tbody', {},
        lin('Descrição', it.descricao), lin('Marca', it.marca), lin('Modelo', it.modelo), lin('Unidade de estoque', it.unidade),
        lin('Outras unidades', (it.conversoes || []).map(c => `1 ${c.unidade} = ${num(c.fator)} ${it.unidade}`).join(' · ') || null),
        lin('Baixa padrão', it.unidade_baixa || it.unidade), lin('Compra padrão', it.unidade_compra), lin('Local', it.local), lin('Estado', it.estado),
        lin('Situação', it.ativo === false ? 'Inativo' : 'Ativo')))),
      h('div', { class: 'card' }, h('h2', {}, 'Estoque por lote'),
        h('p', { class: 'small muted' }, 'Cada compra vira um lote com o preço pago. Comprar de novo com outro preço não muda o preço do estoque antigo.'),
        ativos.length || semLote > 0 ? table([
          { label: 'Entrada', render: l => dt(l.entrada_em) }, { label: 'Fornecedor', render: l => l.fornecedores?.nome || l.origem || '—' },
          { label: 'Marca', render: l => l.marca || '—' }, { label: 'Preço', num: true, render: l => money(l.valor_unit) + '/' + it.unidade },
          { label: 'Saldo', num: true, render: l => num(l.saldo) }],
        [...ativos, ...(semLote > 0 ? [{ entrada_em: null, origem: 'Sem lote (cadastro/ajuste)', valor_unit: 0, saldo: semLote }] : [])]) : empty('Sem estoque.', 'box'))),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('h2', {}, 'Preço por fornecedor'), precos.length ? table([
        { label: 'Fornecedor', render: p => p.fornecedores?.nome }, { label: 'Preço', num: true, render: p => `${money(p.valor)}/${p.unidade || it.unidade}` }, { label: 'Atualizado', render: p => dt(p.atualizado_em) }],
      precos, p => { location.hash = '#/fornecedores/' + p.fornecedor_id; }) : empty('Ainda não foi comprado.', 'money')),
      h('div', { class: 'card' }, h('h2', {}, 'Compras recentes'), compras.length ? table([
        { label: 'Data', render: c => dt(c.pedidos_compra?.data_compra) }, { label: 'Fornecedor', render: c => c.pedidos_compra?.fornecedor_nome },
        { label: 'Qtd', num: true, render: c => `${num(c.qtd)} ${c.unidade || ''}` }, { label: 'Preço', num: true, render: c => money(c.valor_unit) },
        { label: '', render: c => c.pedidos_compra?.status === 'cancelado' ? badge('cancelado') : '' }],
      compras, c => { location.hash = '#/requisicoes/' + c.requisicao_id; }) : empty('Sem compras registradas.', 'cart'))),
    h('div', { class: 'card' }, h('h2', {}, 'Movimentações e uso recente'), table([
      { label: 'Quando', render: m => dt(m.created_at, true) }, { label: 'Tipo', render: m => badge(m.tipo, m.tipo === 'entrada' ? 'ok' : m.tipo === 'saida' ? 'warn' : '') },
      { label: 'Qtd', num: true, render: m => `${num(m.quantidade)} ${it.unidade}` }, { label: 'Custo', num: true, render: m => m.valor_unit ? money(m.valor_unit * m.quantidade) : '—' },
      { label: 'Motivo', render: m => m.motivo || '—' },
      { label: 'Quem pediu', render: m => m.requisicao_id && req(m.requisicao_id) ? `${nomeMembro(membros, req(m.requisicao_id).solicitante)} · ${SETORES[req(m.requisicao_id).setor] || ''}` : nomeMembro(membros, m.por) }],
    movs, m => { if (m.requisicao_id) location.hash = '#/requisicoes/' + m.requisicao_id; })));
}
