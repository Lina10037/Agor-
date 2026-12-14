// Leitor de QR Code pela câmera do celular/computador.
// Usa o leitor nativo do navegador (BarcodeDetector) e, se não existir, a biblioteca jsQR.
import { h } from './ui.js';

let jsQR = null;
async function carregarJsQR() {
  if (!jsQR) jsQR = (await import('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm')).default;
  return jsQR;
}

// Retorna { el, parar }. onLer(texto) é chamado a cada QR lido (com intervalo para não repetir).
export async function iniciarLeitor(onLer) {
  const video = h('video', { playsinline: true, muted: true, style: { width: '100%', maxHeight: '60vh', borderRadius: '14px', background: '#000', objectFit: 'cover' } });
  video.setAttribute('playsinline', '');
  const el = h('div', { style: { position: 'relative' } }, video,
    h('div', { style: { position: 'absolute', inset: '18%', border: '3px solid rgba(255,255,255,.85)', borderRadius: '18px', pointerEvents: 'none' } }));
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este aparelho não permite usar a câmera aqui. Use a busca por nome.');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  video.srcObject = stream;
  await video.play().catch(() => {});
  let detector = null;
  if ('BarcodeDetector' in window) {
    try { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch { detector = null; }
  }
  if (!detector) await carregarJsQR();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let ativo = true, ultimo = '', ultimoEm = 0;
  const ciclo = async () => {
    if (!ativo) return;
    try {
      if (video.readyState >= 2) {
        let texto = null;
        if (detector) {
          const r = await detector.detect(video);
          texto = r[0]?.rawValue || null;
        } else {
          const w = 480, hgt = Math.round(480 * video.videoHeight / video.videoWidth) || 360;
          canvas.width = w; canvas.height = hgt;
          ctx.drawImage(video, 0, 0, w, hgt);
          const img = ctx.getImageData(0, 0, w, hgt);
          texto = jsQR(img.data, w, hgt)?.data || null;
        }
        const agora = Date.now();
        if (texto && (texto !== ultimo || agora - ultimoEm > 4000)) {
          ultimo = texto; ultimoEm = agora;
          if (navigator.vibrate) navigator.vibrate(80);
          await onLer(texto);
        }
      }
    } catch { /* continua tentando */ }
    if (ativo) setTimeout(ciclo, 250);
  };
  ciclo();
  const parar = () => { ativo = false; stream.getTracks().forEach(t => t.stop()); };
  return { el, parar };
}

// "AGORE:<codigo>" ou só o código
export const codigoDoQR = t => (t || '').trim().replace(/^AGORE:/i, '').split(':').pop();
