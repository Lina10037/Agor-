import { h, clear, empty, erro, toast, confirmar, modal, btn, badge, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, eqPode, FUNCOES_EQUIPE, PERMS_EQUIPE } from '../lib/state.js';
import { senhaProvisoria } from '../lib/contas.js';
import { mostrarCredenciais } from './admin.js';

// Equipe Avaplix: administradores, técnicos, atendimento e financeiro
export default async function render(el) {
  if (!eqPode('equipe')) return clear(el, empty('Só quem gerencia a equipe Avaplix vê esta área.', 'shield'));
  const lista = await q(sb.from('platform_admins').select('*').order('ativo', { ascending: false }).order('nome'));
  const formulario = async (pessoa) => {
    const funcao = h('select', {}, Object.entries(FUNCOES_EQUIPE).map(([k, f]) => h('option', { value: k, selected: k === (pessoa?.funcao || 'tecnico') }, f.nome)));
    const caixas = Object.entries(PERMS_EQUIPE).map(([k, l]) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: k }), l));
    const marcar = perms => caixas.forEach(c => { c.firstChild.checked = perms.includes(c.firstChild.value); });
    marcar(pessoa?.permissoes || FUNCOES_EQUIPE.tecnico.perms);
    funcao.onchange = () => marcar(FUNCOES_EQUIPE[funcao.value].perms);
    const nome = h('input', { value: pessoa?.nome || '' });
    const usuario = h('input', { placeholder: 'ex.: carlos.tec', autocapitalize: 'none' });
    const ativo = h('input', { type: 'checkbox', checked: pessoa ? pessoa.ativo : true });
    const ok = await modal(pessoa ? `Editar ${pessoa.nome}` : 'Novo integrante da equipe', h('div', {},
      h('label', { class: 'f' }, h('span', {}, 'Nome *'), nome),
      pessoa ? h('p', { class: 'small muted' }, `Usuário: ${pessoa.usuario || '—'}`) : h('label', { class: 'f' }, h('span', {}, 'Usuário para entrar *'), usuario),
      h('label', { class: 'f' }, h('span', {}, 'Função'), funcao),
      h('div', { class: 'small muted', style: { margin: '.3rem 0' } }, 'O que pode fazer'), caixas,
      pessoa ? h('label', { class: 'chk' }, ativo, 'Acesso ativo') : null),
      { actions: [{ label: 'Cancelar', value: false }, { label: pessoa ? 'Salvar' : 'Criar acesso', cls: 'primary', value: true }] });
    if (!ok) return;
    const perms = caixas.filter(c => c.firstChild.checked).map(c => c.firstChild.value);
    if (!nome.value.trim()) return toast('Informe o nome.', 'bad');
    try {
      if (pessoa) {
        if (pessoa.user_id === S.user.id && (!ativo.checked || !perms.includes('equipe'))) return toast('Você não pode tirar o seu próprio acesso de gestão da equipe.', 'bad');
        await q(sb.from('platform_admins').update({ nome: nome.value.trim(), funcao: funcao.value, permissoes: perms, ativo: ativo.checked }).eq('user_id', pessoa.user_id));
        toast('Salvo', 'ok');
      } else {
        const senha = senhaProvisoria();
        const user = usuario.value.trim().toLowerCase();
        await rpc('criar_membro_equipe', { p_nome: nome.value.trim(), p_usuario: user, p_senha: senha, p_funcao: funcao.value, p_permissoes: perms });
        await mostrarCredenciais(nome.value.trim(), 'avaplix', user, senha);
      }
      render(el);
    } catch (e) { erro(e); }
  };
  const novaSenha = async p => {
    if (!await confirmar(`Gerar nova senha para ${p.nome}?`)) return;
    const senha = senhaProvisoria();
    try { await rpc('redefinir_senha', { p_uid: p.user_id, p_senha: senha }); await mostrarCredenciais(p.nome, 'avaplix', p.usuario, senha); } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Equipe Avaplix'), btn('Novo integrante', () => formulario(null), 'primary', 'plus')),
    h('p', { class: 'small muted' }, 'Técnicos entram nas escolas pelo botão "Acessar como técnico" na ficha da escola. Todo acesso fica registrado no histórico da escola. Login da equipe: código "avaplix".'),
    h('div', { class: 'card' }, table([
      { label: 'Nome', render: p => h('div', {}, h('div', { style: { fontWeight: 600 } }, p.nome), h('div', { class: 'small muted' }, '@' + (p.usuario || '—'))) },
      { label: 'Função', render: p => FUNCOES_EQUIPE[p.funcao]?.nome || p.funcao },
      { label: 'Pode', render: p => h('div', { class: 'row' }, p.permissoes.map(x => badge(PERMS_EQUIPE[x] || x))) },
      { label: '', render: p => h('div', { class: 'row' }, p.ativo ? null : badge('inativo', 'bad'),
        p.usuario ? h('button', { class: 'btn sm', onclick: ev => { ev.stopPropagation(); novaSenha(p); } }, 'Senha') : null) },
    ], lista, formulario)));
}
