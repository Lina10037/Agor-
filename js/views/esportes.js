import { h, clear, dt, empty, erro, toast, formModal, confirmar, btn, icon, badge, tabs, table } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { pode } from '../lib/state.js';

const ST = { inscricoes: ['Inscrições', 'warn'], andamento: ['Em andamento', 'brand'], encerrado: ['Encerrado', 'ok'] };

export default async function render(el, args) {
  if (args?.[0]) return torneio(el, args[0]);
  const lista = await q(sb.from('torneios').select('*').order('created_at', { ascending: false }));
  const novo = async () => {
    const v = await formModal('Novo campeonato', [
      { name: 'nome', label: 'Nome', required: true, placeholder: 'ex.: Interclasse 2027' },
      { name: 'modalidade', label: 'Modalidade', required: true, placeholder: 'Futsal, vôlei, xadrez…' },
      { name: 'formato', label: 'Formato', type: 'select', required: true, options: [{ value: 'pontos', label: 'Pontos corridos (todos contra todos)' }, { value: 'mata_mata', label: 'Mata-mata (eliminatório)' }] },
    ], { formato: 'pontos' });
    if (!v) return;
    try { const t = await q(sb.from('torneios').insert(v).select().single()); location.hash = '#/esportes/' + t.id; } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Esportes e campeonatos'), pode('esportes') ? btn('Novo campeonato', novo, 'primary', 'plus') : null),
    lista.length ? h('div', { class: 'grid c2' }, lista.map(t => h('a', { class: 'tile', href: '#/esportes/' + t.id },
      icon('ball'), h('div', {}, t.nome, h('div', { class: 'small muted', style: { fontWeight: 400 } }, `${t.modalidade} · ${t.formato === 'pontos' ? 'pontos corridos' : 'mata-mata'}`)),
      badge(...ST[t.status])))) : empty('Nenhum campeonato criado.', 'ball'));
}

async function torneio(el, id) {
  const t = await q(sb.from('torneios').select('*').eq('id', id).maybeSingle());
  if (!t) return clear(el, empty('Campeonato não encontrado.'));
  const corpo = h('div');
  let aba = 'jogos';
  let canal = null;
  const recarregar = async () => {
    const [times, jogos] = await Promise.all([
      q(sb.from('times').select('*').eq('torneio_id', id).order('nome')),
      q(sb.from('partidas').select('*').eq('torneio_id', id).order('rodada').order('data', { nullsFirst: false })),
    ]);
    const ctx = { t, times, jogos, nome: tid => times.find(x => x.id === tid)?.nome || 'A definir', recarregar };
    if (aba === 'times') timesView(corpo, ctx);
    if (aba === 'jogos') jogosView(corpo, ctx);
    if (aba === 'tabela') tabelaView(corpo, ctx);
  };
  const g = pode('esportes');
  clear(el,
    h('a', { href: '#/esportes', class: 'small' }, '‹ Campeonatos'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, t.nome), h('div', { class: 'muted small' }, `${t.modalidade} · ${t.formato === 'pontos' ? 'pontos corridos' : 'mata-mata'}`)),
      h('div', { class: 'row' }, badge(...ST[t.status]),
        g ? h('select', { style: { width: 'auto' }, onchange: async e => { await q(sb.from('torneios').update({ status: e.target.value }).eq('id', id)); t.status = e.target.value; toast('Status atualizado', 'ok'); } },
          Object.entries(ST).map(([k, [l]]) => h('option', { value: k, selected: k === t.status }, l))) : null,
        g ? h('button', { class: 'btn sm ghost', onclick: async () => {
          if (await confirmar('Apagar este campeonato com todos os times e jogos?', 'Apagar', 'bad')) { await q(sb.from('torneios').delete().eq('id', id)); location.hash = '#/esportes'; }
        } }, icon('trash')) : null)),
    tabs([['jogos', 'Jogos e placar'], ['tabela', t.formato === 'pontos' ? 'Classificação' : 'Chave'], ['times', 'Times']], aba, k => { aba = k; recarregar().catch(erro); }),
    corpo);
  await recarregar();
  // placar em tempo real só enquanto a tela está aberta
  canal = sb.channel('torneio-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'partidas', filter: 'torneio_id=eq.' + id }, () => recarregar().catch(() => {}))
    .subscribe();
  return () => sb.removeChannel(canal);
}

function timesView(el, { t, times, recarregar }) {
  const g = pode('esportes');
  const editar = async tm => {
    const v = await formModal(tm ? 'Editar time' : 'Inscrever time', [
      { name: 'nome', label: 'Nome do time', required: true }, { name: 'turma', label: 'Turma' }, { name: 'responsavel', label: 'Responsável / capitão' },
    ], tm || {});
    if (!v) return;
    try { if (tm) await q(sb.from('times').update(v).eq('id', tm.id)); else await q(sb.from('times').insert({ ...v, torneio_id: t.id })); recarregar(); } catch (e) { erro(e); }
  };
  clear(el, g ? h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Inscrever time', () => editar(null), 'primary', 'plus')) : null,
    h('div', { class: 'card' }, table([
      { label: 'Time', key: 'nome' }, { label: 'Turma', key: 'turma' }, { label: 'Responsável', key: 'responsavel' },
      g ? { label: '', render: tm => h('button', { class: 'btn sm ghost', onclick: async e => {
        e.stopPropagation();
        if (await confirmar(`Remover ${tm.nome}?`, 'Remover', 'bad')) { await q(sb.from('times').delete().eq('id', tm.id)); recarregar(); }
      } }, icon('trash')) } : null,
    ].filter(Boolean), times, g ? editar : null)));
}

// Todos contra todos (método do círculo)
function roundRobin(ids) {
  const arr = [...ids]; if (arr.length % 2) arr.push(null);
  const n = arr.length, rodadas = [];
  for (let r = 0; r < n - 1; r++) {
    const jogos = [];
    for (let i = 0; i < n / 2; i++) { const a = arr[i], b = arr[n - 1 - i]; if (a && b) jogos.push([a, b]); }
    rodadas.push(jogos);
    arr.splice(1, 0, arr.pop());
  }
  return rodadas;
}
const embaralhar = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

function jogosView(el, ctx) {
  const { t, times, jogos, nome, recarregar } = ctx;
  const g = pode('esportes');
  const gerar = async () => {
    if (times.length < 2) return toast('Inscreva pelo menos 2 times.', 'bad');
    if (jogos.length && !await confirmar('Já existem jogos. Gerar de novo apaga os atuais. Continuar?', 'Gerar', 'bad')) return;
    try {
      if (jogos.length) await q(sb.from('partidas').delete().eq('torneio_id', t.id));
      let linhas = [];
      if (t.formato === 'pontos') roundRobin(times.map(x => x.id)).forEach((js, i) => js.forEach(([a, b]) => linhas.push({ torneio_id: t.id, rodada: i + 1, time_a: a, time_b: b })));
      else {
        const ids = embaralhar(times.map(x => x.id));
        for (let i = 0; i < ids.length; i += 2) linhas.push({ torneio_id: t.id, rodada: 1, time_a: ids[i], time_b: ids[i + 1] || null, status: ids[i + 1] ? 'agendada' : 'encerrada' });
      }
      await q(sb.from('partidas').insert(linhas));
      await q(sb.from('torneios').update({ status: 'andamento' }).eq('id', t.id));
      toast('Tabela de jogos gerada', 'ok'); recarregar();
    } catch (e) { erro(e); }
  };
  const proximaFase = async () => {
    const ult = Math.max(...jogos.map(j => j.rodada));
    const fase = jogos.filter(j => j.rodada === ult);
    if (fase.some(j => j.status !== 'encerrada')) return toast('Encerre todos os jogos desta fase primeiro.', 'bad');
    const venc = fase.map(j => !j.time_b ? j.time_a : (j.gols_a > j.gols_b ? j.time_a : j.gols_b > j.gols_a ? j.time_b : null));
    if (venc.includes(null)) return toast('Há empate em algum jogo. Coloque o placar dos pênaltis para definir o vencedor.', 'bad');
    if (venc.length === 1) return toast(`Campeão: ${nome(venc[0])}! 🏆`, 'ok');
    const linhas = [];
    for (let i = 0; i < venc.length; i += 2) linhas.push({ torneio_id: t.id, rodada: ult + 1, time_a: venc[i], time_b: venc[i + 1] || null, status: venc[i + 1] ? 'agendada' : 'encerrada' });
    try { await q(sb.from('partidas').insert(linhas)); toast('Próxima fase gerada', 'ok'); recarregar(); } catch (e) { erro(e); }
  };
  const placar = async (j, campo, delta) => {
    const v = Math.max(0, (j[campo] || 0) + delta);
    try { await q(sb.from('partidas').update({ [campo]: v, status: j.status === 'agendada' ? 'ao_vivo' : j.status }).eq('id', j.id)); j[campo] = v; recarregar(); } catch (e) { erro(e); }
  };
  const agendar = async j => {
    const v = await formModal('Data e local do jogo', [{ name: 'data', label: 'Data e hora', type: 'datetime-local' }, { name: 'local', label: 'Local' }], j);
    if (!v) return;
    try { await q(sb.from('partidas').update(v).eq('id', j.id)); recarregar(); } catch (e) { erro(e); }
  };
  const rodadas = [...new Set(jogos.map(j => j.rodada))];
  const nomeRodada = r => t.formato === 'pontos' ? `Rodada ${r}` : (() => {
    const n = jogos.filter(j => j.rodada === r).length;
    return n === 1 ? 'Final' : n === 2 ? 'Semifinal' : n <= 4 ? 'Quartas de final' : `Fase ${r}`;
  })();
  clear(el,
    g ? h('div', { class: 'row', style: { marginBottom: '.8rem' } },
      btn(jogos.length ? 'Gerar tabela de novo' : 'Gerar tabela de jogos', gerar, jogos.length ? '' : 'primary', 'refresh'),
      t.formato === 'mata_mata' && jogos.length ? btn('Gerar próxima fase', proximaFase, 'primary') : null) : null,
    jogos.length ? rodadas.map(r => h('div', { class: 'card' }, h('h2', {}, nomeRodada(r)),
      h('ul', { class: 'list' }, jogos.filter(j => j.rodada === r).map(j => h('li', { style: { flexWrap: 'wrap' } },
        h('div', { class: 'grow' },
          h('div', { class: 'row', style: { fontWeight: 700, fontSize: '1.05rem' } },
            h('span', { class: 'grow' }, nome(j.time_a)),
            j.time_b ? [
              g ? h('button', { class: 'btn sm', onclick: () => placar(j, 'gols_a', -1) }, '−') : null,
              h('span', { style: { minWidth: '68px', textAlign: 'center' } }, `${j.gols_a ?? '-'} x ${j.gols_b ?? '-'}`),
              g ? h('button', { class: 'btn sm', onclick: () => placar(j, 'gols_a', 1) }, '+A') : null,
              g ? h('button', { class: 'btn sm', onclick: () => placar(j, 'gols_b', 1) }, '+B') : null,
              g ? h('button', { class: 'btn sm', onclick: () => placar(j, 'gols_b', -1) }, '−') : null,
            ] : h('span', { class: 'muted small' }, 'passa direto'),
            h('span', { class: 'grow', style: { textAlign: 'right' } }, j.time_b ? nome(j.time_b) : '')),
          h('div', { class: 'row small muted', style: { marginTop: '.3rem' } },
            j.status === 'ao_vivo' ? badge('AO VIVO', 'bad') : j.status === 'encerrada' ? badge('encerrado', 'ok') : badge('agendado'),
            j.data ? dt(j.data, true) : 'sem data', j.local ? ' · ' + j.local : '',
            g && j.time_b ? [
              h('button', { class: 'btn sm ghost', onclick: () => agendar(j) }, 'Agendar'),
              j.status !== 'encerrada' ? h('button', { class: 'btn sm ghost', onclick: async () => { await q(sb.from('partidas').update({ status: 'encerrada', gols_a: j.gols_a ?? 0, gols_b: j.gols_b ?? 0 }).eq('id', j.id)); recarregar(); } }, 'Encerrar')
                : h('button', { class: 'btn sm ghost', onclick: async () => { await q(sb.from('partidas').update({ status: 'ao_vivo' }).eq('id', j.id)); recarregar(); } }, 'Reabrir'),
            ] : null))))))) : h('div', { class: 'card' }, empty('Os jogos aparecem aqui depois de gerar a tabela.', 'ball')));
}

function tabelaView(el, { t, times, jogos, nome }) {
  if (t.formato === 'mata_mata') {
    const rodadas = [...new Set(jogos.map(j => j.rodada))];
    return clear(el, rodadas.length ? h('div', { class: 'scroll-x' }, h('div', { class: 'row', style: { alignItems: 'stretch', flexWrap: 'nowrap', gap: '1rem' } },
      rodadas.map(r => h('div', { class: 'card', style: { minWidth: '220px' } }, h('h3', {}, `Fase ${r}`),
        jogos.filter(j => j.rodada === r).map(j => h('div', { class: 'kcard' },
          h('div', { class: 'row between' }, h('span', {}, nome(j.time_a)), h('b', {}, j.gols_a ?? '')),
          h('div', { class: 'row between' }, h('span', {}, j.time_b ? nome(j.time_b) : '—'), h('b', {}, j.gols_b ?? '')))))))) : empty('Gere os jogos para ver a chave.', 'ball'));
  }
  const tab = Object.fromEntries(times.map(x => [x.id, { id: x.id, nome: x.nome, J: 0, V: 0, E: 0, D: 0, GP: 0, GC: 0, P: 0 }]));
  jogos.filter(j => j.status === 'encerrada' && j.time_b && tab[j.time_a] && tab[j.time_b]).forEach(j => {
    const a = tab[j.time_a], b = tab[j.time_b], ga = j.gols_a || 0, gb = j.gols_b || 0;
    a.J++; b.J++; a.GP += ga; a.GC += gb; b.GP += gb; b.GC += ga;
    if (ga > gb) { a.V++; b.D++; a.P += 3; } else if (gb > ga) { b.V++; a.D++; b.P += 3; } else { a.E++; b.E++; a.P++; b.P++; }
  });
  const linhas = Object.values(tab).sort((x, y) => y.P - x.P || y.V - x.V || (y.GP - y.GC) - (x.GP - x.GC) || y.GP - x.GP);
  clear(el, h('div', { class: 'card' }, table([
    { label: '#', render: r => linhas.indexOf(r) + 1 }, { label: 'Time', key: 'nome' },
    { label: 'P', num: true, render: r => h('b', {}, r.P) }, { label: 'J', num: true, key: 'J' }, { label: 'V', num: true, key: 'V' },
    { label: 'E', num: true, key: 'E' }, { label: 'D', num: true, key: 'D' }, { label: 'SG', num: true, render: r => r.GP - r.GC },
  ], linhas), h('p', { class: 'small muted' }, 'Vitória 3 pontos, empate 1. Só jogos encerrados contam.')));
}
