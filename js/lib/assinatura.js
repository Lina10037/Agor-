// Assinatura desenhada (uma vez, no Perfil) e bloco de assinaturas para telas e impressões
import { h, dt } from './ui.js';

export function padAssinatura(inicial = null) {
  const cv = h('canvas', { width: 600, height: 200, class: 'assin-pad' });
  const ctx = cv.getContext('2d');
  let desenhando = false, vazio = !inicial;
  const limpar = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); vazio = true; };
  limpar();
  if (inicial) { const img = new window.Image(); img.onload = () => { ctx.drawImage(img, 0, 0, cv.width, cv.height); vazio = false; }; img.src = inicial; }
  const pos = e => { const r = cv.getBoundingClientRect(); const p = e.touches ? e.touches[0] : e; return [(p.clientX - r.left) * cv.width / r.width, (p.clientY - r.top) * cv.height / r.height]; };
  const ini = e => { e.preventDefault(); desenhando = true; vazio = false; const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); };
  const mov = e => { if (!desenhando) return; e.preventDefault(); const [x, y] = pos(e); ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0c2b6b'; ctx.lineTo(x, y); ctx.stroke(); };
  const fim = () => { desenhando = false; };
  cv.addEventListener('mousedown', ini); cv.addEventListener('mousemove', mov); window.addEventListener('mouseup', fim);
  cv.addEventListener('touchstart', ini, { passive: false }); cv.addEventListener('touchmove', mov, { passive: false }); cv.addEventListener('touchend', fim);
  return { el: cv, limpar, vazio: () => vazio, imagem: () => (vazio ? null : cv.toDataURL('image/png')) };
}

// Bloco visual de assinaturas (aprovacoes / solicitacao_historico)
export function blocoAssinaturas(lista) {
  const assinadas = lista.filter(a => a.assinante_nome && !/recusad|cancelad/.test(a.decisao || ''));
  if (!assinadas.length) return null;
  return h('div', { class: 'assinaturas' }, assinadas.map(a => h('div', { class: 'assin' },
    a.assinatura ? h('img', { src: a.assinatura, alt: 'assinatura' }) : h('div', { class: 'assin-txt' }, a.assinante_nome),
    h('div', { class: 'assin-linha' }), h('b', {}, a.assinante_nome), h('div', { class: 'small muted' }, a.assinante_cargo || ''),
    h('div', { class: 'small muted' }, `${a.decisao} · ${dt(a.em, true)}`), h('div', { class: 'small muted' }, 'Cód. ' + (a.codigo || '—')))));
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function assinaturasHTML(lista) {
  const assinadas = lista.filter(a => a.assinante_nome && !/recusad|cancelad/.test(a.decisao || ''));
  if (!assinadas.length) return '';
  return `<div class="assins">${assinadas.map(a => `<div class="as">${a.assinatura ? `<img src="${a.assinatura}">` : `<div class="nm">${esc(a.assinante_nome)}</div>`}
    <div class="ln"></div><b>${esc(a.assinante_nome)}</b><div>${esc(a.assinante_cargo || '')}</div><div class="mt">${esc(a.decisao)} · ${esc(dt(a.em, true))} · cód. ${esc(a.codigo || '')}</div></div>`).join('')}</div>`;
}

export function janelaImpressao(titulo, corpo, escola) {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(`<!doctype html><html lang="pt-br"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
  body{font-family:system-ui,Arial,sans-serif;color:#111;margin:24px;font-size:13px}h1{font-size:18px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px;border-bottom:1px solid #999;padding-bottom:3px}
  table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f2f2f2}.n{text-align:right}
  .topo{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:8px;margin-bottom:10px}.mt{color:#555;font-size:11px}
  .assins{display:flex;flex-wrap:wrap;gap:24px;margin-top:28px}.as{width:220px;text-align:center;font-size:12px}.as img{height:60px;max-width:210px;object-fit:contain}.as .nm{height:60px;font-family:cursive;font-size:20px;display:flex;align-items:flex-end;justify-content:center}
  .ln{border-top:1px solid #111;margin:2px 0 4px}.box{border:1px solid #bbb;padding:8px;margin:8px 0;page-break-inside:avoid}.tag{display:inline-block;border:1px solid #333;border-radius:3px;padding:0 5px;font-size:11px}
  @media print{body{margin:10mm}}</style></head><body>
  <div class="topo"><div><b>${esc(escola || '')}</b><div class="mt">Grêmio Estudantil · Agorê</div></div><div class="mt">Impresso em ${new Date().toLocaleString('pt-BR')}</div></div>
  ${corpo}<script>setTimeout(()=>window.print(),400)<\/script></body></html>`);
  w.document.close();
  return true;
}
export { esc };
