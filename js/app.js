// Agorê — aplicativo principal: inicialização, login, layout e rotas.
import { h, clear, icon, toast, erro, spinner } from './lib/ui.js';
import { sb, initSupabase, getConfig, saveConfig, q, rpc, emailInterno } from './lib/supa.js';
import { S, pode, ehAdm, eqPode, carregarSessao } from './lib/state.js';

const root = document.getElementById('app');

// ---------- rotas ----------
const VIEWS = {
  inicio: () => import('./views/inicio.js'),
  salas: () => import('./views/salas.js'),
  avisos: () => import('./views/avisos.js'),
  agenda: () => import('./views/agenda.js'),
  reunioes: () => import('./views/reunioes.js'),
  requisicoes: () => import('./views/requisicoes.js'),
  fornecedores: () => import('./views/fornecedores.js'),
  almoxarifado: () => import('./views/almoxarifado.js'),
  eventos: () => import('./views/eventos.js'),
  esportes: () => import('./views/esportes.js'),
  campanhas: () => import('./views/campanhas.js'),
  demandas: () => import('./views/demandas.js'),
  caixa: () => import('./views/caixa.js'),
  pdv: () => import('./views/pdv.js'),
  pix: () => import('./views/pix.js'),
  admin: () => import('./views/admin.js'),
  config: () => import('./views/config.js'),
  empresa: () => import('./views/empresa.js'),
  atendimento: () => import('./views/atendimento.js'),
  equipe: () => import('./views/equipe.js'),
  suporte: () => import('./views/suporte.js'),
  perfil: () => import('./views/perfil.js'),
  menu: () => import('./views/menu.js'),
  tarefas: () => import('./views/tarefas.js'),
  documentos: () => import('./views/documentos.js'),
  formularios: () => import('./views/formularios.js'),
  socios: () => import('./views/socios.js'),
  portaria: () => import('./views/portaria.js'),
  patrimonio: () => import('./views/patrimonio.js'),
  solicitacoes: () => import('./views/solicitacoes.js'),
  faltas: () => import('./views/faltas.js'),
  os: () => import('./views/os.js'),
  pautas: () => import('./views/pautas.js'),
  notificacoes: () => import('./views/notificacoes.js'),
  ossuporte: () => import('./views/ossuporte.js'),
  popups: () => import('./views/popups.js'),
};

const sempre = () => true;
const membro = () => !!S.membro;
export const NAV = [
  { grp: 'Principal', when: membro, items: [
    ['inicio', 'Início', 'home'], ['salas', 'Chat e salas', 'rooms'], ['agenda', 'Agenda', 'cal'], ['tarefas', 'Tarefas', 'task'],
    ['avisos', 'Avisos', 'bell']] },
  { grp: 'Secretaria', when: membro, items: [
    ['reunioes', 'Reuniões e atas', 'doc'], ['pautas', 'Pautas e votações', 'check'], ['documentos', 'Documentos', 'file'], ['formularios', 'Formulários', 'task'],
    ['faltas', 'Faltas', 'bell'], ['socios', 'Cadastro e carteirinhas', 'users'], ['portaria', 'Portaria e acesso', 'pos', () => pode('portaria') || ehAdm()]] },
  { grp: 'Pedidos e serviços', when: membro, items: [
    ['requisicoes', 'Material e compras', 'cart'], ['fornecedores', 'Fornecedores', 'users'], ['solicitacoes', 'Solicitações e reservas', 'inbox'], ['os', 'Ordens de serviço', 'gear']] },
  { grp: 'Recursos', when: membro, items: [
    ['almoxarifado', 'Almoxarifado', 'box'], ['patrimonio', 'Patrimônio', 'shield'], ['eventos', 'Eventos', 'party'],
    ['esportes', 'Esportes', 'ball'], ['campanhas', 'Campanhas e doações', 'heart'], ['demandas', 'Demandas das turmas', 'inbox']] },
  { grp: 'Financeiro', when: membro, items: [
    ['caixa', 'Caixa e balancete', 'money'], ['pdv', 'PDV (vendas)', 'pos', () => pode('pdv')], ['pix', 'Chave Pix', 'pix']] },
  { grp: 'Escola', when: () => ehAdm(), items: [['admin', 'Membros e cargos', 'users'], ['config', 'Plano e configurações', 'gear']] },
  { grp: 'Avaplix', when: () => !!S.equipe && !S.tecnico, items: [
    ['empresa', 'Escolas e planos', 'school', () => eqPode('escolas') || eqPode('cobranca') || eqPode('acessar_escolas')],
    ['atendimento', 'Atendimento (tickets)', 'help', () => eqPode('suporte')],
    ['ossuporte', 'O.S. de suporte', 'gear', () => eqPode('suporte') || eqPode('acessar_escolas')],
    ['popups', 'Pop-ups e avisos', 'megaphone', () => eqPode('suporte') || eqPode('escolas')],
    ['equipe', 'Equipe e técnicos', 'shield', () => eqPode('equipe')]] },
  { grp: 'Conta', when: sempre, items: [['notificacoes', 'Notificações', 'bell'], ['suporte', 'Suporte e sugestões', 'help', membro], ['perfil', 'Meu perfil', 'user']] },
];
export function itensVisiveis() {
  return NAV.filter(g => g.when()).map(g => ({ ...g, items: g.items.filter(i => !i[3] || i[3]()) }));
}

let limparView = null;
let shellEls = null;

function rotaAtual() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { nome: parts[0] || rotaInicial(), args: parts.slice(1) };
}
export const ir = path => { location.hash = '#/' + path; };
function rotaInicial() {
  if (S.membro) return 'inicio';
  if (eqPode('escolas') || eqPode('cobranca') || eqPode('acessar_escolas')) return 'empresa';
  if (eqPode('suporte')) return 'atendimento';
  return 'perfil';
}

// contador de notificações e aviso de técnico presente (atualiza no máximo a cada 45 s)
let ultimaChecagem = 0;
async function checarAvisos(forcar = false) {
  if (!shellEls || (!forcar && Date.now() - ultimaChecagem < 45000)) return;
  ultimaChecagem = Date.now();
  try {
    const { count } = await sb.from('notificacoes').select('id', { count: 'exact', head: true }).eq('para', S.user.id).eq('lida', false);
    const b = shellEls.sino.querySelector('.badge');
    b.textContent = count > 9 ? '9+' : String(count || ''); b.style.display = count ? '' : 'none';
    if (S.membro && !S.tecnico) {
      const tecs = (await rpc('tecnicos_presentes')) || [];
      clear(shellEls.presenca, tecs.map(t => h('div', { class: 'tecnico-bar' },
        h('span', {}, '🛠 ', h('b', {}, t.nome), ` (técnico Avaplix) está acessando o sistema da escola agora${t.os ? ` — O.S. de suporte nº ${t.os}: ${t.titulo}` : ''}.`))));
    }
  } catch { /* silencioso */ }
}
export const atualizarSino = () => checarAvisos(true);

async function render() {
  if (!shellEls) return;
  checarAvisos();
  const { nome, args } = rotaAtual();
  if (typeof limparView === 'function') { try { limparView(); } catch { } }
  limparView = null;
  marcarNav(nome);
  const el = shellEls.content;
  clear(el, spinner());
  window.scrollTo(0, 0);
  const loader = VIEWS[nome];
  if (!loader) { clear(el, h('p', {}, 'Página não encontrada.')); return; }
  try {
    const mod = await loader();
    clear(el);
    limparView = await mod.default(el, args);
  } catch (e) {
    clear(el, h('div', { class: 'card' }, h('h2', {}, 'Não foi possível abrir esta tela'), h('p', { class: 'muted' }, e.message)));
    console.error(e);
  }
}

function marcarNav(nome) {
  document.querySelectorAll('[data-rota]').forEach(a => a.classList.toggle('on', a.dataset.rota === nome));
  const item = NAV.flatMap(g => g.items).find(i => i[0] === nome);
  if (shellEls) shellEls.title.firstChild.textContent = item ? item[1] : 'Agorê';
}

function montarShell() {
  const nomeEscola = S.escola?.nome || 'Avaplix';
  const quem = S.tecnico ? S.membro.nome
    : S.membro ? `${S.membro.nome} · ${S.cargo?.nome || (S.adm ? 'Responsável da escola' : 'Membro')}`
    : `${S.equipe.nome} · Avaplix`;
  const side = h('nav', { class: 'sidebar' },
    h('div', { class: 'brand' }, h('div', { class: 'logo' }, 'A'),
      h('div', {}, h('div', { style: { fontWeight: 800 } }, 'Agorê'), h('div', { class: 'small muted' }, nomeEscola))),
    itensVisiveis().map(g => [h('div', { class: 'grp' }, g.grp),
      g.items.map(([r, l, ic]) => h('a', { href: '#/' + r, 'data-rota': r }, icon(ic), l))]),
    h('div', { style: { marginTop: 'auto', paddingTop: '1rem' } },
      h('div', { class: 'small muted', style: { padding: '0 .6rem .5rem' } }, quem),
      h('a', { href: '#', onclick: e => { e.preventDefault(); sair(); } }, icon('out'), 'Sair')));
  const title = h('div', { class: 'title' }, 'Agorê', h('div', { class: 'sub' }, nomeEscola));
  const sino = h('a', { href: '#/notificacoes', class: 'btn ghost sm', style: { position: 'relative' }, 'aria-label': 'Notificações' }, icon('bell'),
    h('span', { class: 'badge bad', style: { position: 'absolute', top: '-2px', right: '-4px', padding: '0 .35rem', display: 'none' } }, ''));
  const top = h('header', { class: 'topbar' }, h('div', { class: 'logo' }, 'A'), title, sino);
  const presenca = h('div');
  const content = h('main', { class: 'content' });
  const faixa = S.tecnico ? h('div', { class: 'tecnico-bar' },
    h('span', {}, '🛠 Modo técnico Avaplix — ', h('b', {}, nomeEscola)),
    h('button', { class: 'btn sm', onclick: async () => {
      try { await rpc('sair_modo_tecnico'); location.hash = '#/empresa'; await recarregarSessao(); } catch (e) { erro(e); }
    } }, 'Sair da escola')) : null;
  const bottomItems = S.membro
    ? [['inicio', 'Início', 'home'], ['salas', 'Salas', 'rooms'], ['requisicoes', 'Pedidos', 'cart'], ['agenda', 'Agenda', 'cal'], ['menu', 'Menu', 'menu']]
    : [['empresa', 'Escolas', 'school'], ['atendimento', 'Tickets', 'help'], ['equipe', 'Equipe', 'shield'], ['menu', 'Menu', 'menu']]
      .filter(([r]) => r === 'menu' || itensVisiveis().some(g => g.items.some(i => i[0] === r)));
  const bottom = h('nav', { class: 'bottomnav', style: { gridTemplateColumns: `repeat(${bottomItems.length},1fr)` } },
    bottomItems.map(([r, l, ic]) => h('a', { href: '#/' + r, 'data-rota': r }, icon(ic), l)));
  clear(root, h('div', { class: 'shell' }, side, h('div', {}, faixa, presenca, top, content)), bottom);
  shellEls = { content, title, sino, presenca };
}

export async function sair() {
  await sb.auth.signOut();
  shellEls = null;
  location.hash = '';
  telaLogin();
}

// ---------- telas fora do layout ----------
function telaConfig() {
  const c = getConfig();
  const url = h('input', { placeholder: 'https://xxxx.supabase.co', value: c.url });
  const key = h('textarea', { placeholder: 'chave anon public', style: { minHeight: '90px' } }, c.key);
  clear(root, h('div', { class: 'auth' }, h('div', { class: 'card' },
    h('div', { class: 'logo-big' }, 'A'), h('h1', {}, 'Configurar servidor'),
    h('p', { class: 'muted small' }, 'Cole a URL e a chave "anon public" do seu projeto Supabase (Project Settings › API). Isso só é pedido uma vez neste aparelho.'),
    h('label', { class: 'f' }, h('span', {}, 'URL do projeto'), url),
    h('label', { class: 'f' }, h('span', {}, 'Chave anon public'), key),
    h('button', { class: 'btn primary block', onclick: () => {
      if (!url.value.startsWith('https://') || key.value.trim().length < 30) return toast('Confira a URL e a chave.', 'bad');
      saveConfig(url.value, key.value); initSupabase(); telaLogin();
    } }, 'Salvar e continuar'))));
}

function telaLogin(msg) {
  const escola = h('input', { placeholder: 'ex.: ee-joao-silva', value: localStorage.getItem('agore_escola') || '', autocapitalize: 'none', autocomplete: 'organization' });
  const usuario = h('input', { placeholder: 'seu usuário', autocapitalize: 'none', autocomplete: 'username' });
  const senha = h('input', { type: 'password', placeholder: 'sua senha', autocomplete: 'current-password' });
  const botao = h('button', { class: 'btn primary block', type: 'submit' }, 'Entrar');
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    botao.disabled = true; botao.textContent = 'Entrando…';
    try {
      const email = emailInterno(usuario.value, escola.value);
      await q(sb.auth.signInWithPassword({ email, password: senha.value }));
      localStorage.setItem('agore_escola', escola.value.trim().toLowerCase());
      await iniciarSessao();
    } catch (err) { erro(err); botao.disabled = false; botao.textContent = 'Entrar'; }
  } },
    h('label', { class: 'f' }, h('span', {}, 'Código da escola'), escola, h('div', { class: 'small muted', style: { marginTop: '.25rem' } }, 'Equipe Avaplix: use o código "avaplix".')),
    h('label', { class: 'f' }, h('span', {}, 'Usuário'), usuario),
    h('label', { class: 'f' }, h('span', {}, 'Senha'), senha), botao);
  clear(root, h('div', { class: 'auth' }, h('div', { class: 'card' },
    h('div', { class: 'logo-big' }, 'A'), h('h1', {}, 'Agorê'),
    h('p', { class: 'muted' }, 'Onde o grêmio acontece. Entre com o usuário que o ADM da sua escola criou para você.'),
    msg ? h('p', { class: 'badge warn', style: { whiteSpace: 'normal', display: 'block', padding: '.6rem' } }, msg) : null,
    form,
    h('p', { class: 'small muted', style: { marginTop: '1rem' } }, 'Esqueceu a senha? Peça uma nova ao ADM da sua escola.'),
    h('a', { href: '#', class: 'small', onclick: e => { e.preventDefault(); telaConfig(); } }, 'Configurar servidor'))));
}

function telaTrocarSenha() {
  const s1 = h('input', { type: 'password', autocomplete: 'new-password' });
  const s2 = h('input', { type: 'password', autocomplete: 'new-password' });
  clear(root, h('div', { class: 'auth' }, h('div', { class: 'card' },
    h('div', { class: 'logo-big' }, 'A'), h('h1', {}, 'Crie sua senha'),
    h('p', { class: 'muted' }, `Olá, ${S.membro.nome}! Por segurança, troque a senha provisória antes de continuar.`),
    h('label', { class: 'f' }, h('span', {}, 'Nova senha (mínimo 6)'), s1),
    h('label', { class: 'f' }, h('span', {}, 'Repita a nova senha'), s2),
    h('button', { class: 'btn primary block', onclick: async () => {
      if (s1.value.length < 6) return toast('Use pelo menos 6 caracteres.', 'bad');
      if (s1.value !== s2.value) return toast('As senhas não são iguais.', 'bad');
      try {
        await q(sb.auth.updateUser({ password: s1.value }));
        await rpc('senha_alterada');
        S.membro.trocar_senha = false;
        toast('Senha criada!', 'ok');
        entrarNoApp();
      } catch (e) { erro(e); }
    } }, 'Salvar senha'),
    h('button', { class: 'btn ghost block', onclick: sair }, 'Sair'))));
}

async function iniciarSessao() {
  clear(root, spinner());
  let ok = false;
  try { ok = await carregarSessao(); } catch (e) { erro(e); }
  if (!S.user) return telaLogin();
  if (!ok) {
    await sb.auth.signOut();
    return telaLogin('Esta conta não está ativa. Fale com o ADM da sua escola.');
  }
  if (S.membro?.trocar_senha && !S.tecnico) return telaTrocarSenha();
  entrarNoApp();
}

function entrarNoApp() {
  montarShell();
  render();
  checarAvisos(true);
  import('./lib/popups.js').then(m => m.mostrarPopups());
}

export async function recarregarSessao() {
  await carregarSessao();
  montarShell();
  render();
}

window.addEventListener('hashchange', render);

// ---------- carteirinha pública (portal do sócio, sem login) ----------
async function telaCarteirinha(codigo) {
  clear(root, spinner());
  try {
    const [{ cartao }, dados] = await Promise.all([import('./lib/carteirinha.js'), rpc('carteirinha_publica', { p_codigo: codigo })]);
    if (!dados) throw new Error('Carteirinha não encontrada.');
    document.documentElement.style.setProperty('--brand', dados.cor || '#2f6fed');
    clear(root, h('div', { class: 'auth' }, h('div', { style: { width: 'min(440px, 100%)' } },
      cartao(dados, { escola: dados.escola, cor: dados.cor, valido: dados.ativo }),
      h('p', { class: 'small muted', style: { textAlign: 'center', marginTop: '1rem' } }, 'Mostre este QR Code na portaria das reuniões e eventos do grêmio.'),
      h('p', { class: 'small muted', style: { textAlign: 'center' } }, 'Agorê · Avaplix'))));
  } catch (e) { clear(root, h('div', { class: 'auth' }, h('div', { class: 'card' }, h('h2', {}, 'Carteirinha'), h('p', {}, e.message)))); }
}

// ---------- ficha médica pelo portal do sócio (link secreto, sem login) ----------
async function telaFicha(token) {
  clear(root, spinner());
  try {
    const [{ CAMPOS_FICHA }, d] = await Promise.all([import('./lib/ficha.js'), rpc('ficha_portal', { p_token: token })]);
    if (!d) throw new Error('Link inválido ou expirado. Peça um novo link ao grêmio.');
    document.documentElement.style.setProperty('--brand', d.cor || '#2f6fed');
    const f = d.ficha || {};
    const inputs = {};
    const form = h('form', { onsubmit: e => e.preventDefault() }, CAMPOS_FICHA.map(c => {
      let i;
      if (c.type === 'textarea') i = h('textarea', { style: { minHeight: '70px' } }, f[c.name] || '');
      else if (c.type === 'select') i = h('select', {}, h('option', { value: '' }, '—'), c.options.map(o => h('option', { value: o.value, selected: o.value === f[c.name] }, o.label)));
      else i = h('input', { type: c.type || 'text', value: f[c.name] || '' });
      inputs[c.name] = i;
      return h('label', { class: 'f' }, h('span', {}, c.label), i);
    }));
    const salvar = h('button', { class: 'btn primary block', onclick: async () => {
      const dados = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim() || null]));
      try { await rpc('salvar_ficha_portal', { p_token: token, p_dados: dados }); toast('Ficha salva. Obrigado!', 'ok'); } catch (e) { erro(e); }
    } }, 'Salvar ficha');
    clear(root, h('div', { class: 'auth' }, h('div', { class: 'card', style: { width: 'min(560px,100%)' } },
      h('h1', {}, 'Ficha médica'), h('p', { class: 'muted' }, `${d.nome}${d.turma ? ' · ' + d.turma : ''} — ${d.escola}`),
      h('p', { class: 'small muted' }, 'Preencha ou atualize sempre que algo mudar (novo remédio, alergia, contato). Só pessoas autorizadas do grêmio veem estes dados, e cada acesso fica registrado. Para menores de idade, o responsável deve preencher.'),
      form, salvar)));
  } catch (e) { clear(root, h('div', { class: 'auth' }, h('div', { class: 'card' }, h('h2', {}, 'Ficha médica'), h('p', {}, e.message)))); }
}

// ---------- início ----------
const rotaFicha = () => location.hash.match(/^#\/ficha\/([a-z0-9]+)/i)?.[1];
const rotaCarteirinha = () => location.hash.match(/^#\/c\/([a-z0-9-]+)/i)?.[1];
if (!initSupabase()) telaConfig();
else if (rotaCarteirinha()) telaCarteirinha(rotaCarteirinha());
else if (rotaFicha()) telaFicha(rotaFicha());
else iniciarSessao();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
