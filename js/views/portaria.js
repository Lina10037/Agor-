import { h, clear, dt, empty, erro, btn, badge, confirmar } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { pode, ehAdm } from '../lib/state.js';
import { iniciarLeitor, codigoDoQR } from '../lib/scanner.js';

// Portaria: confirma presença em reuniões e eventos pelo QR da carteirinha ou pela busca por nome
export default async function (el) {
  if (!pode('portaria') && !ehAdm()) return clear(el, empty('Só quem é responsável pela portaria usa esta tela.', 'shield'));
  const desde = new Date(Date.now() - 2 * 864e5).toISOString();
  const [reus, evs] = await Promise.all([
    q(sb.from('reunioes').select('id,titulo,data').gte('data', desde).order('data').limit(30)),
    q(sb.from('eventos').select('id,nome,data').gte('data', desde).order('data').limit(30)),
  ]);
  const opcoes = [...reus.map(r => ({ v: 'r:' + r.id, l: `Reunião — ${r.titulo} (${dt(r.data, true)})` })), ...evs.map(e => ({ v: 'e:' + e.id, l: `Evento — ${e.nome} (${dt(e.data, true)})` }))];
  if (!opcoes.length) return clear(el, h('div', { class: 'head' }, h('h1', {}, 'Portaria')), empty('Nenhuma reunião ou evento de hoje em diante. Marque um em Reuniões ou Eventos.', 'cal'));
  const sel = h('select', {}, opcoes.map(o => h('option', { value: o.v }, o.l)));
  const resultado = h('div');
  const listaBox = h('div');
  const leitorBox = h('div');
  let leitor = null;
  const alvo = () => { const [t, id] = sel.value.split(':'); return t === 'r' ? { p_reuniao: id, p_evento: null } : { p_reuniao: null, p_evento: id }; };

  const mostrar = (cls, txt) => clear(resultado, h('div', { class: 'leitor-res ' + cls }, txt));
  const registrar = async (codigo, metodo) => {
    try {
      const r = await rpc('registrar_presenca', { p_codigo: codigo, ...alvo(), p_metodo: metodo });
      if (!r.ok) mostrar('bad', `✖ ${r.nome}: ${r.motivo}`);
      else if (r.repetido) mostrar('warn', `${r.nome} já estava confirmado(a)`);
      else mostrar('ok', `✔ ${r.nome}${r.turma ? ' · ' + r.turma : ''} — presença confirmada`);
      carregarLista();
    } catch (e) { mostrar('bad', e.message); }
  };
  const carregarLista = async () => {
    const a = alvo();
    let qy = sb.from('presencas').select('id,em,metodo,socios(nome,turma)').order('em', { ascending: false });
    qy = a.p_reuniao ? qy.eq('reuniao_id', a.p_reuniao) : qy.eq('evento_id', a.p_evento);
    const lst = await q(qy);
    clear(listaBox, h('div', { class: 'card' }, h('h2', {}, `Presentes (${lst.length})`),
      lst.length ? h('ul', { class: 'list' }, lst.map(p => h('li', {},
        h('div', { class: 'grow' }, h('div', { class: 't' }, p.socios?.nome), h('div', { class: 's' }, `${p.socios?.turma || ''} · ${dt(p.em, true)}`)),
        badge(p.metodo === 'qr' ? 'QR' : 'manual'),
        h('button', { class: 'btn sm ghost', title: 'Remover', onclick: async () => {
          if (await confirmar(`Remover a presença de ${p.socios?.nome}?`, 'Remover', 'bad')) { await q(sb.from('presencas').delete().eq('id', p.id)); carregarLista(); }
        } }, '×')))) : empty('Ninguém confirmado ainda.', 'users')));
  };
  const abrirCamera = async () => {
    if (leitor) { leitor.parar(); leitor = null; clear(leitorBox); return; }
    try {
      leitor = await iniciarLeitor(t => registrar(codigoDoQR(t), 'qr'));
      clear(leitorBox, leitor.el);
    } catch (e) { erro(new Error(e.name === 'NotAllowedError' ? 'Permita o uso da câmera para ler os QR Codes.' : e.message)); }
  };
  const busca = h('input', { placeholder: 'Buscar por nome ou turma…' });
  const achados = h('ul', { class: 'list' });
  let timer;
  busca.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const t = busca.value.trim();
      if (t.length < 2) return clear(achados);
      const r = await q(sb.from('socios').select('id,nome,turma,ativo').or(`nome.ilike.%${t.replace(/[%,()]/g, '')}%,turma.ilike.%${t.replace(/[%,()]/g, '')}%`).limit(12));
      clear(achados, r.map(s => h('li', {}, h('div', { class: 'grow' }, h('div', { class: 't' }, s.nome), h('div', { class: 's' }, s.turma || '')),
        btn('Confirmar', () => registrar(s.id, 'manual'), 'sm ok'))));
    }, 300);
  };
  sel.onchange = () => { clear(resultado); carregarLista(); };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Portaria')),
    h('label', { class: 'f' }, h('span', {}, 'Reunião ou evento'), sel),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('h2', {}, 'Ler QR da carteirinha'),
        btn('Abrir / fechar câmera', abrirCamera, 'primary block', 'pos'), h('div', { style: { marginTop: '.8rem' } }, leitorBox), resultado),
      h('div', { class: 'card' }, h('h2', {}, 'Buscar por nome'), busca, achados)),
    listaBox);
  await carregarLista();
  return () => leitor?.parar();
}
