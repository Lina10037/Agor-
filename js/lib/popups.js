// Pop-ups da Avaplix (manutenção, aviso, cobrança, notificação, atualização) e alerta de cobrança vencida
import { h, modal, money, dt } from './ui.js';
import { sb, q } from './supa.js';
import { S } from './state.js';

export const TIPOS_POPUP = {
  manutencao: ['🛠', 'Manutenção programada', '#d98b06'], aviso: ['📢', 'Aviso', '#2f6fed'], cobranca: ['💳', 'Cobrança', '#d64545'],
  notificacao: ['🔔', 'Notificação', '#2f6fed'], atualizacao: ['✨', 'Novidades / atualização', '#1f9d55'], outro: ['ℹ️', 'Informação', '#66708a'],
};

function corpo(p) {
  const [ic, rot, cor] = TIPOS_POPUP[p.tipo] || TIPOS_POPUP.outro;
  return h('div', {},
    h('div', { style: { display: 'flex', gap: '.6rem', alignItems: 'center', marginBottom: '.6rem' } },
      h('div', { style: { fontSize: '1.8rem' } }, ic), h('span', { class: 'badge', style: { background: cor, color: '#fff', borderColor: 'transparent' } }, rot)),
    h('p', { style: { whiteSpace: 'pre-wrap', fontSize: '1.02rem' } }, p.mensagem),
    p.fim ? h('p', { class: 'small muted' }, `Até ${dt(p.fim, true)}`) : null,
    p.link ? h('a', { href: p.link, target: '_blank', rel: 'noopener', class: 'btn sm' }, 'Saiba mais') : null);
}

export async function mostrarPopups() {
  if (!S.user) return;
  try {
    const [pops, lidos] = await Promise.all([
      q(sb.from('popups').select('*').eq('ativo', true).order('created_at')),
      q(sb.from('popup_lidos').select('popup_id').eq('user_id', S.user.id)),
    ]);
    const agora = new Date().toISOString();
    const vistos = new Set(lidos.map(l => l.popup_id));
    // a equipe Avaplix vê todos na lista de gestão; aqui só os que valem para ela agora
    const meus = pops.filter(p => !vistos.has(p.id) && p.inicio <= agora && (!p.fim || p.fim > agora)
      && (p.para_todas || p.escola_id === S.escola?.id) && (!p.so_responsavel || S.adm) && (S.membro || p.para_todas));
    for (const p of meus) {
      if (p.bloqueante && !S.equipe) {
        // manutenção que bloqueia o uso: substitui a tela inteira até acabar
        document.getElementById('app').replaceChildren(h('div', { class: 'auth' }, h('div', { class: 'card' },
          h('h1', {}, p.titulo), corpo(p), h('button', { class: 'btn primary block', onclick: () => location.reload() }, 'Tentar de novo'))));
        document.querySelectorAll('.bottomnav').forEach(n => n.remove());
        return;
      }
      await modal(p.titulo, corpo(p), { actions: [{ label: 'Entendi', cls: 'primary', value: true }] });
      await sb.from('popup_lidos').insert({ popup_id: p.id }).then(() => {}, () => {});
    }
    // cobrança vencida: o responsável vê o lembrete a cada entrada
    if (S.adm && !S.tecnico && S.escola) {
      const venc = await q(sb.from('cobrancas').select('descricao,valor,vencimento').eq('escola_id', S.escola.id).eq('status', 'aberta').lt('vencimento', agora.slice(0, 10)));
      if (venc.length) {
        await modal('Cobrança em aberto', corpo({ tipo: 'cobranca', mensagem:
          `A escola tem ${venc.length} cobrança(s) vencida(s) da Avaplix, somando ${money(venc.reduce((s, c) => s + Number(c.valor), 0))}.\n\n` +
          venc.map(c => `• ${c.descricao} — ${money(c.valor)} (venceu ${dt(c.vencimento)})`).join('\n') +
          '\n\nVeja os detalhes em "Plano e configurações" ou fale com o suporte.' }),
          { actions: [{ label: 'Ver cobranças', value: true, onclick: (_e, close) => { close(true); location.hash = '#/config'; return false; } }, { label: 'Fechar', cls: 'primary', value: true }] });
      }
    }
  } catch (e) { console.warn('popups', e); }
}
