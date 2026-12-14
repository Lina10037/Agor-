// Fornecedores: cadastro completo (loja física e/ou online), crédito na loja, preços e histórico de compras
import { h, clear, dt, money, num, empty, erro, toast, formModal, btn, badge, table } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { pode } from '../lib/state.js';

export const PLATAFORMAS = ['Site próprio', 'Mercado Livre', 'Shopee', 'Amazon', 'Magazine Luiza', 'Americanas', 'AliExpress', 'Shein', 'Kalunga', 'Leroy Merlin', 'Instagram / WhatsApp', 'Outra'];
export const CANAIS = { fisica: 'Loja física', online: 'Loja online', ambos: 'Física e online' };
export const podeFornecedor = () => pode('aprovar_financeiro') || pode('caixa') || pode('almoxarifado');

const CAMPOS = [
  { name: 'nome', label: 'Nome / nome fantasia', required: true },
  { name: 'razao_social', label: 'Razão social' },
  { name: 'tipo_pessoa', label: 'Tipo', type: 'select', required: true, options: [{ value: 'pj', label: 'Empresa (CNPJ)' }, { value: 'pf', label: 'Pessoa física (CPF)' }] },
  { name: 'documento', label: 'CNPJ ou CPF' },
  { name: 'inscricao_estadual', label: 'Inscrição estadual' },
  { name: 'canal', label: 'Como vende', type: 'select', required: true, options: Object.entries(CANAIS).map(([value, label]) => ({ value, label })) },
  { name: 'plataforma', label: 'Se for online: onde vende', type: 'select', options: PLATAFORMAS.map(p => ({ value: p, label: p })) },
  { name: 'url', label: 'Site / link da loja', type: 'url', placeholder: 'https://' },
  { name: 'telefone', label: 'Telefone' }, { name: 'whatsapp', label: 'WhatsApp' }, { name: 'email', label: 'E-mail', type: 'email' },
  { name: 'contato', label: 'Pessoa de contato / vendedor' },
  { name: 'cep', label: 'CEP' }, { name: 'logradouro', label: 'Rua / avenida' }, { name: 'numero', label: 'Número' }, { name: 'complemento', label: 'Complemento' },
  { name: 'bairro', label: 'Bairro' }, { name: 'cidade', label: 'Cidade' }, { name: 'uf', label: 'UF' },
  { name: 'horario', label: 'Horário de funcionamento / retirada' },
  { name: 'pix', label: 'Chave Pix do fornecedor' },
  { name: 'categorias', label: 'O que vende', placeholder: 'papelaria, ferragens, tecidos…' },
  { name: 'obs', label: 'Observações', type: 'textarea' },
  { name: 'ativo', label: 'Fornecedor ativo', type: 'checkbox' },
];

export const endereco = f => [[f.logradouro, f.numero].filter(Boolean).join(', '), f.complemento, f.bairro, [f.cidade, f.uf].filter(Boolean).join('/'), f.cep ? 'CEP ' + f.cep : null].filter(Boolean).join(' · ');

export async function editarFornecedor(f) {
  const v = await formModal(f ? 'Editar fornecedor' : 'Novo fornecedor', CAMPOS, f || { tipo_pessoa: 'pj', canal: 'fisica', ativo: true }, { wide: true });
  if (!v) return null;
  try {
    if (f) return await q(sb.from('fornecedores').update(v).eq('id', f.id).select().single());
    const novo = await q(sb.from('fornecedores').insert(v).select().single());
    toast('Fornecedor cadastrado', 'ok'); return novo;
  } catch (e) { erro(e); return null; }
}

export default async function render(el, args) {
  if (args?.[0]) return detalhe(el, args[0]);
  const lista = await q(sb.from('fornecedores').select('*').order('nome'));
  const busca = h('input', { placeholder: 'Buscar por nome, cidade, CNPJ, o que vende…', oninput: () => desenhar() });
  const corpo = h('div');
  const desenhar = () => {
    const t = busca.value.toLowerCase();
    const f = lista.filter(x => !t || [x.nome, x.razao_social, x.cidade, x.documento, x.categorias, x.plataforma].join(' ').toLowerCase().includes(t));
    clear(corpo, h('div', { class: 'card' }, table([
      { label: 'Fornecedor', render: x => h('div', {}, h('b', {}, x.nome), h('div', { class: 'small muted' }, [CANAIS[x.canal], x.plataforma, x.cidade].filter(Boolean).join(' · '))) },
      { label: 'Contato', render: x => x.whatsapp || x.telefone || x.email || '—' },
      { label: 'Crédito na loja', num: true, render: x => Number(x.saldo_credito) > 0 ? badge(money(x.saldo_credito), 'ok') : '—' },
      { label: '', render: x => x.ativo ? '' : badge('inativo') },
    ], f, x => { location.hash = '#/fornecedores/' + x.id; })));
  };
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Fornecedores'),
    podeFornecedor() ? btn('Novo fornecedor', async () => { const n = await editarFornecedor(null); if (n) location.hash = '#/fornecedores/' + n.id; }, 'primary', 'plus') : null),
  busca, h('div', { style: { height: '.8rem' } }), corpo);
  desenhar();
}

async function detalhe(el, id) {
  const [f, precos, compras, devol] = await Promise.all([
    q(sb.from('fornecedores').select('*').eq('id', id).maybeSingle()),
    q(sb.from('precos_fornecedor').select('*, itens(nome,unidade)').eq('fornecedor_id', id).order('atualizado_em', { ascending: false })),
    q(sb.from('pedidos_compra').select('*, requisicoes(numero,titulo)').eq('fornecedor_id', id).order('data_compra', { ascending: false }).limit(100)),
    q(sb.from('devolucoes_fornecedor').select('*, compra_itens(descricao)').in('pedido_id', (await q(sb.from('pedidos_compra').select('id').eq('fornecedor_id', id))).map(p => p.id).concat(['00000000-0000-0000-0000-000000000000'])).order('created_at', { ascending: false }))]);
  if (!f) return clear(el, empty('Fornecedor não encontrado.'));
  const notas = compras.filter(c => c.avaliacao);
  const media = notas.length ? notas.reduce((s, c) => s + c.avaliacao, 0) / notas.length : null;
  const lin = (k, v) => v ? h('tr', {}, h('th', {}, k), h('td', {}, v)) : null;
  clear(el,
    h('a', { href: '#/fornecedores', class: 'small' }, '‹ Fornecedores'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, f.nome), h('div', { class: 'small muted' }, [CANAIS[f.canal], f.plataforma].filter(Boolean).join(' · '))),
      podeFornecedor() ? btn('Editar', async () => { if (await editarFornecedor(f)) detalhe(el, id); }, '', 'edit') : null),
    h('div', { class: 'grid stats' },
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, money(f.saldo_credito)), h('div', { class: 'l' }, 'Crédito na loja')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, String(compras.filter(c => c.status !== 'cancelado').length)), h('div', { class: 'l' }, 'Compras')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, money(compras.filter(c => c.status !== 'cancelado').reduce((s, c) => s + Number(c.valor_total), 0))), h('div', { class: 'l' }, 'Total comprado')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, media ? '★ ' + media.toFixed(1) : '—'), h('div', { class: 'l' }, 'Avaliação nas entregas'))),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('h2', {}, 'Dados'), h('table', { class: 'tbl' }, h('tbody', {},
        lin('Razão social', f.razao_social), lin(f.tipo_pessoa === 'pf' ? 'CPF' : 'CNPJ', f.documento), lin('Inscrição estadual', f.inscricao_estadual),
        lin('Site / loja', f.url ? h('a', { href: f.url, target: '_blank', rel: 'noopener' }, f.url) : null),
        lin('Telefone', f.telefone), lin('WhatsApp', f.whatsapp ? h('a', { href: 'https://wa.me/55' + f.whatsapp.replace(/\D/g, '').replace(/^55/, ''), target: '_blank', rel: 'noopener' }, f.whatsapp) : null),
        lin('E-mail', f.email), lin('Contato', f.contato), lin('Endereço', endereco(f) || null), lin('Horário', f.horario), lin('Pix', f.pix), lin('Vende', f.categorias), lin('Obs.', f.obs),
        lin('Situação', f.ativo ? 'Ativo' : 'Inativo')))),
      h('div', { class: 'card' }, h('h2', {}, 'Preços atuais'), precos.length ? table([
        { label: 'Material', render: p => p.itens?.nome || '—' },
        { label: 'Preço', num: true, render: p => `${money(p.valor)} / ${p.unidade || p.itens?.unidade || 'un'}` },
        { label: 'Atualizado', render: p => dt(p.atualizado_em) }], precos, p => { location.hash = '#/almoxarifado/item/' + p.item_id; }) : empty('Ainda sem preços registrados.', 'money'))),
    h('div', { class: 'card' }, h('h2', {}, 'Compras neste fornecedor'), table([
      { label: 'Data', render: c => dt(c.data_compra) }, { label: 'Requisição', render: c => `nº ${c.requisicoes?.numero} — ${c.requisicoes?.titulo || ''}` },
      { label: 'Pedido', render: c => c.numero_pedido || 's/ nº' }, { label: 'Valor', num: true, render: c => money(c.valor_total) },
      { label: '', render: c => badge(STATUS_PEDIDO[c.status]?.[0] || c.status, STATUS_PEDIDO[c.status]?.[1]) }], compras, c => { location.hash = '#/requisicoes/' + c.requisicao_id; })),
    devol.length ? h('div', { class: 'card' }, h('h2', {}, 'Devoluções'), table([
      { label: 'Data', render: d => dt(d.created_at) }, { label: 'Item', render: d => `${num(d.qtd)}× ${d.compra_itens?.descricao || ''}` }, { label: 'Motivo', key: 'motivo' },
      { label: 'Reembolso', render: d => `${REEMBOLSO[d.reembolso]} · ${money(d.valor)}` }, { label: '', render: d => badge(d.status === 'concluida' ? 'concluída' : 'aguardando', d.status === 'concluida' ? 'ok' : 'warn') }], devol)) : null);
}

export const STATUS_PEDIDO = {
  aguardando_retirada: ['Aguardando retirada', 'warn'], aguardando_entrega: ['Aguardando entrega', 'warn'],
  recebido_parcial: ['Recebido em parte', 'brand'], recebido: ['Recebido', 'ok'], cancelado: ['Cancelado', ''],
};
export const REEMBOLSO = { dinheiro: 'Loja devolve o dinheiro', credito_loja: 'Fica como crédito na loja', troca: 'Troca pelo mesmo item', nenhum: 'Sem reembolso' };

