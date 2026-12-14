// Envio de arquivos econômico: comprime imagens no aparelho e respeita a cota da escola.
import { sb, q, rpc } from './supa.js';
import { S } from './state.js';

const MAX_BYTES = 3 * 1024 * 1024;

async function comprimirImagem(file, maxLado = 1280, qualidade = 0.72) {
  const img = await createImageBitmap(file);
  const escala = Math.min(1, maxLado / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/webp', qualidade));
  const nome = file.name.replace(/\.[^.]+$/, '') + '.webp';
  return new File([blob], nome, { type: 'image/webp' });
}

export async function enviarArquivo(file, salaId, { privado = false, categoria = 'geral' } = {}) {
  if (!file) throw new Error('Escolha um arquivo.');
  if (file.type.startsWith('image/') && file.type !== 'image/gif') {
    try { file = await comprimirImagem(file); } catch { /* mantém original */ }
  }
  if (file.size > MAX_BYTES) throw new Error('Arquivo maior que 3 MB. Diminua o arquivo antes de enviar.');
  const uso = await rpc('uso_escola');
  if (uso && uso.bytes + file.size > uso.cota_mb * 1048576) {
    throw new Error(`Cota de armazenamento da escola atingida (${uso.cota_mb} MB). Apague arquivos antigos ou fale com o suporte.`);
  }
  const seguro = file.name.normalize('NFD').replace(/[^\w.-]+/g, '_').slice(-80);
  const path = `${S.escola.id}/${salaId}/${crypto.randomUUID()}-${seguro}`;
  await q(sb.storage.from('arquivos').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false }));
  const row = await q(sb.from('arquivos').insert({
    sala_id: salaId, nome: file.name, path, tamanho: file.size, mime: file.type, categoria,
    privado_de: privado ? S.user.id : null,
  }).select().single());
  return row;
}

export async function abrirArquivo(arq) {
  const { signedUrl } = await q(sb.storage.from('arquivos').createSignedUrl(arq.path, 120));
  window.open(signedUrl, '_blank');
}

export async function apagarArquivo(arq) {
  await q(sb.storage.from('arquivos').remove([arq.path]));
  await q(sb.from('arquivos').delete().eq('id', arq.id));
}

export async function urlArquivoPorId(id) {
  const arq = await q(sb.from('arquivos').select('*').eq('id', id).maybeSingle());
  if (!arq) throw new Error('Arquivo não disponível para você.');
  return abrirArquivo(arq);
}

// Link temporário (para mostrar imagem na tela)
export async function urlAssinadaPorId(id, segundos = 600) {
  const arq = await q(sb.from('arquivos').select('path').eq('id', id).maybeSingle());
  if (!arq) return null;
  return (await q(sb.storage.from('arquivos').createSignedUrl(arq.path, segundos))).signedUrl;
}

// Sala do setor de quem está logado (ou a Sala Geral) — usada para anexos
export async function minhaSalaId() {
  const salas = await q(sb.from('salas').select('id,tipo,setor').in('tipo', ['setor', 'geral']));
  return (salas.find(s => s.setor === S.cargo?.setor) || salas.find(s => s.tipo === 'geral'))?.id;
}

// Anexo privado de quem enviou; quem pode ver é decidido pelo registro que usa o anexo
export async function enviarAnexo(file, categoria = 'anexo') {
  return enviarArquivo(file, await minhaSalaId(), { privado: true, categoria });
}
