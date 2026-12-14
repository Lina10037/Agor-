import { h, clear, dt, money, bytes, empty, erro, toast, btn, badge, table, formModal, hoje } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, ehAdm } from '../lib/state.js';

export default async function render(el) {
  if (!ehAdm()) return clear(el, empty('Área exclusiva do responsável da escola.', 'shield'));
  const [esc, uso, cobr] = await Promise.all([
    q(sb.from('escolas').select('*').eq('id', S.escola.id).single()), rpc('uso_escola'),
    q(sb.from('cobrancas').select('*').eq('escola_id', S.escola.id).neq('status', 'cancelada').order('vencimento', { ascending: false }).limit(24)),
  ]);
  const pedirMais = async () => {
    const v = await formModal('Pedir mais espaço ou membros', [
      { name: 'texto', label: 'O que a escola precisa?', type: 'textarea', required: true, value: `Gostaríamos de aumentar o plano. Hoje usamos ${bytes(uso.bytes)} de ${uso.cota_mb} MB e ${uso.membros} de ${uso.max_membros} membros.` },
    ], {}, { okLabel: 'Enviar para a Avaplix' });
    if (!v) return;
    try { const c = await q(sb.from('chamados').insert({ tipo: 'plano', assunto: 'Pedido de mais espaço/membros', texto: v.texto }).select().single());
      toast('Pedido enviado à Avaplix', 'ok'); location.hash = '#/suporte/' + c.id; } catch (e) { erro(e); }
  };
  const campos = {
    nome: h('input', { value: esc.nome }),
    telefone: h('input', { value: esc.telefone || '' }), cidade: h('input', { value: esc.cidade || '' }),
    cor: h('input', { type: 'color', value: esc.cor || '#2f6fed', style: { width: '80px', padding: '4px' } }),
    limite_aprovacao: h('input', { type: 'number', step: '0.01', value: esc.limite_aprovacao }),
  };
  const pct = Math.min(100, Math.round(uso.bytes / (uso.cota_mb * 1048576) * 100));
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Configurações da escola')),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' },
        h('label', { class: 'f' }, h('span', {}, 'Nome da escola'), campos.nome),
        h('p', { class: 'small' }, 'Responsável: ', h('b', {}, esc.responsavel || '—'), ' (troca só pela Avaplix)'),
        h('label', { class: 'f' }, h('span', {}, 'Telefone'), campos.telefone),
        h('label', { class: 'f' }, h('span', {}, 'Cidade'), campos.cidade),
        h('label', { class: 'f' }, h('span', {}, 'Cor do sistema'), campos.cor),
        h('label', { class: 'f' }, h('span', {}, 'Compras acima deste valor precisam da aprovação do responsável (R$)'), campos.limite_aprovacao),
        btn('Salvar', async () => {
          const dados = Object.fromEntries(Object.entries(campos).map(([k, i]) => [k, i.value.trim() || null]));
          dados.limite_aprovacao = Number(dados.limite_aprovacao || 0);
          if (!dados.nome) return toast('Informe o nome.', 'bad');
          try { await q(sb.from('escolas').update(dados).eq('id', esc.id)); Object.assign(S.escola, dados);
            document.documentElement.style.setProperty('--brand', dados.cor); toast('Configurações salvas', 'ok'); } catch (e) { erro(e); }
        }, 'primary')),
      h('div', { class: 'card' },
        h('h2', {}, `Plano ${uso.plano || 'personalizado'}`),
        h('p', {}, 'Código da escola (usado no login): ', h('b', {}, esc.codigo)),
        h('p', { class: 'small' }, `Mensalidade: ${money(esc.valor_mensal)}`),
        h('div', { class: 'small muted', style: { marginTop: '.8rem' } }, 'Arquivos'),
        h('div', { class: 'progress', style: { margin: '.35rem 0' } }, h('div', { style: { width: pct + '%', background: pct > 85 ? 'var(--bad)' : '' } })),
        h('p', { class: 'small muted' }, `${bytes(uso.bytes)} de ${uso.cota_mb} MB usados (${pct}%)`),
        h('div', { class: 'small muted' }, 'Membros'),
        h('div', { class: 'progress', style: { margin: '.35rem 0' } }, h('div', { style: { width: Math.min(100, Math.round(uso.membros / uso.max_membros * 100)) + '%' } })),
        h('p', { class: 'small muted' }, `${uso.membros} de ${uso.max_membros} membros ativos`),
        btn('Pedir mais espaço ou membros', pedirMais, 'primary'),
        h('p', { class: 'small muted', style: { marginTop: '.8rem' } }, `Limite de aprovação de compras: ${money(esc.limite_aprovacao)}. Plano, limites e responsável só a Avaplix altera.`))),
    h('div', { class: 'card', style: { marginTop: '.85rem' } }, h('h2', {}, 'Cobranças da Avaplix'),
      table([
        { label: 'Vencimento', render: c => dt(c.vencimento) }, { label: 'Descrição', key: 'descricao' },
        { label: 'Valor', num: true, render: c => money(c.valor) },
        { label: '', render: c => c.status === 'paga' ? badge('paga', 'ok') : badge(c.vencimento < hoje() ? 'vencida' : 'em aberto', c.vencimento < hoje() ? 'bad' : 'warn') },
      ], cobr)));
}
