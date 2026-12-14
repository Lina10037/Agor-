import { h, clear, dt, num, empty, erro, toast, formModal, btn, icon, badge, tabs, table } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S, pode, membrosDaEscola, nomeMembro } from '../lib/state.js';

export default async function (el) {
  const corpo = h('div');
  const abrir = k => ({ itens, emprestimos, movimentos }[k])(corpo).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Almoxarifado')),
    tabs([['itens', 'Itens'], ['emprestimos', 'Empréstimos'], ['movimentos', 'Movimentações']], 'itens', abrir), corpo);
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
  { name: 'categoria', label: 'Tipo', type: 'select', required: true, options: Object.entries(CATEGORIAS).map(([value, [label]]) => ({ value, label })) },
  { name: 'unidade', label: 'Unidade', placeholder: 'un, pacote, caixa, m…' },
  { name: 'minimo', label: 'Estoque mínimo (avisa quando chegar nele)', type: 'number', step: '0.01' },
  { name: 'local', label: 'Onde fica guardado' },
  { name: 'estado', label: 'Estado', type: 'select', required: true, options: [{ value: 'bom', label: 'Bom' }, { value: 'gasto', label: 'Gasto' }, { value: 'quebrado', label: 'Quebrado' }] },
];

async function itens(el, cat = '') {
  const [todos, emp] = await Promise.all([
    q(sb.from('itens').select('*').order('nome')),
    q(sb.from('emprestimos').select('item_id,quantidade').is('devolvido_em', null)),
  ]);
  const lista = cat ? todos.filter(i => i.categoria === cat) : todos;
  const fora = {};
  emp.forEach(e => { fora[e.item_id] = (fora[e.item_id] || 0) + Number(e.quantidade); });
  const gerir = pode('almoxarifado');
  const editar = async it => {
    const campos = it ? CAMPOS_ITEM : [...CAMPOS_ITEM, { name: 'quantidade', label: 'Quantidade inicial', type: 'number', step: '0.01', value: 0 }];
    const v = await formModal(it ? 'Editar item' : 'Novo item', campos, it || { categoria: 'material', estado: 'bom', unidade: 'un' });
    if (!v) return;
    v.unidade = v.unidade || 'un'; v.minimo = v.minimo || 0;
    try {
      if (it) await q(sb.from('itens').update(v).eq('id', it.id));
      else {
        const qtd = v.quantidade || 0; delete v.quantidade;
        const novo = await q(sb.from('itens').insert(v).select().single());
        if (qtd > 0) await q(sb.from('movimentos').insert({ item_id: novo.id, tipo: 'entrada', quantidade: qtd, motivo: 'Cadastro inicial' }));
      }
      itens(el);
    } catch (e) { erro(e); }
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
      gerir ? btn('Novo item', () => editar(null), 'primary', 'plus') : h('span', { class: 'small muted' }, 'Para retirar algo, faça um pedido de material em Requisições.'),
      h('select', { style: { width: 'auto' }, onchange: e => itens(el, e.target.value) }, h('option', { value: '' }, 'Todas as categorias'),
        Object.entries(CATEGORIAS).map(([k, [, l]]) => h('option', { value: k, selected: k === cat }, l)))),
    h('div', { class: 'card' }, table([
      { label: 'Item', render: i => h('div', {}, h('div', { style: { fontWeight: 600 } }, i.nome), h('div', { class: 'small muted' }, `${CATEGORIAS[i.categoria]?.[1] || i.categoria}${i.local ? ' · ' + i.local : ''}`)) },
      { label: 'Disponível', num: true, render: i => {
        const disp = Number(i.quantidade) - (fora[i.id] || 0);
        return h('div', {}, badge(`${num(disp)} ${i.unidade}`, Number(i.minimo) > 0 && Number(i.quantidade) <= Number(i.minimo) ? 'bad' : 'ok'),
          fora[i.id] ? h('div', { class: 'small muted' }, `${num(fora[i.id])} emprestado(s)`) : null);
      } },
      { label: 'Estado', render: i => badge(i.estado, i.estado === 'bom' ? '' : i.estado === 'gasto' ? 'warn' : 'bad') },
      gerir ? { label: '', render: i => h('div', { class: 'row' },
        h('button', { class: 'btn sm', onclick: () => mover(i) }, '±'),
        h('button', { class: 'btn sm ghost', onclick: () => editar(i) }, icon('edit'))) } : null,
    ].filter(Boolean), lista)));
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
