import { h, clear, dt, empty, erro, toast, formModal, confirmar, modal, btn, badge, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, ehAdm, membrosDaEscola } from '../lib/state.js';
import { enviarAnexo } from '../lib/files.js';
import { cartao, linkPublico, carteirinhaValida, TIPO_SOCIO } from '../lib/carteirinha.js';
import { CAMPOS_FICHA } from '../lib/ficha.js';

// Cadastro de sócios (alunos, membros, professores…) e carteirinhas digitais com QR Code
const gerir = () => pode('socios') || ehAdm();

async function fotoUrl(s) {
  if (!s.foto_arquivo) return null;
  try {
    const a = await q(sb.from('arquivos').select('path').eq('id', s.foto_arquivo).maybeSingle());
    if (!a) return null;
    return (await q(sb.storage.from('arquivos').createSignedUrl(a.path, 600))).signedUrl;
  } catch { return null; }
}

export default async function render(el, args) {
  if (args?.[0]) return ficha(el, args[0]);
  let filtro = '';
  const corpo = h('div');
  const lista = await q(sb.from('socios').select('*').order('nome').limit(2000));
  const desenhar = () => {
    const f = filtro.toLowerCase();
    const rows = lista.filter(s => !f || [s.nome, s.turma, s.matricula].some(x => (x || '').toLowerCase().includes(f)));
    clear(corpo, h('div', { class: 'card' }, table([
      { label: 'Nome', render: s => h('div', {}, h('div', { style: { fontWeight: 600 } }, s.nome), h('div', { class: 'small muted' }, TIPO_SOCIO[s.tipo])) },
      { label: 'Turma', render: s => [s.turma, s.turno].filter(Boolean).join(' · ') || '—' },
      { label: 'Carteirinha', render: s => s.bloqueado ? badge('bloqueada', 'bad') : carteirinhaValida(s) ? badge('válida', 'ok') : badge('inativa/vencida', 'bad') },
    ], rows, s => { location.hash = '#/socios/' + s.id; })));
  };
  const editar = async () => {
    const s = await formSocio(null); if (s) render(el, []);
  };
  const lote = async () => {
    const v = await formModal('Cadastrar vários de uma vez', [
      { name: 'texto', label: 'Um por linha: Nome; Turma; Turno; Matrícula', type: 'textarea', required: true, placeholder: 'Ana Souza; 2º B; Manhã; 12345\nBruno Lima; 3º A; Tarde' },
      { name: 'tipo', label: 'Tipo', type: 'select', required: true, options: Object.entries(TIPO_SOCIO).map(([value, label]) => ({ value, label })) },
      { name: 'validade', label: 'Validade das carteirinhas', type: 'date' },
    ], { tipo: 'aluno' }, { okLabel: 'Cadastrar' });
    if (!v) return;
    const linhas = v.texto.split('\n').map(l => l.split(/[;\t]/).map(x => x.trim())).filter(l => l[0]);
    try {
      await q(sb.from('socios').insert(linhas.map(([nome, turma, turno, matricula]) => ({ nome, turma: turma || null, turno: turno || null, matricula: matricula || null, tipo: v.tipo, validade: v.validade }))));
      toast(`${linhas.length} cadastrados`, 'ok'); render(el, []);
    } catch (e) { erro(e); }
  };
  const membrosSemCarteira = async () => {
    const membros = await membrosDaEscola(true);
    const ja = new Set(lista.map(s => s.membro_id).filter(Boolean));
    const novos = membros.filter(m => !ja.has(m.id));
    if (!novos.length) return toast('Todos os membros já têm carteirinha.', 'ok');
    if (!await confirmar(`Criar carteirinha para ${novos.length} membro(s) do grêmio?`)) return;
    try { await q(sb.from('socios').insert(novos.map(m => ({ nome: m.nome, tipo: 'membro', turma: m.turma, membro_id: m.id })))); toast('Carteirinhas criadas', 'ok'); render(el, []); } catch (e) { erro(e); }
  };
  const imprimirTodas = () => imprimir(lista.filter(carteirinhaValida));
  const busca = h('input', { placeholder: 'Buscar por nome, turma ou matrícula', oninput: e => { filtro = e.target.value; desenhar(); } });
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Cadastro e carteirinhas'),
      h('div', { class: 'row' }, gerir() ? [btn('Novo', editar, 'primary', 'plus'), btn('Vários', lote, '', 'users'), btn('Membros do grêmio', membrosSemCarteira, '', 'shield')] : null,
        btn('Imprimir', imprimirTodas, '', 'down'))),
    h('p', { class: 'small muted' }, `${lista.length} cadastrado(s). Cada pessoa tem uma carteirinha digital com QR Code, usada na portaria das reuniões e eventos. O link da carteirinha funciona como portal do sócio, sem precisar de login.`),
    h('div', { style: { marginBottom: '.8rem' } }, busca), corpo);
  desenhar();
}

async function formSocio(s) {
  const v = await formModal(s ? 'Editar cadastro' : 'Novo cadastro', [
    { name: 'nome', label: 'Nome completo', required: true },
    { name: 'tipo', label: 'Tipo', type: 'select', required: true, options: Object.entries(TIPO_SOCIO).map(([value, label]) => ({ value, label })) },
    { name: 'turma', label: 'Turma' }, { name: 'turno', label: 'Turno', type: 'select', options: ['Manhã', 'Tarde', 'Noite', 'Integral'].map(x => ({ value: x, label: x })) },
    { name: 'matricula', label: 'Matrícula' }, { name: 'validade', label: 'Validade da carteirinha', type: 'date' },
    { name: 'foto', label: 'Foto (opcional; fica visível só para Secretaria e portaria)', type: 'file', accept: 'image/*' },
    s ? { name: 'ativo', label: 'Carteirinha ativa', type: 'checkbox' } : null,
    s ? { name: 'bloqueado', label: 'Bloquear entrada na portaria', type: 'checkbox' } : null,
    s ? { name: 'bloqueio_motivo', label: 'Motivo do bloqueio (aparece na portaria)' } : null,
  ].filter(Boolean), s || { tipo: 'aluno' });
  if (!v) return null;
  try {
    const { foto, ...dados } = v;
    if (foto) dados.foto_arquivo = (await enviarAnexo(foto, 'foto')).id;
    if (s) return await q(sb.from('socios').update(dados).eq('id', s.id).select().single());
    const novo = await q(sb.from('socios').insert(dados).select().single());
    toast('Cadastrado', 'ok');
    return novo;
  } catch (e) { erro(e); return null; }
}

async function ficha(el, id) {
  const [s, pres] = await Promise.all([
    q(sb.from('socios').select('*').eq('id', id).maybeSingle()),
    q(sb.from('presencas').select('*, reunioes(titulo,data), eventos(nome,data)').eq('socio_id', id).order('em', { ascending: false }).limit(50)),
  ]);
  if (!s) return clear(el, empty('Cadastro não encontrado.'));
  const url = await fotoUrl(s);
  const link = linkPublico(s.codigo);
  clear(el,
    h('a', { href: '#/socios', class: 'small' }, '‹ Cadastro'),
    h('div', { class: 'head' }, h('h1', {}, s.nome),
      gerir() ? h('div', { class: 'row' },
        btn('Editar', async () => { if (await formSocio(s)) ficha(el, id); }, 'sm', 'edit'),
        btn('Apagar', async () => {
          if (!await confirmar(`Apagar o cadastro de ${s.nome}? As presenças dele também somem.`, 'Apagar', 'bad')) return;
          try { await q(sb.from('socios').delete().eq('id', s.id)); location.hash = '#/socios'; } catch (e) { erro(e); }
        }, 'sm ghost', 'trash')) : null),
    h('div', { class: 'grid c2' },
      h('div', {}, cartao(s, { escola: S.escola.nome, cor: S.escola.cor, fotoUrl: url, valido: carteirinhaValida(s) }),
        h('div', { class: 'row', style: { marginTop: '.8rem' } },
          btn('Copiar link (portal do sócio)', () => navigator.clipboard.writeText(link).then(() => toast('Link copiado', 'ok')), 'primary sm'),
          navigator.share ? btn('Enviar', () => navigator.share({ title: 'Carteirinha digital', url: link }).catch(() => {}), 'sm') : null,
          btn('Imprimir', () => imprimir([s]), 'sm', 'down')),
        s.bloqueado ? h('div', { class: 'card', style: { marginTop: '.8rem', borderColor: 'var(--bad)' } }, h('b', {}, 'Entrada bloqueada: '), s.bloqueio_motivo || 'sem motivo') : null,
        pode('ficha_medica') || ehAdm() ? fichaMedica(s) : null),
      h('div', { class: 'card' }, h('h2', {}, 'Presenças registradas'),
        pres.length ? h('ul', { class: 'list' }, pres.map(p => h('li', {},
          h('div', { class: 'grow' }, h('div', { class: 't' }, p.reunioes?.titulo || p.eventos?.nome || '—'), h('div', { class: 's' }, dt(p.em, true))),
          badge(p.metodo === 'qr' ? 'QR Code' : 'manual')))) : empty('Nenhuma presença ainda.', 'check'))));
}

function imprimir(lista) {
  if (!lista.length) return toast('Nenhuma carteirinha válida para imprimir.', 'bad');
  const area = h('div', { class: 'cards-print' }, lista.map(s => cartao(s, { escola: S.escola.nome, cor: S.escola.cor, valido: carteirinhaValida(s) })));
  modal(`Carteirinhas (${lista.length})`, h('div', {}, h('p', { class: 'small muted' }, 'Toque em "Imprimir / PDF" quando os QR Codes aparecerem. Recorte e plastifique, ou mande o link de cada um.'), area),
    { wide: true, actions: [{ label: 'Fechar', value: true }, { label: 'Imprimir / PDF', cls: 'primary', onclick: () => {
      const w = window.open('', '_blank');
      const css = [...document.styleSheets].map(ss => { try { return [...ss.cssRules].map(r => r.cssText).join('\n'); } catch { return ''; } }).join('\n');
      w.document.write(`<html><head><title>Carteirinhas</title><style>${css} body{background:#fff;padding:12px} .carteirinha{break-inside:avoid;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body>${area.outerHTML}<script>setTimeout(()=>print(),400)<\/script></body></html>`);
      w.document.close(); return false;
    } }] });
}

// ---------- ficha médica (só quem tem permissão; cada abertura fica registrada) ----------

function fichaMedica(s) {
  const box = h('div', { class: 'card', style: { marginTop: '.8rem' } });
  const fechada = () => clear(box, h('h2', {}, 'Ficha médica'),
    h('p', { class: 'small muted' }, 'Dados sensíveis. Só quem tem permissão vê, e cada abertura fica registrada (LGPD).'),
    h('div', { class: 'row' }, btn('Abrir ficha', abrir, 'primary sm', 'shield'), btn('Link para o sócio preencher', link, 'sm', 'share')));
  const abrir = async () => {
    try {
      const f = await rpc('ver_ficha', { p_socio: s.id }) || {};
      const lin = (k, v) => v ? h('tr', {}, h('th', {}, k), h('td', { style: { whiteSpace: 'pre-wrap' } }, v)) : null;
      clear(box, h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, 'Ficha médica'), btn('Fechar', fechada, 'sm ghost')),
        f.atualizado_em ? h('table', { class: 'tbl' }, h('tbody', {},
          lin('Tipo sanguíneo', f.tipo_sanguineo), lin('Alergias', f.alergias), lin('Medicamentos', f.medicamentos), lin('Condições', f.condicoes),
          lin('Emergência', [f.contato_nome, f.contato_parentesco, f.contato_telefone].filter(Boolean).join(' · ')),
          lin('Plano de saúde', [f.plano_saude, f.plano_numero].filter(Boolean).join(' · ')), lin('Observações', f.observacoes),
          lin('Atualizada', `${dt(f.atualizado_em, true)} por ${f.atualizado_por || '—'}`))) : h('p', { class: 'muted' }, 'Ficha ainda não preenchida.'),
        f.contato_telefone ? h('a', { class: 'btn ok sm', href: 'tel:' + f.contato_telefone.replace(/[^\d+]/g, ''), style: { marginTop: '.6rem' } }, 'Ligar para o contato de emergência') : null,
        h('div', { class: 'row', style: { marginTop: '.6rem' } }, btn('Editar ficha', async () => {
          const v = await formModal('Ficha médica — ' + s.nome, CAMPOS_FICHA, f, { wide: true });
          if (!v) return;
          try { await rpc('salvar_ficha', { p_socio: s.id, p_dados: v }); toast('Ficha salva', 'ok'); abrir(); } catch (e) { erro(e); }
        }, 'sm', 'edit')));
    } catch (e) { erro(e); }
  };
  const link = async () => {
    const tk = await rpc('link_ficha', { p_socio: s.id });
    const url = location.origin + location.pathname + '#/ficha/' + tk;
    try { await navigator.clipboard.writeText(url); toast('Link copiado. Envie só para o sócio ou o responsável dele.', 'ok'); }
    catch { prompt('Copie o link:', url); }
  };
  fechada();
  return box;
}
