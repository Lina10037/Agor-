// Criação de contas de membros (usuário + senha, sem e-mail real).
// A conta é criada direto no banco pela função criar_membro (só ADM da escola ou empresa).
import { rpc, limparUsuario } from './supa.js';

export function senhaProvisoria() {
  const letras = 'abcdefghjkmnpqrstuvwxyz', nums = '23456789';
  const r = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  let s = '';
  for (let i = 0; i < 4; i++) s += letras[r(letras.length)];
  for (let i = 0; i < 4; i++) s += nums[r(nums.length)];
  return s;
}

export async function criarConta({ escolaId, nome, usuario, senha, cargo = null, papel = 'membro', turma = null, gestao = null, trocarSenha = true }) {
  const user = limparUsuario(usuario);
  if (user.length < 3) throw new Error('O usuário precisa ter pelo menos 3 letras ou números (sem espaços).');
  const uid = await rpc('criar_membro', {
    p_escola: escolaId, p_nome: nome, p_usuario: user, p_senha: senha,
    p_cargo: cargo, p_papel: papel, p_gestao: gestao, p_turma: turma, p_trocar_senha: trocarSenha,
  });
  return { uid, usuario: user };
}

// Define a senha de alguém: digitada por quem administra, ou gerada na hora
export async function definirSenha(m, codigo) {
  const { formModal, erro, toast } = await import('./ui.js');
  const v = await formModal(`Senha de ${m.nome}`, [
    { name: 'senha', label: 'Nova senha', placeholder: 'vazio = gerar uma provisória' },
    { name: 'trocar', label: 'Pedir para a pessoa criar a própria senha no próximo acesso', type: 'checkbox' },
  ], { trocar: true }, { okLabel: 'Salvar senha' });
  if (!v) return;
  if (v.senha && v.senha.length < 6) return toast('A senha precisa ter pelo menos 6 caracteres.', 'bad');
  const senha = v.senha || senhaProvisoria();
  try {
    await rpc('redefinir_senha', { p_uid: m.id || m.user_id, p_senha: senha, p_trocar: !!v.trocar });
    const { mostrarCredenciais } = await import('../views/admin.js');
    await mostrarCredenciais(m.nome, codigo, m.usuario, senha);
  } catch (e) { erro(e); }
}
