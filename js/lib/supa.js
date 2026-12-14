// Conexão com o Supabase e helpers de consulta.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG } from '../config.js';

export function getConfig() {
  return {
    url: CONFIG.SUPABASE_URL || localStorage.getItem('agore_url') || '',
    key: CONFIG.SUPABASE_ANON_KEY || localStorage.getItem('agore_key') || '',
  };
}
export function saveConfig(url, key) {
  localStorage.setItem('agore_url', url.trim().replace(/\/$/, ''));
  localStorage.setItem('agore_key', key.trim());
}

export let sb = null;
export function initSupabase() {
  const c = getConfig();
  if (!c.url || !c.key) return null;
  sb = createClient(c.url, c.key, { auth: { persistSession: true, storageKey: 'agore-auth' } });
  return sb;
}

const MSG = {
  'Invalid login credentials': 'Usuário, escola ou senha incorretos.',
  'User already registered': 'Este nome de usuário já existe nesta escola.',
  'Password should be at least 6 characters': 'A senha precisa ter pelo menos 6 caracteres.',
  'new row violates row-level security policy': 'Você não tem permissão para fazer isso.',
  'duplicate key value': 'Já existe um registro com esses dados (se for escola, esse código já está em uso).',
  'escolas_codigo_check': 'Código da escola inválido: use só letras sem acento, números e traço, sem espaço (ex.: ee-joao-silva).',
  'escolas_codigo_reservado': 'Esse código de escola é reservado. Escolha outro.',
  'violates check constraint': 'Algum campo está com um valor que o sistema não aceita. Confira e tente de novo.',
};
export function traduzir(err) {
  const m = err?.message || String(err);
  for (const [k, v] of Object.entries(MSG)) if (m.includes(k)) return new Error(v);
  return new Error(m);
}
export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw traduzir(error);
  return data;
}
export const rpc = (fn, args) => q(sb.rpc(fn, args));

// Login sem e-mail: o usuário vira um e-mail interno invisível.
export const limparUsuario = u => (u || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9._-]/g, '');
export function emailInterno(usuario, codigoEscola) {
  const cod = (codigoEscola || '').trim().toLowerCase();
  return cod && !['empresa', 'avaplix'].includes(cod)
    ? `${limparUsuario(usuario)}@${cod}.agore.local`
    : `${limparUsuario(usuario)}@agore.local`;
}
