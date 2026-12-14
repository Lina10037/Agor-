import { h, clear, dt, money, empty, erro, toast, formModal, confirmar, btn, badge, tabs, table } from '../lib/ui.js';
import { sb, q, rpc, } from '../lib/supa.js';
import { S, pode, ehAdm, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarAnexo, urlArquivoPorId } from '../lib/files.js';

// Ordens de serviço: manutenção (espaço, ferramenta, patrimônio) e O.S. internas (tarefas/serviços)
const ST = { aberta: ['Aberta', 'warn'], em_andamento: ['Em andamento', 'brand'], concluida: ['Concluída', 'ok'], cancelada: ['Cancelada', ''] };
const PRI = { baixa: ['Baixa', ''], normal: ['Normal', ''], alta: ['Alta', 'warn'], urgente: ['Urgente', 'bad'] };
const ALVO = { espaco: 'Espaço', ferramenta: 'Ferramenta', patrimonio: 'Patrimônio', outro: 'Outro' };

export default async function render(el, args, aba = 'manutencao') {
  if (args?.[0] === 'nova') return nova(el, args[1] || 'manutencao', args[2] || null);
  if (args?.[0]) return detalhe(el, args[0]);
  const [lista, membros] = await Promise.all([
    q(sb.from('ordens_servico').select('*').order('created_at', { ascending: false }).limit(300)), membrosDaEscola()]);
  const abertas = t => lista.filter(o => o.tipo === t && ['aberta', 'em_andamento'].includes(o.status)).length;
  const mostrar = aba === 'minhas' ? lista.filter(o => o.responsavel === S.user.id && o.status !== 'concluida') : lista.filter(o => o.tipo === aba);
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Ordens de serviço'), h('div', { class: 'row' },
      btn('O.S. de manutenção', () => { location.hash = '#/os/nova/manutencao'; }, 'primary', 'gear'),
      btn('O.S. interna', () => { location.hash = '#/os/nova/interna'; }, '', 'task'))),
    h('p', { class: 'small muted' }, 'Manutenção: conserto de espaço, ferramenta ou patrimônio, com orçamento e custo final. Interna: tarefa ou serviço que um setor pede a outro. Toda O.S. só fecha informando quem fez o serviço e de qual setor.'),
    tabs([['manutencao', `Manutenção (${abertas('manutencao')})`], ['interna', `Internas (${abertas('interna')})`], ['minhas', 'Comigo']], aba, k => render(el, [], k)),
    h('div', { class: 'card' }, table([
      { label: 'O.S.', render: o => h('div', {}, h('div', { style: { fontWeight: 600 } }, `#${o.numero} ${o.titulo}`), h('div', { class: 'small muted' }, `${o.tipo === 'manutencao' ? ALVO[o.alvo] + (o.alvo_desc ? ' · ' + o.alvo_desc : '') : SETORES[o.setor] || ''} · ${dt(o.created_at)}`)) },
      { label: 'Responsável', render: o => o.responsavel ? nomeMembro(membros, o.responsavel) : '—' },
      { label: 'Prioridade', render: o => badge(...PRI[o.prioridade]) },
      { label: 'Situação', render: o => badge(...ST[o.status]) },
    ], mostrar, o => { location.hash = '#/os/' + o.id; })));
}

async function nova(el, tipo, bemId) {
  if (tipo === 'patrimonio') { tipo = 'manutencao'; }
  const [membros, bens, espacos, ferramentas] = await Promise.all([
    membrosDaEscola(),
    q(sb.from('bens').select('id,nome,plaqueta,local').neq('estado', 'baixado').order('nome')),
    q(sb.from('espacos').select('id,nome').eq('ativo', true).order('nome')),
    q(sb.from('itens').select('id,nome').in('categoria', ['ferramenta', 'patrimonio']).order('nome')),
  ]);
  const setores = await rpc('setores_da_escola');
  const base = [
    { name: 'titulo', label: 'Título', required: true, placeholder: tipo === 'manutencao' ? 'ex.: Trocar lâmpadas da sala do grêmio' : 'ex.: Arte do cartaz da gincana' },
    { name: 'descricao', label: tipo === 'manutencao' ? 'Problema encontrado' : 'O que precisa ser feito', type: 'textarea', required: true },
  ];
  const campos = tipo === 'manutencao' ? [
    { name: 'alvo', label: 'O que precisa de manutenção', type: 'select', required: true, options: Object.entries(ALVO).map(([value, label]) => ({ value, label })) },
    { name: 'bem_id', label: 'Patrimônio (se for patrimônio)', type: 'select', options: bens.map(b => ({ value: b.id, label: `${b.nome}${b.plaqueta ? ' (' + b.plaqueta + ')' : ''}` })) },
    { name: 'espaco_id', label: 'Espaço (se for espaço)', type: 'select', options: espacos.map(e => ({ value: e.id, label: e.nome })) },
    { name: 'item_id', label: 'Ferramenta (se for ferramenta)', type: 'select', options: ferramentas.map(f => ({ value: f.id, label: f.nome })) },
    { name: 'alvo_desc', label: 'Onde / detalhes do local' },
    ...base,
    { name: 'servico_previsto', label: 'O que será feito', type: 'textarea' },
    { name: 'orcamento', label: 'Orçamento previsto (R$)', type: 'money' },
  ] : [
    ...base,
    { name: 'setor', label: 'Setor que vai executar', type: 'select', required: true, options: setores.map(s => ({ value: s.setor, label: s.nome })) },
  ];
  campos.push(
    { name: 'responsavel', label: 'Responsável por executar', type: 'select', options: membros.map(m => ({ value: m.id, label: m.nome })) },
    { name: 'prioridade', label: 'Prioridade', type: 'select', required: true, options: Object.entries(PRI).map(([value, [label]]) => ({ value, label })) },
    { name: 'prazo', label: 'Prazo', type: 'date' },
    { name: 'anexo', label: 'Foto ou orçamento (opcional)', type: 'file', accept: 'image/*,application/pdf' });
  const v = await formModal(tipo === 'manutencao' ? 'Nova O.S. de manutenção' : 'Nova O.S. interna', campos,
    { alvo: bemId ? 'patrimonio' : 'outro', bem_id: bemId, prioridade: 'normal' }, { okLabel: 'Abrir O.S.', wide: true });
  if (!v) { location.hash = '#/os'; return; }
  try {
    const { anexo, ...dados } = v;
    if (anexo) dados.anexo = (await enviarAnexo(anexo, 'O.S.')).id;
    const o = await q(sb.from('ordens_servico').insert({ ...dados, tipo }).select().single());
    toast(`O.S. #${o.numero} aberta`, 'ok'); location.hash = '#/os/' + o.id;
  } catch (e) { erro(e); location.hash = '#/os'; }
}

async function detalhe(el, id) {
  const [o, membros] = await Promise.all([q(sb.from('ordens_servico').select('*, bens(nome,plaqueta), espacos(nome), itens(nome)').eq('id', id).maybeSingle()), membrosDaEscola()]);
  if (!o) return clear(el, empty('O.S. não encontrada.'));
  const setores = await rpc('setores_da_escola');
  const podeMexer = pode('manutencao') || o.responsavel === S.user.id || o.solicitante === S.user.id || ehAdm();
  const aberta = ['aberta', 'em_andamento'].includes(o.status);
  const concluir = async () => {
    const v = await formModal(`Fechar O.S. #${o.numero}`, [
      { name: 'realizado', label: 'O que foi feito', type: 'textarea', required: true },
      { name: 'custo', label: 'Quanto custou (R$)', type: 'money', value: o.orcamento || 0 },
      { name: 'membro', label: 'Quem fez (membro do grêmio)', type: 'select', options: membros.map(m => ({ value: m.id, label: m.nome })), value: o.responsavel },
      { name: 'nome', label: 'Ou nome de quem fez (pessoa/empresa de fora)' },
      { name: 'setor', label: 'Setor de quem fez', type: 'select', required: true, options: [...setores.map(s => ({ value: s.nome, label: s.nome })), { value: 'Externo', label: 'Externo (fora do grêmio)' }, { value: 'Escola', label: 'Funcionários da escola' }] },
      pode('caixa') ? { name: 'lancar', label: 'Lançar o custo como saída no caixa', type: 'checkbox' } : null,
    ].filter(Boolean), {}, { okLabel: 'Fechar O.S.' });
    if (!v) return;
    try {
      await rpc('concluir_os', { p_id: id, p_realizado: v.realizado, p_custo: v.custo || 0, p_executor_nome: v.nome, p_executor_membro: v.membro, p_executor_setor: v.setor, p_lancar: !!v.lancar });
      toast('O.S. concluída', 'ok'); detalhe(el, id);
    } catch (e) { erro(e); }
  };
  const alvo = o.bens ? `Patrimônio: ${o.bens.nome}${o.bens.plaqueta ? ' (' + o.bens.plaqueta + ')' : ''}` : o.espacos ? 'Espaço: ' + o.espacos.nome : o.itens ? 'Ferramenta: ' + o.itens.nome : ALVO[o.alvo];
  const linha = (k, v) => v ? h('tr', {}, h('th', {}, k), h('td', { style: { whiteSpace: 'pre-wrap' } }, v)) : null;
  clear(el,
    h('a', { href: '#/os', class: 'small' }, '‹ Ordens de serviço'),
    h('div', { class: 'head' }, h('h1', {}, `O.S. #${o.numero} — ${o.titulo}`), h('div', { class: 'row' }, badge(...PRI[o.prioridade]), badge(...ST[o.status]))),
    h('div', { class: 'row', style: { marginBottom: '.8rem' } },
      aberta && podeMexer && o.status === 'aberta' ? btn('Iniciar', async () => { await q(sb.from('ordens_servico').update({ status: 'em_andamento' }).eq('id', id)); detalhe(el, id); }, '', 'gear') : null,
      aberta && (pode('manutencao') || o.responsavel === S.user.id || ehAdm()) ? btn('Fechar O.S.', concluir, 'ok', 'check') : null,
      aberta && podeMexer ? btn('Cancelar', async () => { if (await confirmar('Cancelar esta O.S.?', 'Cancelar O.S.', 'bad')) { await q(sb.from('ordens_servico').update({ status: 'cancelada' }).eq('id', id)); detalhe(el, id); } }, 'ghost') : null,
      o.anexo ? btn('Anexo', () => urlArquivoPorId(o.anexo).catch(erro), '', 'file') : null),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('h2', {}, 'Abertura'), h('table', { class: 'tbl' }, h('tbody', {},
        linha('Tipo', o.tipo === 'manutencao' ? 'Manutenção' : 'Interna'), linha('Alvo', o.tipo === 'manutencao' ? alvo + (o.alvo_desc ? ' — ' + o.alvo_desc : '') : null),
        linha('Descrição', o.descricao), linha('Serviço previsto', o.servico_previsto), linha('Orçamento', o.orcamento ? money(o.orcamento) : null),
        linha('Setor', SETORES[o.setor] || o.setor), linha('Aberta por', `${nomeMembro(membros, o.solicitante)} em ${dt(o.created_at, true)}`),
        linha('Responsável', o.responsavel ? nomeMembro(membros, o.responsavel) : null), linha('Prazo', o.prazo ? dt(o.prazo) : null)))),
      h('div', { class: 'card' }, h('h2', {}, 'Fechamento'), o.status === 'concluida' ? h('table', { class: 'tbl' }, h('tbody', {},
        linha('O que foi feito', o.servico_realizado), linha('Custo', money(o.custo_final || 0)),
        linha('Quem fez', o.executor_nome), linha('Setor de quem fez', o.executor_setor), linha('Concluída em', dt(o.concluida_em, true)))) : empty('Ainda não foi fechada.', 'gear'))));
}
