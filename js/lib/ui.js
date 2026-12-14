// Utilitários de interface: criação de elementos, ícones, modais, formulários e formatação.

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; }
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const clear = (el, ...kids) => { el.replaceChildren(); add(el, kids); return el; };

// ---------- ícones (traços simples, 24x24) ----------
const P = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  rooms: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  cart: 'M3 4h2l2.5 11h11L21 7H6M9 20a1 1 0 1 0 0-.01M18 20a1 1 0 1 0 0-.01',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  money: 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9v.01M18 15v.01',
  pos: 'M5 3h14v18H5zM8 7h8M8 11h2M12 11h2M8 15h2M12 15h2M16 11v4',
  pix: 'M12 3l4 4-4 4-4-4zM12 13l4 4-4 4-4-4zM3 12l4-4 4 4-4 4zM13 12l4-4 4 4-4 4z',
  heart: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
  ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7l4 3-1.5 4.5h-5L8 10zM12 3v4M21 10l-5 0M3 10h5M9.5 14.5L7 19M14.5 14.5L17 19',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-5-6',
  school: 'M3 9l9-5 9 5-9 5zM7 11v5c3 2 7 2 10 0v-5M21 9v6',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17v.01',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  menu: 'M4 6h16M4 12h16M4 18h16',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  file: 'M6 3h9l4 4v14H6zM14 3v5h5',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  send: 'M4 12l16-8-6 16-2-7z',
  share: 'M16 6l-8 5 8 5M18 4a2 2 0 1 0 0 .01M18 18a2 2 0 1 0 0 .01M6 11a2 2 0 1 0 0 .01',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  task: 'M4 5h16v14H4zM8 10l2 2 4-4M8 16h8',
  db: 'M12 3c4.5 0 8 1.3 8 3s-3.5 3-8 3-8-1.3-8-3 3.5-3 8-3zM4 6v12c0 1.7 3.5 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.5 3 8 3s8-1.3 8-3',
  party: 'M4 20l4-12 8 8zM14 4v2M18 8h2M17 5l1-1M11 7c1-1 1-3 0-4',
  megaphone: 'M3 10v4h4l8 5V5L7 10zM18 9a3 3 0 0 1 0 6',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .3-1.5-1.5L17 5l-3-1-1 2h-2L10 4 7 5l.5 2L6 8.5 4 8 3 11l2 1v0l-2 1 1 3 2-.3 1.5 1.5L7 19l3 1 1-2h2l1 2 3-1-.5-2 1.5-1.5 2 .3 1-3z',
  down: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
};
export function icon(name, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  if (cls) svg.setAttribute('class', cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', P[name] || P.file);
  svg.append(p);
  return svg;
}

// ---------- formatação ----------
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = v => BRL.format(Number(v || 0));
export const num = v => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
export function dt(v, withTime = false) {
  if (!v) return '—';
  const d = typeof v === 'string' && v.length === 10 ? new Date(v + 'T12:00:00') : new Date(v);
  return withTime
    ? d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('pt-BR');
}
export const bytes = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
export const hoje = () => new Date().toISOString().slice(0, 10);
export function toLocalInput(v) {
  if (!v) return '';
  const d = new Date(v); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

// ---------- toast ----------
let toastBox;
export function toast(msg, kind = '') {
  if (!toastBox) { toastBox = h('div', { class: 'toasts' }); document.body.append(toastBox); }
  const t = h('div', { class: 'toast ' + kind }, msg);
  toastBox.append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 5000 : 2800);
}
export const erro = e => { console.error(e); toast(e?.message || String(e), 'bad'); };

// ---------- modal ----------
export function modal(title, body, { wide = false, actions = [] } = {}) {
  return new Promise(resolve => {
    const close = v => { ov.remove(); resolve(v); };
    const foot = actions.length ? h('div', { class: 'mf' }, actions.map(a =>
      h('button', { class: 'btn ' + (a.cls || ''), type: a.submit ? 'submit' : 'button',
        onclick: async ev => { if (a.onclick) { const r = await a.onclick(ev, close); if (r === false) return; } if (a.value !== undefined) close(a.value); } }, a.label))) : null;
    const box = h('div', { class: 'modal' + (wide ? ' wide' : '') },
      h('div', { class: 'mh' }, h('h2', { style: { margin: 0 } }, title),
        h('button', { class: 'btn ghost sm', onclick: () => close(null), 'aria-label': 'Fechar' }, icon('x'))),
      body, foot);
    const ov = h('div', { class: 'overlay', onclick: e => { if (e.target === ov) close(null); } }, box);
    document.body.append(ov);
    const first = box.querySelector('input,select,textarea');
    if (first && window.innerWidth > 700) first.focus();
  });
}

export const confirmar = (msg, okLabel = 'Confirmar', cls = 'primary') =>
  modal('Confirmar', h('p', {}, msg), { actions: [{ label: 'Cancelar', value: false }, { label: okLabel, cls, value: true }] });

// Formulário em modal. fields: [{name,label,type,options,required,value,placeholder,help}]
export function formModal(title, fields, values = {}, { okLabel = 'Salvar', wide = false } = {}) {
  const form = h('form', { onsubmit: e => e.preventDefault() });
  const inputs = {};
  for (const f of fields) {
    const v = values[f.name] ?? f.value ?? '';
    let input;
    if (f.type === 'textarea') input = h('textarea', { name: f.name, placeholder: f.placeholder || '' }, v);
    else if (f.type === 'select') {
      input = h('select', { name: f.name },
        f.required ? null : h('option', { value: '' }, f.placeholder || '—'),
        (f.options || []).map(o => h('option', { value: o.value, selected: String(o.value) === String(v) }, o.label)));
    } else if (f.type === 'checkbox') {
      input = h('input', { type: 'checkbox', name: f.name, checked: !!v });
      form.append(h('label', { class: 'chk' }, input, f.label));
      inputs[f.name] = input; continue;
    } else if (f.type === 'file') {
      input = h('input', { type: 'file', name: f.name, accept: f.accept || '' });
    } else {
      const type = f.type === 'money' ? 'number' : (f.type || 'text');
      input = h('input', { type, name: f.name, value: f.type === 'datetime-local' ? toLocalInput(v) : v, placeholder: f.placeholder || '',
        step: f.type === 'money' ? '0.01' : (f.step || null), min: f.min ?? null, autocomplete: f.autocomplete || 'off' });
    }
    if (f.required) input.required = true;
    inputs[f.name] = input;
    form.append(h('label', { class: 'f' }, h('span', {}, f.label + (f.required ? ' *' : '')), input,
      f.help ? h('div', { class: 'small muted', style: { marginTop: '.25rem' } }, f.help) : null));
  }
  return modal(title, form, {
    wide,
    actions: [{ label: 'Cancelar', value: null }, {
      label: okLabel, cls: 'primary', submit: true,
      onclick: (_e, close) => {
        if (!form.reportValidity()) return false;
        const out = {};
        for (const f of fields) {
          const el = inputs[f.name];
          if (f.type === 'checkbox') out[f.name] = el.checked;
          else if (f.type === 'file') out[f.name] = el.files[0] || null;
          else if (f.type === 'number' || f.type === 'money') out[f.name] = el.value === '' ? null : Number(el.value);
          else if (f.type === 'datetime-local') out[f.name] = el.value ? new Date(el.value).toISOString() : null;
          else out[f.name] = el.value.trim() === '' ? null : el.value.trim();
        }
        close(out); return false;
      },
    }],
  });
}

// ---------- pedaços prontos ----------
export const empty = (msg, ic = 'inbox') => h('div', { class: 'empty' }, icon(ic), h('p', {}, msg));
export const spinner = () => h('div', { class: 'spinner' });
export function header(title, ...actions) {
  return h('div', { class: 'head' }, h('h1', {}, title), h('div', { class: 'row' }, actions));
}
export function btn(label, onclick, cls = '', ic = null) {
  return h('button', { class: 'btn ' + cls, onclick }, ic ? icon(ic) : null, label);
}
export function tabs(items, active, onChange) {
  const bar = h('div', { class: 'tabs' });
  const draw = cur => clear(bar, items.map(([k, l]) => h('button', { class: k === cur ? 'on' : '', onclick: () => { draw(k); onChange(k); } }, l)));
  draw(active);
  return bar;
}
export function table(cols, rows, onRow) {
  if (!rows.length) return empty('Nada por aqui ainda.');
  return h('div', { class: 'scroll-x' }, h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, cols.map(c => h('th', { class: c.num ? 'num' : '' }, c.label)))),
    h('tbody', {}, rows.map(r => h('tr', { style: onRow ? { cursor: 'pointer' } : null, onclick: onRow ? () => onRow(r) : null },
      cols.map(c => h('td', { class: c.num ? 'num' : '' }, c.render ? c.render(r) : (r[c.key] ?? '—'))))))));
}
export const badge = (txt, kind = '') => h('span', { class: 'badge ' + kind }, txt);
