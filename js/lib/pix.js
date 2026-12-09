// Gera o "Pix copia e cola" (BR Code estático) e o QR Code a partir da chave.
// O Agorê NÃO recebe o dinheiro: o pagamento cai direto na conta dona da chave.
import QRCode from 'https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm';

const tira = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, '').toUpperCase();
const campo = (id, v) => id + String(v.length).padStart(2, '0') + v;

function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    crc &= 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function normalizarChave(chave, tipo) {
  const c = (chave || '').trim();
  if (tipo === 'cpf' || tipo === 'cnpj') return c.replace(/\D/g, '');
  if (tipo === 'telefone') { const d = c.replace(/\D/g, ''); return c.startsWith('+') ? '+' + d : '+55' + d; }
  if (tipo === 'email') return c.toLowerCase();
  return c;
}

export function brcode({ chave, tipo, nome, cidade, valor = null, txid = '***' }) {
  const conta = campo('00', 'br.gov.bcb.pix') + campo('01', normalizarChave(chave, tipo));
  let p = campo('00', '01') + campo('26', conta) + campo('52', '0000') + campo('53', '986');
  if (valor && Number(valor) > 0) p += campo('54', Number(valor).toFixed(2));
  p += campo('58', 'BR') + campo('59', tira(nome).slice(0, 25) || 'GREMIO') + campo('60', tira(cidade).slice(0, 15) || 'BRASIL');
  p += campo('62', campo('05', txid));
  p += '6304';
  return p + crc16(p);
}

export async function qrDataUrl(texto) {
  return QRCode.toDataURL(texto, { margin: 1, width: 280 });
}
