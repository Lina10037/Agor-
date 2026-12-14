import { h, clear, dt, money, num, empty, erro, toast, formModal, confirmar, btn, badge, tabs, table, hoje, toLocalInput } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, ehAdm, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarAnexo, urlArquivoPorId } from '../lib/files.js';

// Ordens de serviço: manutenção (espaço, ferramenta, patrimônio), internas e planos de manutenção preventiva.
// Toda O.S. tem número. Concluída ou cancelada só volta a ser editada/excluída depois de reaberta.
export const ST = {
  aberta: ['Aberta', 'warn'], aguardando_aprovacao: ['Aguardando aprovação', 'warn'], aprovada: ['Aprovada', 'brand'],
  em_andamento: ['Em execução', 'brand'], aguardando_material: ['Aguardando material', 'warn'],
  concluida: ['Concluída', 'ok'], cancelada: ['Cancelada', ''], reaberta: ['Reaberta', 'bad'],
};
const PRI = { baixa: ['Baixa', ''], normal: ['Normal', ''], alta: ['Alta', 'warn'], urgente: ['Urgente', 'bad'] };
const ALVO = { espaco: 'Espaço', ferramenta: 'Ferramenta', patrimonio: 'Patrimônio', outro: 'Outro' };
const ORIGEM = { solicitacao: 'Pedido de um setor', preventiva: 'Manutenção preventiva', inspecao: 'Inspeção / vistoria', quebra: 'Quebra ou acidente', denuncia: 'Aviso de aluno / ouvidoria', outro: 'Outro' };
const GRUPOS_DEFEITO = ['Elétrica', 'Hidráulica', 'Estrutura / alvenaria', 'Pintura', 'Mobiliário', 'Equipamento', 'Informática', 'Esporte', 'Limpeza', 'Segurança', 'Outro'];
const ATIVIDADE = { preventiva: 'Preventiva', corretiva: 'Corretiva', preditiva: 'Preditiva', limpeza: 'Limpeza', inspecao: 'Inspeção' };
const editavel = o => !['concluida', 'cancelada'].includes(o.status);
const totalItens = itens => itens.reduce((s, i) => s + Number(i.qtd || 0) * Number(i.valor || 0), 0);

export default async function render(el, args, aba = 'manutencao', filtroSt = 'abertas') {
  if (args?.[0] === 'nova') return formulario(el, null, args[1] === 'interna' ? 'interna' : 'manutencao', args[1] === 'patrimonio' ? args[2] : null);
  if (args?.[0] === 'planos') return planos(el);
  if (args?.[0] === 'cadastros') return cadastros(el);
  if (args?.[0]) return formulario(el, args[0]);
  const [lista, membros] = await Promise.all([
    q(sb.from('ordens_servico').select('id,numero,tipo,alvo,alvo_desc,titulo,status,prioridade,setor,responsavel,prazo,created_at,itens,deslocamento,desconto,execucao').order('numero', { ascending: false }).limit(500)),
    membrosDaEscola()]);
  const busca = h('input', { type: 'number', placeholder: 'Nº da O.S.', style: { maxWidth: '150px' } });
  const ir = async () => {
    const n = Number(busca.value); if (!n) return;
    const o = lista.find(x => x.numero === n) || await q(sb.from('ordens_servico').select('id').eq('numero', n).maybeSingle());
    if (o) location.hash = '#/os/' + o.id; else toast(`O.S. nº ${n} não encontrada`, 'bad');
  };
  busca.onkeydown = e => { if (e.key === 'Enter') ir(); };
  const abertasDe = t => lista.filter(o => o.tipo === t && editavel(o)).length;
  const deTipo = aba === 'minhas' ? lista.filter(o => o.responsavel === S.user.id) : lista.filter(o => o.tipo === aba);
  const mostrar = filtroSt === 'abertas' ? deTipo.filter(editavel) : filtroSt === 'todas' ? deTipo : deTipo.filter(o => o.status === filtroSt);
  const h0 = hoje();
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Ordens de serviço'), h('div', { class: 'row' },
      btn('O.S. de manutenção', () => { location.hash = '#/os/nova/manutencao'; }, 'primary', 'gear'),
      btn('O.S. interna', () => { location.hash = '#/os/nova/interna'; }, '', 'task'),
      btn('Preventiva', () => { location.hash = '#/os/planos'; }, '', 'cal'),
      btn('Cadastros', () => { location.hash = '#/os/cadastros'; }, '', 'db'))),
    h('div', { class: 'row', style: { marginBottom: '.8rem' } }, busca, btn('Localizar', ir, '', 'help'),
      h('select', { style: { width: 'auto' }, onchange: e => render(el, [], aba, e.target.value) },
        [['abertas', 'Em aberto'], ['todas', 'Todas'], ...Object.entries(ST).map(([k, [l]]) => [k, l])].map(([k, l]) => h('option', { value: k, selected: k === filtroSt }, l)))),
    tabs([['manutencao', `Manutenção (${abertasDe('manutencao')})`], ['interna', `Internas (${abertasDe('interna')})`], ['minhas', 'Comigo']], aba, k => render(el, [], k, filtroSt)),
    mostrar.length ? h('div', { class: 'card' }, table([
      { label: 'Nº', render: o => h('b', {}, String(o.numero)) },
      { label: 'O.S.', render: o => h('div', {}, h('div', { style: { fontWeight: 600 } }, o.titulo),
        h('div', { class: 'small muted' }, `${o.tipo === 'manutencao' ? ALVO[o.alvo] + (o.alvo_desc ? ' · ' + o.alvo_desc : '') : 'Interna · ' + (SETORES[o.setor] || '')} · ${o.execucao === 'externa' ? 'externa' : 'interna'} · ${dt(o.created_at)}`)) },
      { label: 'Responsável', render: o => o.responsavel ? nomeMembro(membros, o.responsavel) : '—' },
      { label: 'Total', num: true, render: o => money(totalItens(o.itens) + Number(o.deslocamento || 0) - Number(o.desconto || 0)) },
      { label: 'Situação', render: o => h('div', { class: 'row' }, badge(...PRI[o.prioridade]), badge(...ST[o.status]),
        o.prazo && o.prazo < h0 && editavel(o) ? badge('atrasada', 'bad') : null) },
    ], mostrar, o => { location.hash = '#/os/' + o.id; })) : empty('Nenhuma O.S. com esse filtro.', 'gear'));
}

// ---------- formulário completo (abrir, ver, editar) ----------
async function formulario(el, id, tipoNovo = 'manutencao', bemId = null) {
  const [o0, membros, bens, espacos, ferramentas, setores, hist, cat] = await Promise.all([
    id ? q(sb.from('ordens_servico').select('*').eq('id', id).maybeSingle()) : null,
    membrosDaEscola(),
    q(sb.from('bens').select('id,nome,plaqueta,local,medida_atual,unidade_medida').neq('estado', 'baixado').order('nome')),
    q(sb.from('espacos').select('id,nome').order('nome')),
    q(sb.from('itens').select('id,nome').in('categoria', ['ferramenta', 'patrimonio']).order('nome')),
    rpc('setores_da_escola'),
    id ? q(sb.from('os_historico').select('*').eq('os_id', id).order('em', { ascending: false })) : [],
    q(sb.from('catalogo').select('*').eq('ativo', true).order('nome')),
  ]);
  const grupos = cat.filter(c => c.tipo === 'grupo_defeito').map(c => c.nome);
  const GRUPOS = grupos.length ? grupos : GRUPOS_DEFEITO;
  const dlSol = h('datalist', { id: 'dl-sol' }, cat.filter(c => c.tipo === 'solucao').map(c => h('option', { value: c.nome })));
  const dlDef = g => { const id2 = 'dl-def-' + (g || '').replace(/\W/g, ''); return { id: id2, el: h('datalist', { id: id2 }, cat.filter(c => c.tipo === 'defeito' && (!c.grupo || c.grupo === g)).map(c => h('option', { value: c.nome }))) }; };
  if (id && !o0) return clear(el, empty('O.S. não encontrada.'));
  const o = o0 || { tipo: tipoNovo, status: 'aberta', alvo: bemId ? 'patrimonio' : 'outro', bem_id: bemId, prioridade: 'normal', execucao: 'interna',
    origem: 'solicitacao', setor: S.cargo?.setor || null, defeitos: [], itens: [], deslocamento: 0, desconto: 0, aberta_em: new Date().toISOString() };
  const novo = !id;
  const pode_mexer = novo || pode('manutencao') || o.responsavel === S.user.id || o.solicitante === S.user.id || ehAdm();
  const ed = novo || (editavel(o) && pode_mexer);
  const gestor = pode('manutencao') || ehAdm();
  const campos = {};
  const inp = (k, attrs = {}) => (campos[k] = h('input', { value: attrs.type === 'datetime-local' ? toLocalInput(o[k]) : (o[k] ?? ''), disabled: !ed, ...attrs }));
  const sel = (k, opts, vazio = null) => (campos[k] = h('select', { disabled: !ed }, vazio ? h('option', { value: '' }, vazio) : null,
    opts.map(([v, l]) => h('option', { value: v, selected: String(o[k] ?? '') === String(v) }, l))));
  const area = (k, ph = '') => (campos[k] = h('textarea', { disabled: !ed, placeholder: ph, style: { minHeight: '90px' } }, o[k] || ''));
  const campo = (label, input, req = false) => h('label', { class: 'f' }, h('span', {}, label + (req ? ' *' : '')), input);

  // grades dinâmicas de defeitos e de produtos/serviços
  const defeitos = (o.defeitos || []).map(d => ({ ...d }));
  const itens = (o.itens || []).map(i => ({ ...i }));
  const gradeDef = h('div');
  const desenharDef = () => clear(gradeDef,
    defeitos.length ? h('div', { class: 'scroll-x' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Grupo'), h('th', {}, 'Defeito encontrado'), h('th', {}, 'Solução'), ed ? h('th', {}) : null)),
      h('tbody', {}, defeitos.map((d, i) => { const dl = dlDef(d.grupo); return h('tr', {},
        h('td', {}, h('select', { disabled: !ed, onchange: e => { d.grupo = e.target.value; desenharDef(); } }, [...new Set([...GRUPOS, d.grupo].filter(Boolean))].map(g => h('option', { selected: g === d.grupo }, g)))),
        h('td', {}, dl.el, h('input', { disabled: !ed, list: dl.id, value: d.defeito || '', placeholder: 'escolha ou escreva', oninput: e => { d.defeito = e.target.value; } })),
        h('td', {}, h('input', { disabled: !ed, list: 'dl-sol', value: d.solucao || '', placeholder: 'preencha quando souber', oninput: e => { d.solucao = e.target.value; } })),
        ed ? h('td', {}, h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { defeitos.splice(i, 1); desenharDef(); } }, '×')) : null); })))) : h('p', { class: 'muted small' }, 'Nenhum defeito lançado.'),
    dlSol,
    ed ? btn('Adicionar defeito', () => { defeitos.push({ grupo: GRUPOS[0], defeito: '', solucao: '' }); desenharDef(); }, 'sm', 'plus') : null);
  const totais = h('div', { class: 'card', style: { background: 'var(--bg)' } });
  const desenharTotais = () => {
    const prod = totalItens(itens.filter(i => i.tipo === 'produto')), serv = totalItens(itens.filter(i => i.tipo !== 'produto'));
    const desl = Number(campos.deslocamento?.value || 0), desc = Number(campos.desconto?.value || 0);
    clear(totais, h('table', { class: 'tbl' }, h('tbody', {},
      h('tr', {}, h('td', {}, 'Produtos / materiais'), h('td', { class: 'num' }, money(prod))),
      h('tr', {}, h('td', {}, 'Serviços / mão de obra'), h('td', { class: 'num' }, money(serv))),
      h('tr', {}, h('td', {}, 'Deslocamento'), h('td', { class: 'num' }, money(desl))),
      h('tr', {}, h('td', {}, 'Desconto'), h('td', { class: 'num', style: { color: 'var(--bad)' } }, '− ' + money(desc))),
      h('tr', {}, h('td', {}, h('b', {}, 'TOTAL')), h('td', { class: 'num' }, h('b', { style: { fontSize: '1.2rem' } }, money(prod + serv + desl - desc)))))));
  };
  const gradeItens = h('div');
  const desenharItens = () => { clear(gradeItens,
    itens.length ? h('div', { class: 'scroll-x' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Tipo'), h('th', {}, 'Descrição'), h('th', { class: 'num' }, 'Qtd'), h('th', { class: 'num' }, 'Valor un.'), h('th', { class: 'num' }, 'Total'), ed ? h('th', {}) : null)),
      h('tbody', {}, itens.map((it, i) => {
        const tot = h('td', { class: 'num' }, money(Number(it.qtd || 0) * Number(it.valor || 0)));
        const upd = () => { tot.textContent = money(Number(it.qtd || 0) * Number(it.valor || 0)); desenharTotais(); };
        return h('tr', {},
          h('td', {}, h('select', { disabled: !ed, style: { minWidth: '110px' }, onchange: e => { it.tipo = e.target.value; desenharTotais(); } },
            h('option', { value: 'produto', selected: it.tipo === 'produto' }, 'Produto'), h('option', { value: 'servico', selected: it.tipo !== 'produto' }, 'Serviço'))),
          h('td', {}, h('input', { disabled: !ed, value: it.descricao || '', style: { minWidth: '160px' }, oninput: e => { it.descricao = e.target.value; } })),
          h('td', {}, h('input', { disabled: !ed, type: 'number', step: '0.01', value: it.qtd ?? 1, style: { width: '80px' }, oninput: e => { it.qtd = Number(e.target.value); upd(); } })),
          h('td', {}, h('input', { disabled: !ed, type: 'number', step: '0.01', value: it.valor ?? 0, style: { width: '110px' }, oninput: e => { it.valor = Number(e.target.value); upd(); } })),
          tot, ed ? h('td', {}, h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { itens.splice(i, 1); desenharItens(); } }, '×')) : null);
      })))) : h('p', { class: 'muted small' }, 'Nenhum produto ou serviço lançado.'),
    ed ? h('div', { class: 'row' }, cat.some(c => ['produto', 'servico'].includes(c.tipo)) ? btn('Do catálogo', async () => {
      const opts = cat.filter(c => ['produto', 'servico'].includes(c.tipo));
      const v = await formModal('Adicionar do catálogo', [{ name: 'c', label: 'Produto ou serviço', type: 'select', required: true,
        options: opts.map(c => ({ value: c.id, label: `${c.tipo === 'produto' ? 'Produto' : 'Serviço'}: ${c.nome}${c.valor ? ' — ' + money(c.valor) : ''}` })) },
        { name: 'qtd', label: 'Quantidade', type: 'number', step: '0.01', value: 1, required: true }], {}, { okLabel: 'Adicionar' });
      if (!v) return; const c = opts.find(x => x.id === v.c);
      itens.push({ tipo: c.tipo, descricao: c.nome + (c.unidade ? ` (${c.unidade})` : ''), qtd: v.qtd, valor: Number(c.valor || 0) }); desenharItens();
    }, 'sm primary', 'db') : null,
      btn('Produto/material', () => { itens.push({ tipo: 'produto', descricao: '', qtd: 1, valor: 0 }); desenharItens(); }, 'sm', 'plus'),
      btn('Serviço', () => { itens.push({ tipo: 'servico', descricao: '', qtd: 1, valor: 0 }); desenharItens(); }, 'sm', 'plus')) : null); desenharTotais(); };

  // campos
  const optsMembros = membros.map(m => [m.id, m.nome]);
  const blocoAlvo = o.tipo === 'manutencao' ? h('div', { class: 'card' }, h('h2', {}, 'O que precisa de manutenção'),
    h('div', { class: 'grid c3' },
      campo('Tipo de alvo', sel('alvo', Object.entries(ALVO)), true),
      campo('Patrimônio', sel('bem_id', bens.map(b => [b.id, `${b.nome}${b.plaqueta ? ' (' + b.plaqueta + ')' : ''}`]), '—')),
      campo('Espaço', sel('espaco_id', espacos.map(e => [e.id, e.nome]), '—')),
      campo('Ferramenta / equipamento', sel('item_id', ferramentas.map(f => [f.id, f.nome]), '—')),
      campo('Local exato / detalhe', inp('alvo_desc', { placeholder: 'ex.: banheiro masculino, 2º andar' })))) : null;
  const abas = h('div');
  const conteudoAbas = {
    defeitos: h('div', {}, gradeDef, h('div', { class: 'grid c2', style: { marginTop: '.8rem' } },
      campo('Requisitante (quem pediu)', inp('requisitante', { placeholder: 'nome ou turma' })), campo('Complemento', inp('complemento')))),
    itens: h('div', {}, gradeItens, h('div', { class: 'grid c2', style: { marginTop: '.8rem' } },
      h('div', {}, campo('Deslocamento (R$)', inp('deslocamento', { type: 'number', step: '0.01', oninput: () => desenharTotais() })),
        campo('Desconto (R$)', inp('desconto', { type: 'number', step: '0.01', oninput: () => desenharTotais() }))), totais)),
    controle: h('div', { class: 'grid c2' },
      campo('Serviço a ser realizado', area('servico_previsto', 'O que será feito, passo a passo')),
      campo('Problemas e reparos a serem feitos', area('problemas', 'O que foi encontrado durante o serviço')),
      campo('Etapa do serviço sendo realizada', area('etapa_servico', 'ex.: aguardando peça chegar; parte elétrica concluída…')),
      campo('Descrição / problema relatado', area('descricao', 'Explique o problema ou o pedido com detalhes'))),
  };
  const mostrarAba = k => clear(abas, conteudoAbas[k]);

  const coletar = () => {
    const v = {};
    for (const [k, c] of Object.entries(campos)) {
      let x = c.value.trim?.() ?? c.value;
      if (c.type === 'datetime-local') x = x ? new Date(x).toISOString() : null;
      else if (c.type === 'number') x = x === '' ? 0 : Number(x);
      v[k] = x === '' ? null : x;
    }
    v.defeitos = defeitos.filter(d => d.defeito?.trim());
    v.itens = itens.filter(i => i.descricao?.trim());
    return v;
  };
  const salvar = async () => {
    const v = coletar();
    if (!v.titulo) return toast('Dê um título para a O.S.', 'bad');
    if (!v.descricao) return toast('Descreva o problema ou o pedido (aba Controle).', 'bad');
    if (o.tipo === 'interna' && !v.setor) return toast('Escolha o setor que vai executar.', 'bad');
    try {
      if (novo) {
        const r = await q(sb.from('ordens_servico').insert({ ...v, tipo: o.tipo, plano_id: o.plano_id || null }).select().single());
        toast(`O.S. nº ${r.numero} aberta`, 'ok'); location.hash = '#/os/' + r.id;
      } else {
        await q(sb.from('ordens_servico').update(v).eq('id', id)); toast('O.S. salva', 'ok'); formulario(el, id);
      }
    } catch (e) { erro(e); }
  };
  const mudar = async (status, msg) => { try { await q(sb.from('ordens_servico').update({ ...coletar(), status }).eq('id', id)); toast(msg, 'ok'); formulario(el, id); } catch (e) { erro(e); } };
  const fechar = async () => {
    const bem = bens.find(b => b.id === o.bem_id);
    const v = await formModal(`Fechar O.S. nº ${o.numero}`, [
      { name: 'realizado', label: 'O que foi feito (detalhe)', type: 'textarea', required: true, value: o.servico_previsto || '' },
      { name: 'custo', label: 'Custo final (R$)', type: 'money', value: totalItens(itens) + Number(o.deslocamento || 0) - Number(o.desconto || 0) },
      { name: 'membro', label: 'Quem fez (membro do grêmio)', type: 'select', options: membros.map(m => ({ value: m.id, label: m.nome })), value: o.responsavel },
      { name: 'nome', label: 'Ou quem fez (pessoa ou empresa de fora)', value: o.fornecedor || '' },
      { name: 'setor', label: 'Setor de quem fez', type: 'select', required: true, options: [...setores.map(s => ({ value: s.nome, label: s.nome })), { value: 'Externo', label: 'Externo (fora do grêmio)' }, { value: 'Funcionários da escola', label: 'Funcionários da escola' }], value: o.execucao === 'externa' ? 'Externo' : '' },
      bem?.unidade_medida ? { name: 'medida', label: `Medida atual do bem (${bem.unidade_medida})`, type: 'number', value: bem.medida_atual } : null,
      pode('caixa') ? { name: 'lancar', label: 'Lançar o custo como saída no caixa', type: 'checkbox' } : null,
    ].filter(Boolean), {}, { okLabel: 'Fechar O.S.' });
    if (!v) return;
    try {
      await q(sb.from('ordens_servico').update(coletar()).eq('id', id));
      await rpc('concluir_os', { p_id: id, p_realizado: v.realizado, p_custo: v.custo ?? null, p_executor_nome: v.nome, p_executor_membro: v.membro,
        p_executor_setor: v.setor, p_lancar: !!v.lancar, p_medida: v.medida ?? null });
      toast(`O.S. nº ${o.numero} concluída`, 'ok'); formulario(el, id);
    } catch (e) { erro(e); }
  };
  const reabrir = async () => {
    const v = await formModal(`Reabrir O.S. nº ${o.numero}`, [{ name: 'motivo', label: 'Motivo da reabertura', type: 'textarea', required: true }], {}, { okLabel: 'Reabrir' });
    if (!v) return;
    try { await rpc('reabrir_os', { p_id: id, p_motivo: v.motivo }); toast('O.S. reaberta: agora pode editar ou excluir', 'ok'); formulario(el, id); } catch (e) { erro(e); }
  };
  const excluir = async () => {
    if (!await confirmar(`Excluir a O.S. nº ${o.numero}? Isso não pode ser desfeito.`, 'Excluir', 'bad')) return;
    try { await q(sb.from('ordens_servico').delete().eq('id', id)); toast('O.S. excluída', 'ok'); location.hash = '#/os'; } catch (e) { erro(e); }
  };
  const anexar = async () => {
    const v = await formModal('Anexar foto ou orçamento', [{ name: 'f', label: 'Arquivo', type: 'file', required: true, accept: 'image/*,application/pdf' }], {}, { okLabel: 'Anexar' });
    if (!v?.f) return;
    try { const a = await enviarAnexo(v.f, 'O.S.'); await q(sb.from('ordens_servico').update({ anexo: a.id }).eq('id', id)); formulario(el, id); } catch (e) { erro(e); }
  };

  const acoes = [];
  if (ed) acoes.push(btn(novo ? 'Abrir O.S.' : 'Salvar', salvar, 'primary', 'check'));
  if (!novo) {
    if (ed && ['aberta', 'reaberta'].includes(o.status)) acoes.push(btn('Enviar para aprovação', () => mudar('aguardando_aprovacao', 'Enviada para aprovação'), '', 'send'));
    if (gestor && ['aberta', 'reaberta', 'aguardando_aprovacao'].includes(o.status)) acoes.push(btn('Aprovar', async () => { try { await q(sb.from('ordens_servico').update(coletar()).eq('id', id)); await rpc('aprovar_os', { p_id: id }); toast('Aprovada', 'ok'); formulario(el, id); } catch (e) { erro(e); } }, 'ok', 'check'));
    if (ed && ['aprovada', 'aberta', 'reaberta', 'aguardando_material'].includes(o.status)) acoes.push(btn('Iniciar execução', () => mudar('em_andamento', 'Em execução'), '', 'gear'));
    if (ed && o.status === 'em_andamento') acoes.push(btn('Aguardando material', () => mudar('aguardando_material', 'Aguardando material'), '', 'box'));
    if (editavel(o) && (gestor || o.responsavel === S.user.id)) acoes.push(btn('Fechar O.S.', fechar, 'ok', 'check'));
    if (!editavel(o) && gestor) acoes.push(btn('Reabrir', reabrir, 'bad', 'refresh'));
    if (ed) acoes.push(btn('Anexar', anexar, '', 'upload'));
    if (o.anexo) acoes.push(btn('Ver anexo', () => urlArquivoPorId(o.anexo).catch(erro), '', 'file'));
    acoes.push(btn('Imprimir', () => imprimir(o, membros, bens, espacos), '', 'down'));
    if (ed && ['aberta', 'aguardando_aprovacao', 'reaberta'].includes(o.status)) acoes.push(btn('Cancelar O.S.', () => mudar('cancelada', 'O.S. cancelada'), 'ghost'));
    if (['aberta', 'aguardando_aprovacao', 'reaberta', 'cancelada'].includes(o.status) && (gestor || o.solicitante === S.user.id)) acoes.push(btn('Excluir', excluir, 'ghost', 'trash'));
  }

  clear(el,
    h('a', { href: '#/os', class: 'small' }, '‹ Ordens de serviço'),
    h('div', { class: 'head' }, h('div', {},
      h('h1', {}, novo ? (o.tipo === 'interna' ? 'Nova O.S. interna' : 'Nova O.S. de manutenção') : `O.S. nº ${o.numero}`),
      !novo ? h('div', { class: 'small muted' }, `${o.tipo === 'manutencao' ? 'Manutenção' : 'Interna'} · aberta por ${nomeMembro(membros, o.solicitante)} em ${dt(o.aberta_em || o.created_at, true)}${o.reaberturas ? ` · reaberta ${o.reaberturas}×` : ''}`) : null),
      !novo ? h('div', { class: 'row' }, badge(...PRI[o.prioridade]), badge(...ST[o.status])) : null),
    !ed && !novo && !editavel(o) ? h('div', { class: 'card', style: { borderColor: 'var(--warn)' } }, 'Esta O.S. está ', h('b', {}, ST[o.status][0].toLowerCase()), '. Para editar ou excluir, reabra primeiro.') : null,
    h('div', { class: 'row', style: { margin: '.6rem 0 1rem' } }, acoes),
    h('div', { class: 'card' }, h('h2', {}, 'Abertura'),
      h('div', { class: 'grid c3' },
        campo('Título', inp('titulo', { placeholder: o.tipo === 'interna' ? 'ex.: Arte do cartaz da gincana' : 'ex.: Bebedouro do pátio vazando' }), true),
        campo('Origem da O.S.', sel('origem', Object.entries(ORIGEM))),
        campo('Prioridade', sel('prioridade', Object.entries(PRI).map(([k, [l]]) => [k, l]))),
        campo('Execução', sel('execucao', [['interna', 'Interna (o próprio grêmio/escola faz)'], ['externa', 'Externa (empresa ou pessoa de fora)']])),
        campo('Fornecedor / prestador (se externa)', inp('fornecedor', { placeholder: 'nome, telefone' })),
        campo(o.tipo === 'interna' ? 'Setor que vai executar' : 'Centro de custo (setor)', sel('setor', setores.map(s => [s.setor, s.nome]), '—'), o.tipo === 'interna'),
        campo('Responsável pela execução', sel('responsavel', optsMembros, '—')),
        campo('1º prazo de entrega', inp('prazo', { type: 'date' })),
        campo('2º prazo de entrega', inp('prazo2', { type: 'date' })),
        campo('Retorno programado', inp('retorno_programado', { type: 'datetime-local' })),
        campo('Orçamento previsto (R$)', inp('orcamento', { type: 'number', step: '0.01' })))),
    blocoAlvo,
    h('div', { class: 'card' },
      tabs([['controle', 'Descrição e controle'], ['defeitos', `Defeitos (${defeitos.length})`], ['itens', 'Produtos e serviços']], 'controle', mostrarAba), abas),
    o.status === 'concluida' ? h('div', { class: 'card' }, h('h2', {}, 'Fechamento'), h('table', { class: 'tbl' }, h('tbody', {},
      [['O que foi feito', o.servico_realizado], ['Custo final', money(o.custo_final || 0)], ['Quem fez', o.executor_nome], ['Setor de quem fez', o.executor_setor],
        ['Aprovada em', o.data_aprovacao ? dt(o.data_aprovacao, true) : '—'], ['Concluída em', dt(o.concluida_em, true)]]
        .map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', { style: { whiteSpace: 'pre-wrap' } }, v || '—')))))) : null,
    hist.length ? h('div', { class: 'card' }, h('h2', {}, 'Histórico da O.S.'), h('ul', { class: 'list' }, hist.map(x => h('li', {},
      h('div', { class: 'grow' }, h('div', { class: 't' }, x.acao === 'reaberta_motivo' ? 'Motivo da reabertura' : (ST[x.acao]?.[0] || x.acao)),
        x.detalhe ? h('div', { class: 's' }, x.detalhe) : null, h('div', { class: 's' }, `${dt(x.em, true)} · ${nomeMembro(membros, x.por)}`)))))) : null);
  mostrarAba('controle');
  desenharDef(); desenharItens();
}

function imprimir(o, membros, bens, espacos) {
  const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const bem = bens.find(b => b.id === o.bem_id), esp = espacos.find(e => e.id === o.espaco_id);
  const tot = totalItens(o.itens) + Number(o.deslocamento || 0) - Number(o.desconto || 0);
  const linha = (k, v) => v ? `<tr><th>${k}</th><td>${esc(v)}</td></tr>` : '';
  const w = window.open('', '_blank');
  w.document.write(`<html><head><title>O.S. ${o.numero}</title><style>body{font-family:sans-serif;max-width:820px;margin:20px auto;padding:0 14px;font-size:13px}
  h1{font-size:18px;margin:0}table{width:100%;border-collapse:collapse;margin:8px 0}th,td{border:1px solid #bbb;padding:5px;text-align:left;vertical-align:top}th{background:#f1f3f7;width:28%}
  .n{text-align:right}.cab{display:flex;justify-content:space-between;border-bottom:2px solid ${esc(S.escola.cor)};padding-bottom:8px;margin-bottom:10px}.ass{display:flex;gap:40px;margin-top:50px}.ass div{flex:1;border-top:1px solid #000;text-align:center;padding-top:4px}</style></head><body>
  <div class="cab"><div><b>${esc(S.escola.nome)}</b><br>Grêmio Estudantil</div><div style="text-align:right"><h1>ORDEM DE SERVIÇO Nº ${o.numero}</h1>${o.tipo === 'manutencao' ? 'Manutenção' : 'Interna'} · ${esc(ST[o.status][0])}</div></div>
  <table>${linha('Título', o.titulo)}${linha('Aberta em', dt(o.aberta_em || o.created_at, true))}${linha('Aberta por', nomeMembro(membros, o.solicitante))}${linha('Requisitante', o.requisitante)}
  ${linha('Origem', ORIGEM[o.origem])}${linha('Prioridade', PRI[o.prioridade][0])}${linha('Execução', o.execucao === 'externa' ? 'Externa — ' + (o.fornecedor || '') : 'Interna')}
  ${linha('Setor / centro de custo', SETORES[o.setor] || o.setor)}${linha('Responsável', o.responsavel ? nomeMembro(membros, o.responsavel) : '')}
  ${linha('Alvo', o.tipo === 'manutencao' ? `${ALVO[o.alvo]}${bem ? ': ' + bem.nome + (bem.plaqueta ? ' (' + bem.plaqueta + ')' : '') : ''}${esp ? ': ' + esp.nome : ''}${o.alvo_desc ? ' — ' + o.alvo_desc : ''}` : '')}
  ${linha('Prazos', [o.prazo && '1º ' + dt(o.prazo), o.prazo2 && '2º ' + dt(o.prazo2), o.retorno_programado && 'retorno ' + dt(o.retorno_programado, true)].filter(Boolean).join(' · '))}
  ${linha('Descrição', o.descricao)}${linha('Serviço a ser realizado', o.servico_previsto)}${linha('Problemas e reparos', o.problemas)}${linha('Etapa atual', o.etapa_servico)}</table>
  ${o.defeitos.length ? `<table><tr><th>Grupo</th><th>Defeito</th><th>Solução</th></tr>${o.defeitos.map(d => `<tr><td>${esc(d.grupo)}</td><td>${esc(d.defeito)}</td><td>${esc(d.solucao)}</td></tr>`).join('')}</table>` : ''}
  ${o.itens.length ? `<table><tr><th>Tipo</th><th>Descrição</th><th class="n">Qtd</th><th class="n">Unit.</th><th class="n">Total</th></tr>${o.itens.map(i => `<tr><td>${i.tipo === 'produto' ? 'Produto' : 'Serviço'}</td><td>${esc(i.descricao)}</td><td class="n">${num(i.qtd)}</td><td class="n">${money(i.valor)}</td><td class="n">${money(i.qtd * i.valor)}</td></tr>`).join('')}
  <tr><td colspan="4">Deslocamento</td><td class="n">${money(o.deslocamento)}</td></tr><tr><td colspan="4">Desconto</td><td class="n">− ${money(o.desconto)}</td></tr><tr><th colspan="4">TOTAL</th><th class="n">${money(tot)}</th></tr></table>` : ''}
  ${o.status === 'concluida' ? `<table>${linha('O que foi feito', o.servico_realizado)}${linha('Custo final', money(o.custo_final))}${linha('Quem fez', o.executor_nome)}${linha('Setor', o.executor_setor)}${linha('Concluída em', dt(o.concluida_em, true))}</table>` : ''}
  <div class="ass"><div>Responsável pela execução</div><div>Aprovação</div><div>Recebido por</div></div>
  <script>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
}

// ---------- manutenção preventiva ----------
async function planos(el) {
  const [lista, bens, espacos, abertas] = await Promise.all([
    q(sb.from('manut_planos').select('*').order('ativo', { ascending: false }).order('proxima_data', { nullsFirst: false })),
    q(sb.from('bens').select('id,nome,plaqueta,medida_atual,unidade_medida').neq('estado', 'baixado').order('nome')),
    q(sb.from('espacos').select('id,nome').order('nome')),
    q(sb.from('ordens_servico').select('id,numero,plano_id,status').not('plano_id', 'is', null).not('status', 'in', '(concluida,cancelada)')),
  ]);
  const g = pode('manutencao') || pode('patrimonio') || ehAdm();
  const alvoNome = p => bens.find(b => b.id === p.bem_id)?.nome || espacos.find(e => e.id === p.espaco_id)?.nome || '—';
  const situacao = p => {
    if (!p.ativo) return { falta: '—', cls: '', txt: 'inativo' };
    if (p.tipo === 'data') {
      if (!p.proxima_data) return { falta: '—', cls: 'warn', txt: 'sem data' };
      const d = Math.round((new Date(p.proxima_data + 'T12:00:00') - new Date()) / 864e5);
      return { falta: `${d} dia(s)`, cls: d < 0 ? 'bad' : d <= Number(p.antecedencia) ? 'warn' : 'ok', txt: d < 0 ? 'atrasada' : d <= Number(p.antecedencia) ? 'chegando' : 'em dia' };
    }
    const bem = bens.find(b => b.id === p.bem_id);
    const f = Number(p.proxima_medida || 0) - Number(bem?.medida_atual || 0);
    return { falta: `${num(f)} ${bem?.unidade_medida || ''}`, cls: f < 0 ? 'bad' : f <= Number(p.antecedencia) ? 'warn' : 'ok', txt: f < 0 ? 'atrasada' : f <= Number(p.antecedencia) ? 'chegando' : 'em dia' };
  };
  const editar = async p => {
    const v = await formModal(p ? 'Editar item do plano' : 'Novo item de manutenção', [
      { name: 'descricao', label: 'O que fazer', required: true, placeholder: 'ex.: Troca do filtro do bebedouro' },
      { name: 'bem_id', label: 'Patrimônio', type: 'select', options: bens.map(b => ({ value: b.id, label: b.nome + (b.plaqueta ? ` (${b.plaqueta})` : '') })) },
      { name: 'espaco_id', label: 'Ou espaço', type: 'select', options: espacos.map(e => ({ value: e.id, label: e.nome })) },
      { name: 'atividade', label: 'Atividade', type: 'select', required: true, options: Object.entries(ATIVIDADE).map(([value, label]) => ({ value, label })) },
      { name: 'modalidade', label: 'Modalidade', type: 'select', required: true, options: [{ value: 'recorrente', label: 'Recorrente (repete)' }, { value: 'unico', label: 'Única vez' }] },
      { name: 'tipo', label: 'Controlar por', type: 'select', required: true, options: [{ value: 'data', label: 'Data (a cada X dias)' }, { value: 'uso', label: 'Uso (horas, km, vezes — do patrimônio)' }] },
      { name: 'frequencia', label: 'Frequência (dias ou unidades de uso)', type: 'number', step: '0.01', required: true },
      { name: 'antecedencia', label: 'Avisar com antecedência de (dias ou unidades)', type: 'number', step: '0.01', value: 7 },
      { name: 'proxima_data', label: 'Próxima data (se por data)', type: 'date' },
      { name: 'proxima_medida', label: 'Próxima medida (se por uso)', type: 'number', step: '0.01' },
      { name: 'ativo', label: 'Ativo', type: 'checkbox', value: true },
    ], p || { atividade: 'preventiva', modalidade: 'recorrente', tipo: 'data', ativo: true, antecedencia: 7 }, { wide: true });
    if (!v) return;
    if (!v.bem_id && !v.espaco_id) return toast('Escolha um patrimônio ou um espaço.', 'bad');
    try { if (p) await q(sb.from('manut_planos').update(v).eq('id', p.id)); else await q(sb.from('manut_planos').insert(v)); planos(el); } catch (e) { erro(e); }
  };
  const gerarOS = async p => {
    try {
      const r = await q(sb.from('ordens_servico').insert({ tipo: 'manutencao', origem: 'preventiva', plano_id: p.id, bem_id: p.bem_id, espaco_id: p.espaco_id,
        alvo: p.bem_id ? 'patrimonio' : 'espaco', titulo: `${ATIVIDADE[p.atividade]}: ${p.descricao}`, descricao: `Manutenção ${ATIVIDADE[p.atividade].toLowerCase()} programada — ${p.descricao}`,
        servico_previsto: p.descricao, prioridade: 'normal', prazo: p.proxima_data }).select().single());
      toast(`O.S. nº ${r.numero} gerada`, 'ok'); location.hash = '#/os/' + r.id;
    } catch (e) { erro(e); }
  };
  const medir = async b => {
    const v = await formModal(`Medida atual — ${b.nome}`, [{ name: 'medida_atual', label: `Medida atual (${b.unidade_medida || 'horas, km, usos…'})`, type: 'number', step: '0.01', required: true },
      { name: 'unidade_medida', label: 'Unidade', value: b.unidade_medida || 'horas' }], b);
    if (!v) return;
    try { await q(sb.from('bens').update(v).eq('id', b.id)); planos(el); } catch (e) { erro(e); }
  };
  const porUso = [...new Set(lista.filter(p => p.tipo === 'uso').map(p => p.bem_id))].map(id => bens.find(b => b.id === id)).filter(Boolean);
  clear(el,
    h('a', { href: '#/os', class: 'small' }, '‹ Ordens de serviço'),
    h('div', { class: 'head' }, h('h1', {}, 'Manutenção preventiva'), g ? btn('Novo item', () => editar(null), 'primary', 'plus') : null),
    h('p', { class: 'small muted' }, 'Planeje manutenções por data (ex.: limpar caixa d’água a cada 180 dias) ou por uso (ex.: revisar o projetor a cada 500 horas). O sistema mostra quanto falta e gera a O.S. com um toque; ao fechar a O.S., o próximo agendamento é recalculado.'),
    porUso.length ? h('div', { class: 'row', style: { marginBottom: '.8rem' } }, porUso.map(b => btn(`${b.nome}: ${num(b.medida_atual)} ${b.unidade_medida || ''}`, () => medir(b), 'sm', 'edit'))) : null,
    h('div', { class: 'card' }, table([
      { label: 'Item', render: p => h('div', {}, h('div', { style: { fontWeight: 600 } }, p.descricao), h('div', { class: 'small muted' }, `${alvoNome(p)} · ${ATIVIDADE[p.atividade]} · ${p.modalidade === 'unico' ? 'única' : 'recorrente'}`)) },
      { label: 'Frequência', render: p => p.tipo === 'data' ? `${num(p.frequencia)} dias` : `${num(p.frequencia)} ${bens.find(b => b.id === p.bem_id)?.unidade_medida || 'un.'}` },
      { label: 'Previsto', render: p => p.tipo === 'data' ? dt(p.proxima_data) : num(p.proxima_medida) },
      { label: 'Faltam', render: p => { const s = situacao(p); return h('div', {}, s.falta, h('div', {}, badge(s.txt, s.cls))); } },
      { label: 'Realizado', render: p => p.ultima_execucao ? dt(p.ultima_execucao) : '—' },
      { label: '', render: p => { const os = abertas.find(x => x.plano_id === p.id);
        return os ? h('a', { href: '#/os/' + os.id, onclick: e => e.stopPropagation() }, `O.S. nº ${os.numero}`) : p.ativo && g ? btn('Gerar O.S.', ev => { ev.stopPropagation(); gerarOS(p); }, 'sm primary') : null; } },
    ], lista, g ? editar : null)));
}

// ---------- cadastros: grupos de defeito, defeitos, soluções, produtos e serviços pré-definidos ----------
const TIPOS_CAT = { grupo_defeito: 'Grupos de defeito', defeito: 'Defeitos', solucao: 'Soluções', produto: 'Produtos / materiais', servico: 'Serviços' };
async function cadastros(el, aba = 'grupo_defeito') {
  const lista = await q(sb.from('catalogo').select('*').eq('tipo', aba).order('grupo', { nullsFirst: true }).order('nome'));
  const grupos = aba === 'defeito' ? await q(sb.from('catalogo').select('nome').eq('tipo', 'grupo_defeito').order('nome')) : [];
  const g = pode('manutencao') || pode('almoxarifado') || ehAdm();
  const editar = async c => {
    const v = await formModal(c ? 'Editar' : 'Novo — ' + TIPOS_CAT[aba], [
      { name: 'nome', label: 'Nome', required: true },
      aba === 'defeito' ? { name: 'grupo', label: 'Grupo de defeito', type: 'select', options: (grupos.length ? grupos.map(x => x.nome) : GRUPOS_DEFEITO).map(x => ({ value: x, label: x })) } : null,
      ['produto', 'servico'].includes(aba) ? { name: 'valor', label: 'Valor padrão (R$)', type: 'money' } : null,
      aba === 'produto' ? { name: 'unidade', label: 'Unidade', placeholder: 'un, m, kg, litro…' } : null,
      { name: 'ativo', label: 'Ativo', type: 'checkbox', value: true },
    ].filter(Boolean), c || { ativo: true });
    if (!v) return;
    try { if (c) await q(sb.from('catalogo').update(v).eq('id', c.id)); else await q(sb.from('catalogo').insert({ ...v, tipo: aba })); cadastros(el, aba); } catch (e) { erro(e); }
  };
  const padrao = async () => {
    try { await q(sb.from('catalogo').insert(GRUPOS_DEFEITO.map(nome => ({ tipo: 'grupo_defeito', nome })))); toast('Grupos padrão cadastrados', 'ok'); cadastros(el, aba); } catch (e) { erro(e); }
  };
  clear(el,
    h('a', { href: '#/os', class: 'small' }, '‹ Ordens de serviço'),
    h('div', { class: 'head' }, h('h1', {}, 'Cadastros das O.S.'), g ? btn('Novo', () => editar(null), 'primary', 'plus') : null),
    h('p', { class: 'small muted' }, 'O que for cadastrado aqui aparece como opção pronta na O.S. (grupos e defeitos na aba Defeitos; produtos e serviços com valor em "Do catálogo").'),
    tabs(Object.entries(TIPOS_CAT), aba, k => cadastros(el, k)),
    aba === 'grupo_defeito' && !lista.length && g ? h('div', { class: 'card' }, h('p', {}, 'Nenhum grupo cadastrado. Quer começar com os grupos padrão?'), btn('Usar grupos padrão', padrao, 'sm')) : null,
    h('div', { class: 'card' }, table([
      { label: 'Nome', key: 'nome' },
      aba === 'defeito' ? { label: 'Grupo', render: c => c.grupo || '—' } : null,
      ['produto', 'servico'].includes(aba) ? { label: 'Valor', num: true, render: c => c.valor ? money(c.valor) + (c.unidade ? ' / ' + c.unidade : '') : '—' } : null,
      { label: '', render: c => c.ativo ? badge('ativo', 'ok') : badge('inativo') },
    ].filter(Boolean), lista, g ? editar : null)));
}
