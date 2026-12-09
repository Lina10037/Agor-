import { h, clear, dt, money, erro, toast, formModal, btn, icon, badge, tabs, table, hoje } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarArquivo, urlArquivoPorId } from '../lib/files.js';

const CATEGORIAS = ['geral', 'eventos', 'rifas', 'doacoes', 'compras', 'materiais', 'transporte', 'premiacoes', 'outros'];

export default async function (el) {
  const corpo = h('div');
  const abrir = k => (k === 'balancete' ? balancete(corpo) : lancamentos(corpo)).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Caixa e balancete')),
    h('p', { class: 'small muted' }, 'O Agorê não recebe dinheiro: aqui a Tesouraria registra o que entrou e saiu. Lançamentos não podem ser apagados, só estornados.'),
    tabs([['lancamentos', 'Lançamentos'], ['balancete', 'Balancete mensal']], 'lancamentos', abrir), corpo);
  await abrir('lancamentos');
}

async function lancamentos(el) {
  const [lista, membros] = await Promise.all([
    q(sb.from('lancamentos').select('*').order('data', { ascending: false }).order('created_at', { ascending: false }).limit(500)),
    membrosDaEscola(),
  ]);
  const ent = lista.filter(l => l.tipo === 'entrada').reduce((s, l) => s + Number(l.valor), 0);
  const sai = lista.filter(l => l.tipo === 'saida').reduce((s, l) => s + Number(l.valor), 0);
  const novo = async () => {
    const v = await formModal('Novo lançamento', [
      { name: 'tipo', label: 'Tipo', type: 'select', required: true, options: [{ value: 'entrada', label: 'Entrada (dinheiro que entrou)' }, { value: 'saida', label: 'Saída (dinheiro que saiu)' }] },
      { name: 'valor', label: 'Valor (R$)', type: 'money', required: true, min: 0.01 },
      { name: 'descricao', label: 'Descrição', required: true, placeholder: 'ex.: Rifa da Páscoa' },
      { name: 'categoria', label: 'Categoria', type: 'select', required: true, options: CATEGORIAS.map(c => ({ value: c, label: c })) },
      { name: 'data', label: 'Data', type: 'date', required: true, value: hoje() },
      { name: 'nota', label: 'Nota fiscal / comprovante (opcional)', type: 'file', accept: 'image/*,application/pdf' },
    ], { tipo: 'entrada', categoria: 'geral' });
    if (!v) return;
    try {
      const { nota, ...dados } = v;
      if (nota) {
        const sala = (await q(sb.from('salas').select('id').eq('setor', 'tesouraria').maybeSingle()))?.id;
        if (!sala) throw new Error('Sala da Tesouraria não encontrada.');
        dados.nota_arquivo = (await enviarArquivo(nota, sala, { categoria: 'nota fiscal' })).id;
      }
      await q(sb.from('lancamentos').insert(dados));
      toast('Lançamento registrado', 'ok'); lancamentos(el);
    } catch (e) { erro(e); }
  };
  const estornar = async l => {
    const v = await formModal('Estornar lançamento', [{ name: 'motivo', label: 'Motivo do estorno', required: true }], {}, { okLabel: 'Estornar' });
    if (!v) return;
    try { await rpc('estornar_lancamento', { p_id: l.id, p_motivo: v.motivo }); toast('Estornado', 'ok'); lancamentos(el); } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'grid stats' },
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, money(ent - sai)), h('div', { class: 'l' }, 'Saldo atual')),
      h('div', { class: 'card stat' }, h('div', { class: 'v', style: { color: 'var(--ok)' } }, money(ent)), h('div', { class: 'l' }, 'Entradas')),
      h('div', { class: 'card stat' }, h('div', { class: 'v', style: { color: 'var(--bad)' } }, money(sai)), h('div', { class: 'l' }, 'Saídas'))),
    pode('caixa') ? h('div', { class: 'row', style: { margin: '.85rem 0' } }, btn('Novo lançamento', novo, 'primary', 'plus')) : h('div', { style: { height: '.85rem' } }),
    h('div', { class: 'card' }, table([
      { label: 'Data', render: l => dt(l.data) },
      { label: 'Descrição', render: l => h('div', {}, h('div', { style: { fontWeight: 600, textDecoration: l.estornado ? 'line-through' : '' } }, l.descricao),
        h('div', { class: 'small muted' }, `${l.categoria} · ${l.origem}${l.criado_por ? ' · ' + nomeMembro(membros, l.criado_por) : ''}`)) },
      { label: 'Valor', num: true, render: l => h('span', { style: { color: l.tipo === 'entrada' ? 'var(--ok)' : 'var(--bad)', fontWeight: 700 } }, (l.tipo === 'entrada' ? '+ ' : '− ') + money(l.valor)) },
      { label: '', render: l => h('div', { class: 'row' },
        l.nota_arquivo ? h('button', { class: 'btn sm', title: 'Ver nota', onclick: () => urlArquivoPorId(l.nota_arquivo).catch(erro) }, icon('file')) : null,
        l.estornado ? badge('estornado') : (pode('caixa') && l.origem !== 'estorno' ? h('button', { class: 'btn sm ghost', onclick: () => estornar(l) }, 'Estornar') : null)) },
    ], lista)));
}

async function balancete(el) {
  const sel = h('input', { type: 'month', value: hoje().slice(0, 7), style: { maxWidth: '200px' } });
  const out = h('div');
  const calc = async () => {
    const [ano, mes] = sel.value.split('-').map(Number);
    const ini = `${sel.value}-01`;
    const fim = mes === 12 ? `${ano + 1}-01-01` : `${ano}-${String(mes + 1).padStart(2, '0')}-01`;
    const [ant, doMes] = await Promise.all([
      q(sb.from('lancamentos').select('tipo,valor').lt('data', ini)),
      q(sb.from('lancamentos').select('*').gte('data', ini).lt('data', fim).order('data')),
    ]);
    const soma = (arr, t) => arr.filter(l => l.tipo === t).reduce((s, l) => s + Number(l.valor), 0);
    const saldoAnt = soma(ant, 'entrada') - soma(ant, 'saida');
    const ent = soma(doMes, 'entrada'), sai = soma(doMes, 'saida');
    const porCat = t => {
      const m = {}; doMes.filter(l => l.tipo === t).forEach(l => { m[l.categoria] = (m[l.categoria] || 0) + Number(l.valor); });
      return Object.entries(m).sort((a, b) => b[1] - a[1]);
    };
    const nomeMes = new Date(ano, mes - 1, 15).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const linhas = (titulo, arr) => [h('tr', {}, h('th', { colspan: 2 }, titulo)), arr.length ? arr.map(([c, v]) => h('tr', {}, h('td', {}, c), h('td', { class: 'num' }, money(v)))) : h('tr', {}, h('td', { colspan: 2, class: 'muted' }, 'Nenhum'))];
    clear(out, h('div', { class: 'card', id: 'balancete' },
      h('h2', {}, `Balancete de ${nomeMes}`), h('div', { class: 'small muted' }, `${S.escola.nome} — Grêmio Estudantil`),
      h('table', { class: 'tbl', style: { marginTop: '1rem' } }, h('tbody', {},
        h('tr', {}, h('td', {}, h('b', {}, 'Saldo do mês anterior')), h('td', { class: 'num' }, h('b', {}, money(saldoAnt)))),
        linhas('Entradas por categoria', porCat('entrada')),
        h('tr', {}, h('td', {}, 'Total de entradas'), h('td', { class: 'num', style: { color: 'var(--ok)' } }, money(ent))),
        linhas('Saídas por categoria', porCat('saida')),
        h('tr', {}, h('td', {}, 'Total de saídas'), h('td', { class: 'num', style: { color: 'var(--bad)' } }, money(sai))),
        h('tr', {}, h('td', {}, h('b', {}, 'Saldo final')), h('td', { class: 'num' }, h('b', {}, money(saldoAnt + ent - sai)))))),
      h('div', { class: 'row', style: { marginTop: '1rem' } }, btn('Imprimir / PDF', () => imprimir(nomeMes, saldoAnt, doMes, ent, sai), '', 'down'))));
  };
  sel.onchange = () => calc().catch(erro);
  clear(el, h('div', { class: 'row', style: { marginBottom: '.8rem' } }, h('span', { class: 'muted' }, 'Mês:'), sel), out);
  await calc();
}

function imprimir(nomeMes, saldoAnt, doMes, ent, sai) {
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const w = window.open('', '_blank');
  w.document.write(`<html><head><title>Balancete ${esc(nomeMes)}</title><style>body{font-family:sans-serif;max-width:760px;margin:30px auto;padding:0 16px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:6px;text-align:left}.n{text-align:right}</style></head><body>
  <h2>${esc(S.escola.nome)} — Grêmio Estudantil</h2><h3>Balancete de ${esc(nomeMes)}</h3>
  <table><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th class="n">Valor</th></tr>
  <tr><td></td><td><b>Saldo anterior</b></td><td></td><td class="n"><b>${money(saldoAnt)}</b></td></tr>
  ${doMes.map(l => `<tr><td>${dt(l.data)}</td><td>${esc(l.descricao)}</td><td>${esc(l.categoria)}</td><td class="n">${l.tipo === 'entrada' ? '+' : '−'} ${money(l.valor)}</td></tr>`).join('')}
  <tr><td></td><td>Entradas</td><td></td><td class="n">${money(ent)}</td></tr><tr><td></td><td>Saídas</td><td></td><td class="n">${money(sai)}</td></tr>
  <tr><td></td><td><b>Saldo final</b></td><td></td><td class="n"><b>${money(saldoAnt + ent - sai)}</b></td></tr></table>
  <p style="margin-top:60px">______________________________<br>Tesoureiro(a)-Geral</p><p>______________________________<br>Presidente</p>
  <script>window.print()<\/script></body></html>`);
  w.document.close();
}
