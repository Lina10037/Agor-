import { h, clear, dt, empty, erro, toast, formModal, btn, badge, tabs, hoje } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S, pode, ehAdm, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { enviarAnexo, urlArquivoPorId } from '../lib/files.js';

// Faltas: avisar que vai faltar, justificar falta (com atestado) e análise pela Secretaria
const CTX = { reuniao: 'Reunião do grêmio', escola: 'Aula / escola', evento: 'Evento', outro: 'Outro' };
const ST = { enviada: ['Aguardando análise', 'warn'], aceita: ['Justificada', 'ok'], recusada: ['Não justificada', 'bad'] };
const analisa = () => pode('faltas') || ehAdm();

export default async function render(el, _a, aba) {
  const [lista, membros, reus] = await Promise.all([
    q(sb.from('faltas').select('*').order('data', { ascending: false }).limit(300)), membrosDaEscola(),
    q(sb.from('reunioes').select('id,titulo,data').order('data', { ascending: false }).limit(40))]);
  aba = aba || (analisa() && lista.some(f => f.status === 'enviada' && f.membro_id !== S.user.id) ? 'analisar' : 'minhas');
  const registrar = async tipo => {
    const v = await formModal(tipo === 'aviso' ? 'Avisar que vou faltar' : 'Justificar uma falta', [
      { name: 'contexto', label: 'Onde', type: 'select', required: true, options: Object.entries(CTX).map(([value, label]) => ({ value, label })) },
      { name: 'reuniao_id', label: 'Qual reunião (se for reunião)', type: 'select', options: reus.map(r => ({ value: r.id, label: `${dt(r.data)} — ${r.titulo}` })) },
      { name: 'data', label: 'Data da falta', type: 'date', required: true, value: hoje() },
      { name: 'motivo', label: 'Motivo', type: 'textarea', required: true },
      { name: 'atestado', label: 'Atestado ou comprovante (opcional; só você e a Secretaria veem)', type: 'file', accept: 'image/*,application/pdf' },
    ], { contexto: 'reuniao' }, { okLabel: 'Enviar' });
    if (!v) return;
    try {
      const { atestado, ...dados } = v;
      if (atestado) dados.atestado = (await enviarAnexo(atestado, 'atestado')).id;
      await q(sb.from('faltas').insert({ ...dados, tipo }));
      toast('Enviado para a Secretaria', 'ok'); render(el, [], 'minhas');
    } catch (e) { erro(e); }
  };
  const analisar = async f => {
    const v = await formModal(`Falta de ${nomeMembro(membros, f.membro_id)}`, [
      { name: 'status', label: 'Decisão', type: 'select', required: true, options: [{ value: 'aceita', label: 'Justificada' }, { value: 'recusada', label: 'Não justificada' }] },
      { name: 'analise', label: 'Observação', type: 'textarea' },
    ], { status: 'aceita' }, { okLabel: 'Salvar' });
    if (!v) return;
    try { await q(sb.from('faltas').update({ ...v, analisado_por: S.user.id }).eq('id', f.id)); render(el, [], 'analisar'); } catch (e) { erro(e); }
  };
  const grupos = { minhas: lista.filter(f => f.membro_id === S.user.id), analisar: lista.filter(f => f.status === 'enviada' && f.membro_id !== S.user.id), todas: lista };
  const abas = [['minhas', 'Minhas']];
  if (analisa()) abas.push(['analisar', `Para analisar (${grupos.analisar.length})`], ['todas', 'Todas']);
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Faltas'), h('div', { class: 'row' },
      btn('Vou faltar', () => registrar('aviso'), 'primary', 'bell'), btn('Justificar falta', () => registrar('justificativa'), '', 'doc'))),
    h('p', { class: 'small muted' }, 'Avise antes quando não puder ir a uma reunião, aula ou evento, ou justifique depois com atestado. A Secretaria analisa e registra.'),
    tabs(abas, aba, k => render(el, [], k)),
    grupos[aba].length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, grupos[aba].map(f => h('li', { class: analisa() && f.status === 'enviada' ? 'click' : '', onclick: analisa() && f.status === 'enviada' && f.membro_id !== S.user.id ? () => analisar(f) : null },
      h('div', { class: 'grow' },
        h('div', { class: 't' }, `${aba === 'minhas' ? '' : nomeMembro(membros, f.membro_id) + ' — '}${CTX[f.contexto]} em ${dt(f.data)}`),
        h('div', { class: 's' }, `${f.tipo === 'aviso' ? 'Aviso prévio' : 'Justificativa'} · ${f.motivo}`),
        f.analise ? h('div', { class: 's' }, '↳ ' + f.analise) : null),
      f.atestado ? h('button', { class: 'btn sm', onclick: e => { e.stopPropagation(); urlArquivoPorId(f.atestado).catch(erro); } }, 'Atestado') : null,
      badge(...ST[f.status]))))) : empty('Nada por aqui.', 'check'));
}
