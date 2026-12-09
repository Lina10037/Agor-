import { h, clear, dt, empty, erro, toast, formModal, btn, badge } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';

export default async function render(el) {
  const lista = await q(sb.from('chamados').select('*').order('created_at', { ascending: false }).limit(100));
  const novo = async () => {
    const v = await formModal('Falar com o suporte Agorê', [
      { name: 'assunto', label: 'Assunto', required: true, placeholder: 'ex.: Como fecho o caixa do PDV?' },
      { name: 'texto', label: 'Descreva o que aconteceu', type: 'textarea', required: true },
    ], {}, { okLabel: 'Enviar' });
    if (!v) return;
    try { await q(sb.from('chamados').insert(v)); toast('Chamado enviado. A equipe Agorê responde por aqui.', 'ok'); render(el); } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Suporte'), btn('Abrir chamado', novo, 'primary', 'plus')),
    h('p', { class: 'small muted' }, 'Dúvidas, problemas ou pedidos (como aumentar a cota de arquivos) vão direto para a empresa Agorê.'),
    lista.length ? h('div', { class: 'stack' }, lista.map(c => h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, c.assunto), badge(c.status, c.status === 'aberto' ? 'warn' : 'ok')),
      h('p', { style: { whiteSpace: 'pre-wrap' } }, c.texto), h('div', { class: 'small muted' }, dt(c.created_at, true)),
      c.resposta ? h('div', { class: 'card', style: { marginTop: '.6rem', background: 'var(--bg)' } }, h('b', {}, 'Resposta do suporte: '), h('span', { style: { whiteSpace: 'pre-wrap' } }, c.resposta)) : null)))
      : empty('Nenhum chamado aberto.', 'help'));
}
