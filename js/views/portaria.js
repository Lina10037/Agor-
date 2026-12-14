import { h, clear, dt, empty, erro, btn, badge, confirmar, tabs, table, formModal, modal, toast } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { pode, ehAdm, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { iniciarLeitor, codigoDoQR } from '../lib/scanner.js';
import { TIPO_SOCIO } from '../lib/carteirinha.js';

// Portaria: controle de acesso com regras (verde libera, vermelho bloqueia com o motivo),
// presença em reuniões/eventos e registro de todas as entradas
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
let leitor = null;
const pararLeitor = () => { leitor?.parar(); leitor = null; };

export default async function (el) {
  if (!pode('portaria') && !ehAdm()) return clear(el, empty('Só quem é responsável pela portaria usa esta tela.', 'shield'));
  const corpo = h('div');
  const abrir = k => { pararLeitor(); return ({ acesso, presenca, registro, pontos }[k])(corpo).catch(e => clear(corpo, h('p', {}, e.message))); };
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Portaria')),
    tabs([['acesso', 'Validar entrada'], ['presenca', 'Presença em reunião/evento'], ['registro', 'Registro de entradas'], ['pontos', 'Regras de acesso']], 'acesso', abrir), corpo);
  await abrir('acesso');
  return pararLeitor;
}

function telaResultado(box, r) {
  clear(box, h('div', { style: { padding: '1.4rem 1rem', borderRadius: '18px', textAlign: 'center', color: '#fff', background: r.liberado ? '#1f9d55' : '#d64545' } },
    h('div', { style: { fontSize: '2.4rem', fontWeight: 900, lineHeight: 1 } }, r.liberado ? '✔ LIBERADO' : '✖ BLOQUEADO'),
    r.nome ? h('div', { style: { fontSize: '1.3rem', fontWeight: 700, marginTop: '.6rem' } }, r.nome) : null,
    r.nome ? h('div', {}, [TIPO_SOCIO[r.tipo], r.turma].filter(Boolean).join(' · ')) : null,
    h('div', { style: { marginTop: '.5rem', fontWeight: 600 } }, r.motivo)));
}

function buscaPorNome(acao, rotulo) {
  const busca = h('input', { placeholder: 'Buscar por nome…' });
  const achados = h('ul', { class: 'list' });
  let t;
  busca.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
    const s = busca.value.trim().replace(/[%,()]/g, '');
    if (s.length < 2) return clear(achados);
    const r = await q(sb.from('socios').select('id,nome,turma').ilike('nome', `%${s}%`).limit(12));
    clear(achados, r.map(x => h('li', {}, h('div', { class: 'grow' }, h('div', { class: 't' }, x.nome), h('div', { class: 's' }, x.turma || '')), btn(rotulo, () => acao(x.id), 'sm primary'))));
  }, 300); };
  return h('div', { class: 'card' }, h('h2', {}, 'Buscar por nome'), busca, achados);
}

function cartaoCamera(aoLer, extra) {
  const leitorBox = h('div');
  return h('div', { class: 'card' }, btn('Abrir / fechar câmera', async () => {
    if (leitor) { pararLeitor(); clear(leitorBox); return; }
    try { leitor = await iniciarLeitor(tx => aoLer(codigoDoQR(tx))); clear(leitorBox, leitor.el); }
    catch (e) { erro(new Error(e.name === 'NotAllowedError' ? 'Permita o uso da câmera para ler os QR Codes.' : e.message)); }
  }, 'primary block', 'pos'), h('div', { style: { marginTop: '.8rem' } }, leitorBox), extra);
}

async function acesso(el) {
  const pts = await q(sb.from('pontos_acesso').select('*').eq('ativo', true).order('nome'));
  if (!pts.length) return clear(el, empty('Cadastre um ponto de acesso (portão, quadra, auditório…) na aba "Regras de acesso".', 'shield'));
  const sel = h('select', { onchange: e => localStorage.setItem('agore_ponto', e.target.value) }, pts.map(p => h('option', { value: p.id, selected: p.id === localStorage.getItem('agore_ponto') }, p.nome)));
  const res = h('div', { style: { marginTop: '.8rem' } });
  const validar = async codigo => {
    try {
      const r = await rpc('validar_acesso', { p_codigo: codigo, p_ponto: sel.value });
      telaResultado(res, r);
      if (navigator.vibrate) navigator.vibrate(r.liberado ? 80 : [120, 80, 120]);
    } catch (e) { erro(e); }
  };
  clear(el, h('label', { class: 'f' }, h('span', {}, 'Ponto de acesso'), sel),
    h('div', { class: 'grid c2' }, cartaoCamera(validar, res), buscaPorNome(validar, 'Validar')));
}

async function presenca(el) {
  const desde = new Date(Date.now() - 2 * 864e5).toISOString();
  const [reus, evs] = await Promise.all([
    q(sb.from('reunioes').select('id,titulo,data').gte('data', desde).order('data').limit(30)),
    q(sb.from('eventos').select('id,nome,data').gte('data', desde).order('data').limit(30)),
  ]);
  const opcoes = [...reus.map(r => ({ v: 'r:' + r.id, l: `Reunião — ${r.titulo} (${dt(r.data, true)})` })), ...evs.map(e => ({ v: 'e:' + e.id, l: `Evento — ${e.nome} (${dt(e.data, true)})` }))];
  if (!opcoes.length) return clear(el, empty('Nenhuma reunião ou evento de hoje em diante. Marque um em Reuniões ou Eventos.', 'cal'));
  const sel = h('select', {}, opcoes.map(o => h('option', { value: o.v }, o.l)));
  const resultado = h('div'), listaBox = h('div');
  const alvo = () => { const [t, id] = sel.value.split(':'); return t === 'r' ? { p_reuniao: id, p_evento: null } : { p_reuniao: null, p_evento: id }; };
  const mostrar = (cls, txt) => clear(resultado, h('div', { class: 'leitor-res ' + cls }, txt));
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
  const registrar = async (codigo, metodo = 'qr') => {
    try {
      const r = await rpc('registrar_presenca', { p_codigo: codigo, ...alvo(), p_metodo: metodo });
      if (!r.ok) mostrar('bad', `✖ ${r.nome}: ${r.motivo}`);
      else if (r.repetido) mostrar('warn', `${r.nome} já estava confirmado(a)`);
      else mostrar('ok', `✔ ${r.nome}${r.turma ? ' · ' + r.turma : ''} — presença confirmada`);
      carregarLista();
    } catch (e) { mostrar('bad', e.message); }
  };
  sel.onchange = () => { clear(resultado); carregarLista(); };
  clear(el, h('label', { class: 'f' }, h('span', {}, 'Reunião ou evento'), sel),
    h('div', { class: 'grid c2' }, cartaoCamera(c => registrar(c, 'qr'), resultado), buscaPorNome(id => registrar(id, 'manual'), 'Confirmar')), listaBox);
  await carregarLista();
}

async function registro(el, dia) {
  dia = dia || new Date().toLocaleDateString('sv-SE');
  const ini = new Date(dia + 'T00:00:00'), fim = new Date(ini.getTime() + 864e5);
  const [lista, pts, membros] = await Promise.all([
    q(sb.from('acessos').select('*, socios(nome,turma,tipo)').gte('em', ini.toISOString()).lt('em', fim.toISOString()).order('em', { ascending: false }).limit(1000)),
    q(sb.from('pontos_acesso').select('id,nome')), membrosDaEscola()]);
  const lib = lista.filter(a => a.liberado).length;
  clear(el,
    h('div', { class: 'row', style: { marginBottom: '.8rem' } }, h('input', { type: 'date', value: dia, style: { maxWidth: '200px' }, onchange: e => registro(el, e.target.value) })),
    h('div', { class: 'grid stats' },
      h('div', { class: 'card stat' }, h('div', { class: 'v', style: { color: 'var(--ok)' } }, String(lib)), h('div', { class: 'l' }, 'Liberados')),
      h('div', { class: 'card stat' }, h('div', { class: 'v', style: { color: 'var(--bad)' } }, String(lista.length - lib)), h('div', { class: 'l' }, 'Bloqueados'))),
    h('div', { class: 'card', style: { marginTop: '.85rem' } }, table([
      { label: 'Hora', render: a => new Date(a.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) },
      { label: 'Pessoa', render: a => a.socios ? h('div', {}, a.socios.nome, h('div', { class: 'small muted' }, [TIPO_SOCIO[a.socios.tipo], a.socios.turma].filter(Boolean).join(' · '))) : h('span', { class: 'muted' }, 'código desconhecido') },
      { label: 'Ponto', render: a => pts.find(p => p.id === a.ponto_id)?.nome || '—' },
      { label: 'Resultado', render: a => h('div', {}, badge(a.liberado ? 'liberado' : 'bloqueado', a.liberado ? 'ok' : 'bad'), a.liberado ? null : h('div', { class: 'small muted' }, a.motivo)) },
      { label: 'Porteiro', render: a => nomeMembro(membros, a.por) },
    ], lista)));
}

async function pontos(el) {
  const lista = await q(sb.from('pontos_acesso').select('*').order('nome'));
  const editar = async p => {
    const v = await formModal(p ? 'Editar ponto de acesso' : 'Novo ponto de acesso', [
      { name: 'nome', label: 'Nome', required: true, placeholder: 'Portão principal, quadra, auditório…' },
      { name: 'hora_inicio', label: 'Abre às (vazio = dia todo)', type: 'time' }, { name: 'hora_fim', label: 'Fecha às', type: 'time' },
      { name: 'ativo', label: 'Ativo', type: 'checkbox', value: true },
    ], p ? { ...p, hora_inicio: p.hora_inicio?.slice(0, 5), hora_fim: p.hora_fim?.slice(0, 5) } : { ativo: true });
    if (!v) return;
    const tiposBox = h('div', { class: 'grid c3' }, Object.entries(TIPO_SOCIO).map(([k, l]) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: k, checked: (p?.tipos_permitidos || Object.keys(TIPO_SOCIO)).includes(k) }), l)));
    const diasBox = h('div', { class: 'row' }, DIAS.map((d, i) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: String(i), checked: (p?.dias || [1, 2, 3, 4, 5]).includes(i) }), d)));
    const ok = await modal('Quem pode entrar e quando', h('div', {}, h('div', { class: 'small muted' }, 'Tipos de pessoa liberados'), tiposBox,
      h('div', { class: 'small muted', style: { marginTop: '.8rem' } }, 'Dias permitidos'), diasBox),
      { actions: [{ label: 'Cancelar', value: false }, { label: 'Salvar', cls: 'primary', value: true }] });
    if (!ok) return;
    v.tipos_permitidos = [...tiposBox.querySelectorAll('input:checked')].map(i => i.value);
    v.dias = [...diasBox.querySelectorAll('input:checked')].map(i => Number(i.value));
    try { if (p) await q(sb.from('pontos_acesso').update(v).eq('id', p.id)); else await q(sb.from('pontos_acesso').insert(v)); toast('Regras salvas', 'ok'); pontos(el); } catch (e) { erro(e); }
  };
  clear(el,
    h('p', { class: 'small muted' }, 'Defina quem pode entrar em cada ponto e em quais dias e horários. Carteirinha inativa, vencida ou bloqueada (em Cadastro) é recusada automaticamente, com o motivo na tela. Toda tentativa fica no registro.'),
    h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Novo ponto de acesso', () => editar(null), 'primary', 'plus')),
    h('div', { class: 'card' }, table([
      { label: 'Ponto', key: 'nome' },
      { label: 'Quem entra', render: p => p.tipos_permitidos.map(t => TIPO_SOCIO[t]).join(', ') },
      { label: 'Quando', render: p => `${p.dias.map(d => DIAS[d]).join(' ')}${p.hora_inicio ? ` · ${p.hora_inicio.slice(0, 5)}–${(p.hora_fim || '23:59').slice(0, 5)}` : ' · dia todo'}` },
      { label: '', render: p => p.ativo ? badge('ativo', 'ok') : badge('inativo') },
    ], lista, editar)));
}
