import { h, clear, dt, empty, erro, toast, formModal, btn, badge } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S } from '../lib/state.js';

export const TIPOS = { duvida: 'Dúvida (como usar)', problema: 'Problema / defeito / erro — abre O.S. de suporte', sugestao: 'Sugestão de melhoria', plano: 'Mais espaço ou membros (plano)', financeiro: 'Cobrança', outro: 'Outro' };
export const STATUS = { aberto: ['Aguardando Avaplix', 'warn'], em_atendimento: ['Em atendimento', 'brand'], respondido: ['Respondido', 'ok'], fechado: ['Fechado', ''] };

// Conversa de um ticket (usada pela escola e pela Avaplix)
export async function conversa(el, ch, { equipe = false, aoMudar } = {}) {
  const msgs = await q(sb.from('chamado_mensagens').select('*').eq('chamado_id', ch.id).order('created_at'));
  const input = h('textarea', { placeholder: equipe ? 'Resposta para a escola…' : 'Escreva para a Avaplix…', style: { minHeight: '80px' } });
  const bolha = (texto, daEquipe, quando) => h('div', { class: 'msg' + (daEquipe === equipe ? ' me' : '') },
    h('div', { class: 'a' }, daEquipe ? 'Avaplix' : 'Escola'), h('div', { style: { whiteSpace: 'pre-wrap' } }, texto), h('div', { class: 'w' }, dt(quando, true)));
  clear(el,
    h('div', { class: 'thread' },
      bolha(ch.texto, false, ch.created_at),
      ch.resposta ? bolha(ch.resposta, true, ch.updated_at || ch.created_at) : null,
      msgs.map(m => bolha(m.texto, m.da_equipe, m.created_at))),
    ch.status === 'fechado' && !equipe ? h('p', { class: 'small muted' }, 'Este ticket foi fechado. Escreva abaixo para reabrir.') : null,
    h('div', { style: { marginTop: '.8rem' } }, input),
    h('div', { class: 'row', style: { marginTop: '.5rem', justifyContent: 'flex-end' } }, btn('Enviar', async () => {
      const texto = input.value.trim(); if (!texto) return;
      try {
        await q(sb.from('chamado_mensagens').insert({ chamado_id: ch.id, escola_id: ch.escola_id, texto, da_equipe: equipe }));
        toast('Mensagem enviada', 'ok');
        const atual = await q(sb.from('chamados').select('*').eq('id', ch.id).single());
        Object.assign(ch, atual);
        conversa(el, ch, { equipe, aoMudar }); aoMudar?.();
      } catch (e) { erro(e); }
    }, 'primary', 'send')));
}

export default async function render(el, args) {
  if (args?.[0]) return detalhe(el, args[0]);
  const lista = await q(sb.from('chamados').select('*').order('updated_at', { ascending: false }).limit(100));
  const novo = async (tipo = 'duvida') => {
    const v = await formModal('Abrir ticket com a Avaplix', [
      { name: 'tipo', label: 'Assunto', type: 'select', required: true, options: Object.entries(TIPOS).map(([value, label]) => ({ value, label })) },
      { name: 'assunto', label: 'Título', required: true, placeholder: 'ex.: Como fecho o caixa do PDV?' },
      { name: 'texto', label: 'Descreva o que precisa', type: 'textarea', required: true },
    ], { tipo }, { okLabel: 'Enviar' });
    if (!v) return;
    try {
      const c = await q(sb.from('chamados').insert(v).select().single());
      toast(v.tipo === 'problema' ? 'Ticket enviado e O.S. de suporte aberta. Um técnico vai atender.' : v.tipo === 'sugestao' ? 'Obrigado pela sugestão!' : 'Ticket enviado. A Avaplix responde por aqui.', 'ok');
      location.hash = '#/suporte/' + c.id;
    }
    catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Suporte Avaplix'), btn('Abrir ticket', () => novo(), 'primary', 'plus')),
    h('div', { class: 'row', style: { marginBottom: '.6rem' } }, btn('Enviar sugestão', () => novo('sugestao'), '', 'star'), btn('Relatar problema', () => novo('problema'), '', 'gear')),
    h('p', { class: 'small muted' }, 'Dúvida: a Avaplix responde por aqui. Problema ou defeito: abre automaticamente uma O.S. de suporte e um técnico atende. Sugestão: vai para a equipe avaliar.'),
    lista.length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, lista.map(c => h('li', { class: 'click', onclick: () => { location.hash = '#/suporte/' + c.id; } },
      h('div', { class: 'grow' }, h('div', { class: 't' }, c.assunto), h('div', { class: 's' }, `${TIPOS[c.tipo] || c.tipo} · ${dt(c.updated_at || c.created_at, true)}`)),
      badge(...STATUS[c.status]))))) : empty('Nenhum ticket aberto.', 'help'));
}

async function detalhe(el, id) {
  const ch = await q(sb.from('chamados').select('*').eq('id', id).maybeSingle());
  if (!ch) return clear(el, empty('Ticket não encontrado.'));
  const corpo = h('div');
  const oss = await q(sb.from('os_suporte').select('numero,status,titulo').eq('chamado_id', id));
  clear(el, h('a', { href: '#/suporte', class: 'small' }, '‹ Suporte'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, ch.assunto), h('div', { class: 'small muted' }, `${TIPOS[ch.tipo] || ''} · aberto em ${dt(ch.created_at, true)}${S.tecnico ? ' · (você está como técnico)' : ''}`)),
      badge(...STATUS[ch.status])),
    oss.length ? h('div', { class: 'card' }, oss.map(o => h('div', {}, h('b', {}, `O.S. de suporte nº ${o.numero}`), ' — ', o.status === 'concluida' ? 'concluída' : o.status === 'em_atendimento' ? 'em atendimento' : 'aberta'))) : null,
    h('div', { class: 'card' }, corpo));
  await conversa(corpo, ch);
}
