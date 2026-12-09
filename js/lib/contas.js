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

export async function criarConta({ escolaId, nome, usuario, senha, cargo = null, papel = 'membro', turma = null, gestao = null }) {
  const user = limparUsuario(usuario);
  if (user.length < 3) throw new Error('O usuário precisa ter pelo menos 3 letras ou números (sem espaços).');
  const uid = await rpc('criar_membro', {
    p_escola: escolaId, p_nome: nome, p_usuario: user, p_senha: senha,
    p_cargo: cargo, p_papel: papel, p_gestao: gestao, p_turma: turma,
  });
  return { uid, usuario: user };
}
