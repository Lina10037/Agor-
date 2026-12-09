import { h, clear, dt, empty, erro, toast, formModal, btn, badge } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { pode, ehAdm, membrosDaEscola, nomeMembro } from '../lib/state.js';
import { brcode, qrDataUrl } from '../lib/pix.js';

const TIPOS = [['cpf', 'CPF'], ['cnpj', 'CNPJ'], ['email', 'E-mail'], ['telefone', 'Telefone'], ['aleatoria', 'Chave aleatória']];

export default async function render(el) {
  const [cfg, membros] = await Promise.all([q(sb.from('pix_config').select('*').maybeSingle()), membrosDaEscola()]);
  const propor = async () => {
    const v = await formModal('Cadastrar chave Pix do grêmio', [
      { name: 'tipo', label: 'Tipo de chave', type: 'select', required: true, options: TIPOS.map(([value, label]) => ({ value, label })) },
      { name: 'chave', label: 'Chave', required: true },
      { name: 'nome', label: 'Nome do recebedor (como aparece no banco)', required: true },
      { name: 'cidade', label: 'Cidade', required: true },
    ], { tipo: cfg?.tipo || 'cnpj', chave: cfg?.chave, nome: cfg?.nome_recebedor, cidade: cfg?.cidade });
    if (!v) return;
    try { await rpc('propor_pix', { p_chave: v.chave, p_tipo: v.tipo, p_nome: v.nome, p_cidade: v.cidade }); toast('Enviado para aprovação do ADM da escola', 'ok'); render(el); }
    catch (e) { erro(e); }
  };
  const decidir = async ok => {
    try { await rpc('decidir_pix', { p_aprovar: ok }); toast(ok ? 'Chave Pix aprovada' : 'Troca recusada', ok ? 'ok' : ''); render(el); } catch (e) { erro(e); }
  };
  let qr = null;
  if (cfg?.chave) {
    const codigo = brcode({ chave: cfg.chave, tipo: cfg.tipo, nome: cfg.nome_recebedor, cidade: cfg.cidade });
    const img = h('img', { alt: 'QR Code Pix', style: { width: '220px', maxWidth: '100%' } });
    qrDataUrl(codigo).then(u => { img.src = u; }).catch(() => {});
    qr = h('div', { class: 'card', style: { textAlign: 'center' } }, img,
      h('div', { class: 'small muted', style: { margin: '.5rem 0' } }, `${TIPOS.find(t => t[0] === cfg.tipo)?.[1] || ''}: ${cfg.chave}`),
      h('div', {}, h('b', {}, cfg.nome_recebedor), ' · ', cfg.cidade),
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '.8rem' } },
        btn('Copiar Pix copia e cola', () => navigator.clipboard.writeText(codigo).then(() => toast('Copiado!', 'ok')), 'primary')),
      h('div', { class: 'small muted', style: { marginTop: '.5rem' } }, `Aprovada por ${nomeMembro(membros, cfg.aprovado_por)} em ${dt(cfg.aprovado_em)}`));
  }
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Chave Pix do grêmio'), pode('pix') ? btn(cfg?.chave ? 'Trocar chave' : 'Cadastrar chave', propor, 'primary') : null),
    h('p', { class: 'small muted' }, 'O Agorê só mostra a chave e o QR Code. O dinheiro vai direto para a conta do grêmio e a Tesouraria confirma no extrato. Trocar a chave exige aprovação do ADM da escola, para evitar golpes.'),
    qr || h('div', { class: 'card' }, empty('Nenhuma chave Pix aprovada ainda.', 'pix')),
    cfg?.pend_chave ? h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, 'Troca aguardando aprovação'), badge('pendente', 'warn')),
      h('p', {}, `Nova chave (${cfg.pend_tipo}): `, h('b', {}, cfg.pend_chave), h('br'), `${cfg.pend_nome} · ${cfg.pend_cidade}`),
      h('div', { class: 'small muted' }, `Pedido por ${nomeMembro(membros, cfg.pend_por)} em ${dt(cfg.pend_em, true)}`),
      ehAdm() ? h('div', { class: 'row', style: { marginTop: '.8rem' } }, btn('Aprovar', () => decidir(true), 'ok'), btn('Recusar', () => decidir(false), 'bad')) : null) : null);
}
