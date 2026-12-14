import { h, clear, dt, money, erro, toast, formModal, btn, icon, badge, tabs, table, hoje } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, SETORES, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarArquivo, urlArquivoPorId } from '../lib/files.js';

const CATEGORIAS = ['geral', 'eventos', 'rifas', 'doacoes', 'vendas', 'patrocinio', 'compras', 'materiais', 'manutencao', 'patrimonio', 'despesas', 'transporte', 'premiacoes', 'fornecedores', 'outros'];

export default async function (el) {
  const corpo = h('div');
  const abrir = k => ({ lancamentos, balancete, dre, assembleia }[k])(corpo).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Caixa e balancete')),
    h('p', { class: 'small muted' }, 'O Agorê não recebe dinheiro: aqui a Tesouraria registra o que entrou e saiu. Lançamentos não podem ser apagados, só estornados.'),
    tabs([['lancamentos', 'Lançamentos'], ['balancete', 'Balancete mensal'], ['dre', 'DRE / resultado'], ['assembleia', 'Relatório de assembleia']], 'lancamentos', abrir), corpo);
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
      { name: 'competencia', label: 'Competência (mês a que se refere)', type: 'month', value: hoje().slice(0, 7) },
      { name: 'centro_custo', label: 'Centro de custo (setor)', type: 'select', options: Object.entries(SETORES).map(([value, label]) => ({ value, label })) },
      { name: 'fornecedor', label: 'Fornecedor / quem pagou ou recebeu' },
      { name: 'nota', label: 'Nota fiscal / comprovante (opcional)', type: 'file', accept: 'image/*,application/pdf' },
    ], { tipo: 'entrada', categoria: 'geral' });
    if (!v) return;
    try {
      const { nota, ...dados } = v;
      dados.competencia = dados.competencia ? dados.competencia + '-01' : null;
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
        h('div', { class: 'small muted' }, [l.categoria, l.origem, l.centro_custo && SETORES[l.centro_custo], l.fornecedor, l.criado_por && nomeMembro(membros, l.criado_por)].filter(Boolean).join(' · '))) },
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

// ---------- período ----------
function seletorPeriodo(aoMudar) {
  const ano = new Date().getFullYear();
  const ini = h('input', { type: 'date', value: `${ano}-01-01`, style: { maxWidth: '170px' } });
  const fim = h('input', { type: 'date', value: hoje(), style: { maxWidth: '170px' } });
  const base = h('select', { style: { width: 'auto' } }, h('option', { value: 'data' }, 'por data do pagamento'), h('option', { value: 'competencia' }, 'por competência'));
  const go = () => aoMudar(ini.value, fim.value, base.value);
  [ini, fim, base].forEach(i => { i.onchange = go; });
  return { el: h('div', { class: 'row', style: { marginBottom: '.8rem' } }, h('span', { class: 'muted' }, 'De'), ini, h('span', { class: 'muted' }, 'até'), fim, base), go };
}
async function doPeriodo(ini, fim, base) {
  const col = base === 'competencia' ? 'competencia' : 'data';
  const todos = await q(sb.from('lancamentos').select('*').order('data'));
  const dataDe = l => (base === 'competencia' ? (l.competencia || l.data) : l.data);
  return { todos, periodo: todos.filter(l => dataDe(l) >= ini && dataDe(l) <= fim), antes: todos.filter(l => dataDe(l) < ini), col };
}
const somar = (arr, t) => arr.filter(l => l.tipo === t).reduce((s, l) => s + Number(l.valor), 0);
const agrupar = (arr, t, campo) => {
  const m = {}; arr.filter(l => l.tipo === t).forEach(l => { const k = l[campo] || '(sem)'; m[k] = (m[k] || 0) + Number(l.valor); });
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
};

async function dre(el) {
  const out = h('div');
  const sp = seletorPeriodo(async (ini, fim, base) => {
    const { periodo } = await doPeriodo(ini, fim, base);
    const rec = somar(periodo, 'entrada'), desp = somar(periodo, 'saida');
    const bloco = (t, linhas, cor) => [h('tr', {}, h('th', { colspan: 2 }, t)), linhas.length ? linhas.map(([k, v]) => h('tr', {}, h('td', {}, SETORES[k] || k), h('td', { class: 'num', style: { color: cor } }, money(v)))) : h('tr', {}, h('td', { colspan: 2, class: 'muted' }, 'Nenhum'))];
    clear(out, h('div', { class: 'grid stats' },
      h('div', { class: 'card stat' }, h('div', { class: 'v', style: { color: 'var(--ok)' } }, money(rec)), h('div', { class: 'l' }, 'Receitas')),
      h('div', { class: 'card stat' }, h('div', { class: 'v', style: { color: 'var(--bad)' } }, money(desp)), h('div', { class: 'l' }, 'Despesas')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, money(rec - desp)), h('div', { class: 'l' }, rec - desp >= 0 ? 'Superávit' : 'Déficit'))),
      h('div', { class: 'grid c2', style: { marginTop: '.85rem' } },
        h('div', { class: 'card' }, h('h2', {}, 'Por categoria'), h('table', { class: 'tbl' }, h('tbody', {},
          bloco('Receitas', agrupar(periodo, 'entrada', 'categoria'), 'var(--ok)'), bloco('Despesas', agrupar(periodo, 'saida', 'categoria'), 'var(--bad)'),
          h('tr', {}, h('th', {}, 'Resultado do período'), h('th', { class: 'num' }, money(rec - desp)))))),
        h('div', { class: 'card' }, h('h2', {}, 'Despesas por centro de custo'), h('table', { class: 'tbl' }, h('tbody', {},
          bloco('Setores', agrupar(periodo, 'saida', 'centro_custo'), 'var(--bad)'))))));
  });
  clear(el, h('p', { class: 'small muted' }, 'Demonstração do resultado (receitas − despesas) calculada na hora a partir dos lançamentos. Estornos se anulam com o lançamento original.'), sp.el, out);
  sp.go();
}

async function assembleia(el) {
  const out = h('div');
  const sp = seletorPeriodo(async (ini, fim, base) => {
    const [{ periodo, antes }, bens, campanhas] = await Promise.all([doPeriodo(ini, fim, base),
      q(sb.from('bens').select('nome,plaqueta,valor,data_aquisicao').gte('data_aquisicao', ini).lte('data_aquisicao', fim)),
      q(sb.from('campanhas').select('nome,unidade,meta'))]);
    const saldoIni = somar(antes, 'entrada') - somar(antes, 'saida');
    const rec = somar(periodo, 'entrada'), desp = somar(periodo, 'saida');
    clear(out, h('div', { class: 'card' },
      h('p', {}, `Saldo inicial ${money(saldoIni)} · receitas ${money(rec)} · despesas ${money(desp)} · saldo final `, h('b', {}, money(saldoIni + rec - desp))),
      h('p', { class: 'small muted' }, `${periodo.length} lançamentos e ${bens.length} bem(ns) adquirido(s) no período.`),
      btn('Gerar PDF para a assembleia', () => pdfAssembleia({ ini, fim, saldoIni, rec, desp, periodo, bens, campanhas }), 'primary', 'down')));
  });
  clear(el, h('p', { class: 'small muted' }, 'Prestação de contas completa em um clique: saldo, receitas e despesas por categoria e por setor, todos os lançamentos e o patrimônio adquirido, com espaço para as assinaturas.'), sp.el, out);
  sp.go();
}

function pdfAssembleia({ ini, fim, saldoIni, rec, desp, periodo, bens }) {
  const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const tab = (t, linhas) => `<h3>${t}</h3><table>${linhas.map(([k, v]) => `<tr><td>${esc(SETORES[k] || k)}</td><td class="n">${money(v)}</td></tr>`).join('') || '<tr><td>Nenhum</td><td></td></tr>'}</table>`;
  const w = window.open('', '_blank');
  w.document.write(`<html><head><title>Prestação de contas</title><style>body{font-family:sans-serif;max-width:860px;margin:24px auto;padding:0 16px;font-size:13px}
  table{width:100%;border-collapse:collapse;margin-bottom:10px}td,th{border-bottom:1px solid #ccc;padding:5px;text-align:left}.n{text-align:right}h3{margin:18px 0 4px}
  .res{display:flex;gap:12px}.res div{flex:1;border:1px solid #ccc;border-radius:8px;padding:8px}.res b{display:block;font-size:17px}.ass{display:flex;gap:40px;margin-top:60px}.ass div{flex:1;border-top:1px solid #000;text-align:center;padding-top:4px}</style></head><body>
  <h2>${esc(S.escola.nome)} — Grêmio Estudantil</h2><h3 style="margin-top:0">Prestação de contas · ${dt(ini)} a ${dt(fim)}</h3>
  <div class="res"><div>Saldo inicial<b>${money(saldoIni)}</b></div><div>Receitas<b>${money(rec)}</b></div><div>Despesas<b>${money(desp)}</b></div><div>Saldo final<b>${money(saldoIni + rec - desp)}</b></div></div>
  ${tab('Receitas por categoria', agrupar(periodo, 'entrada', 'categoria'))}${tab('Despesas por categoria', agrupar(periodo, 'saida', 'categoria'))}${tab('Despesas por setor', agrupar(periodo, 'saida', 'centro_custo'))}
  <h3>Patrimônio adquirido no período</h3><table>${bens.map(b => `<tr><td>${esc(b.plaqueta || '')}</td><td>${esc(b.nome)}</td><td>${dt(b.data_aquisicao)}</td><td class="n">${money(b.valor)}</td></tr>`).join('') || '<tr><td>Nenhum</td></tr>'}</table>
  <h3>Todos os lançamentos</h3><table><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th class="n">Valor</th></tr>
  ${periodo.map(l => `<tr><td>${dt(l.data)}</td><td>${esc(l.descricao)}</td><td>${esc(l.categoria)}</td><td class="n">${l.tipo === 'entrada' ? '+' : '−'} ${money(l.valor)}</td></tr>`).join('')}</table>
  <div class="ass"><div>Tesoureiro(a)-Geral</div><div>Presidente</div><div>Conselho fiscal / direção</div></div>
  <script>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
}
