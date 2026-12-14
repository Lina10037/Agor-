import { h, clear, erro, toast, btn, badge } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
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
    h('div', { style: { marginTop: '1rem' } }, btn('Sair da conta', sair, 'bad', 'out')));
}
