// Carteirinha digital com QR Code (tela, impressão e link público)
import { h, dt } from './ui.js';
import { qrDataUrl } from './pix.js';

export const TIPO_SOCIO = { aluno: 'Aluno(a)', membro: 'Membro do grêmio', professor: 'Professor(a)', funcionario: 'Funcionário(a)', outro: 'Outro' };

export function linkPublico(codigo) {
  return location.origin + location.pathname.replace(/index\.html$/, '') + '#/c/' + codigo;
}

// Monta o cartão. fotoUrl é opcional (só aparece para quem tem acesso).
export function cartao(s, { escola, cor = '#2f6fed', fotoUrl = null, valido = true } = {}) {
  const qr = h('img', { alt: 'QR Code da carteirinha', style: { width: '112px', height: '112px', background: '#fff', borderRadius: '8px', padding: '4px' } });
  qrDataUrl('AGORE:' + s.codigo).then(u => { qr.src = u; }).catch(() => {});
  return h('div', { class: 'carteirinha', style: { '--cc': cor } },
    h('div', { class: 'cc-topo' }, h('div', { class: 'cc-logo' }, 'A'), h('div', {}, h('div', { class: 'cc-escola' }, escola), h('div', { class: 'cc-sub' }, 'Grêmio Estudantil · Carteirinha digital'))),
    h('div', { class: 'cc-corpo' },
      fotoUrl ? h('img', { class: 'cc-foto', src: fotoUrl, alt: '' }) : h('div', { class: 'cc-foto cc-sem' }, (s.nome || '?').slice(0, 1)),
      h('div', { class: 'cc-dados' },
        h('div', { class: 'cc-nome' }, s.nome),
        h('div', {}, TIPO_SOCIO[s.tipo] || s.tipo),
        s.turma ? h('div', {}, `Turma ${s.turma}${s.turno ? ' · ' + s.turno : ''}`) : null,
        s.matricula ? h('div', {}, `Matrícula ${s.matricula}`) : null,
        h('div', {}, `Validade: ${s.validade ? dt(s.validade) : 'indeterminada'}`),
        h('div', { class: 'cc-status ' + (valido ? 'ok' : 'bad') }, valido ? 'VÁLIDA' : 'INATIVA / VENCIDA')),
      qr));
}

export const carteirinhaValida = s => s.ativo && (!s.validade || s.validade >= new Date().toISOString().slice(0, 10));
