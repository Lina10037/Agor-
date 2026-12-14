import { h, clear, erro, toast, btn, badge } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { padAssinatura } from '../lib/assinatura.js';
import { cartao, carteirinhaValida } from '../lib/carteirinha.js';
import { urlAssinadaPorId } from '../lib/files.js';
import { S, PERMISSOES } from '../lib/state.js';
import { sair } from '../app.js';

export default async function (el) {
  const s1 = h('input', { type: 'password', autocomplete: 'new-password' });
  const s2 = h('input', { type: 'password', autocomplete: 'new-password' });
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Meu perfil')),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' },
        h('h2', {}, S.membro?.nome || S.equipe?.nome || 'Avaplix'),
        S.membro ? [
          h('p', { class: 'muted' }, `@${S.membro.usuario} · ${S.escola.nome}`),
          h('p', {}, 'Cargo: ', h('b', {}, S.cargo?.nome || (S.tecnico ? 'Técnico Avaplix' : S.adm ? 'Responsável da escola' : 'Sem cargo'))),
          S.adm ? badge(S.tecnico ? 'modo técnico' : 'Responsável da escola', 'brand') : null,
          h('div', { class: 'small muted', style: { margin: '.8rem 0 .3rem' } }, 'O que você pode fazer:'),
          h('div', { class: 'row' }, [...S.perms].map(p => badge(PERMISSOES[p] || p)), S.perms.size ? null : h('span', { class: 'small muted' }, 'Acesso básico (salas, requisições, consultas)')),
        ] : h('p', { class: 'muted' }, `Equipe Avaplix · ${S.equipe?.funcao || ''}`)),
      h('div', { class: 'card' }, h('h2', {}, 'Trocar senha'),
        h('label', { class: 'f' }, h('span', {}, 'Nova senha'), s1),
        h('label', { class: 'f' }, h('span', {}, 'Repita'), s2),
        btn('Salvar nova senha', async () => {
          if (s1.value.length < 6) return toast('Use pelo menos 6 caracteres.', 'bad');
          if (s1.value !== s2.value) return toast('As senhas não são iguais.', 'bad');
          try { await q(sb.auth.updateUser({ password: s1.value })); s1.value = s2.value = ''; toast('Senha alterada', 'ok'); } catch (e) { erro(e); }
        }, 'primary'))),
    S.membro && !S.tecnico ? h('div', { class: 'grid c2', style: { marginTop: '1rem' } }, cardCarteirinha(), cardAssinatura()) : null,
    h('div', { style: { marginTop: '1rem' } }, btn('Sair da conta', sair, 'bad', 'out')));
}

function cardCarteirinha() {
  const box = h('div', { class: 'card' }, h('h2', {}, 'Minha carteirinha'), h('p', { class: 'small muted' }, 'Carregando…'));
  rpc('minha_carteirinha').then(async c => {
    if (!c?.id) return clear(box, h('h2', {}, 'Minha carteirinha'), h('p', { class: 'small muted' }, 'Sua carteirinha ainda não foi gerada.'));
    const foto = c.foto_arquivo ? await urlAssinadaPorId(c.foto_arquivo).catch(() => null) : null;
    clear(box, h('h2', {}, 'Minha carteirinha'), cartao(c, { escola: S.escola?.nome, cor: S.escola?.cor, fotoUrl: foto, valido: carteirinhaValida(c) }),
      h('p', { class: 'small muted' }, 'Todo membro do grêmio já tem a carteirinha. Mostre o QR Code na portaria e nas reuniões.'));
  }).catch(e => clear(box, h('h2', {}, 'Minha carteirinha'), h('p', { class: 'small' }, e.message)));
  return box;
}

function cardAssinatura() {
  const pad = padAssinatura(S.membro.assinatura_img);
  return h('div', { class: 'card' }, h('h2', {}, 'Minha assinatura'),
    h('p', { class: 'small muted' }, 'Desenhe com o dedo. Ela aparece em tudo que você aprovar (requisições, orçamentos, reservas…) junto com seu nome, cargo, data e um código.'),
    pad.el,
    h('div', { class: 'row', style: { marginTop: '.5rem' } },
      btn('Limpar', () => pad.limpar(), 'ghost'),
      btn('Salvar assinatura', async () => {
        try { const img = pad.imagem(); await rpc('salvar_assinatura', { p_img: img }); S.membro.assinatura_img = img; toast(img ? 'Assinatura salva' : 'Assinatura removida', 'ok'); } catch (e) { erro(e); }
      }, 'primary')));
}
