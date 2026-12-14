import { h, clear, dt, empty, erro, toast, formModal, confirmar, modal, btn, icon, badge, tabs, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, ehAdm, PERMISSOES, membrosDaEscola } from '../lib/state.js';
import { criarConta, senhaProvisoria, definirSenha } from '../lib/contas.js';

export function mostrarCredenciais(nome, codigo, usuario, senha) {
  const texto = `Acesso ao Agorê — ${nome}\nCódigo da escola: ${codigo}\nUsuário: ${usuario}\nSenha provisória: ${senha}\n(no primeiro acesso você cria sua própria senha)`;
  return modal('Acesso criado', h('div', {},
    h('p', {}, 'Entregue estes dados para a pessoa. A senha provisória não aparece de novo.'),
    h('div', { class: 'card', style: { fontFamily: 'monospace', whiteSpace: 'pre-wrap' } }, texto)),
    { actions: [
      { label: 'Copiar', onclick: () => { navigator.clipboard.writeText(texto).then(() => toast('Copiado!', 'ok')); return false; } },
      navigator.share ? { label: 'Compartilhar', onclick: () => { navigator.share({ text: texto }).catch(() => {}); return false; } } : null,
      { label: 'Pronto', cls: 'primary', value: true }].filter(Boolean) });
}

export default async function (el) {
  if (!ehAdm()) return clear(el, empty('Área exclusiva do ADM da escola.', 'shield'));
  const corpo = h('div');
  const abrir = k => ({ membros, cargos, gestoes, registro }[k])(corpo).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Membros e cargos')),
    tabs([['membros', 'Membros'], ['cargos', 'Cargos e permissões'], ['gestoes', 'Gestões (mandatos)'], ['registro', 'Registro de ações']], 'membros', abrir), corpo);
  await abrir('membros');
}

async function membros(el) {
  const [lista, cargosL, gestoesL] = await Promise.all([
    q(sb.from('membros').select('*').order('ativo', { ascending: false }).order('nome')),
    q(sb.from('cargos').select('*').order('ordem')),
    q(sb.from('gestoes').select('*').order('created_at', { ascending: false })),
  ]);
  const ocupados = new Set(lista.filter(m => m.ativo && m.cargo_id).map(m => m.cargo_id));
  const optCargos = cargosL.map(c => ({ value: c.id, label: c.nome + (ocupados.has(c.id) ? ' (ocupado)' : '') }));
  const gestaoAtiva = gestoesL.find(g => g.ativa);
  const novo = async () => {
    const v = await formModal('Novo membro', [
      { name: 'nome', label: 'Nome', required: true },
      { name: 'usuario', label: 'Usuário para entrar', required: true, placeholder: 'ex.: joao.pres', help: 'Só letras minúsculas, números, ponto ou traço.' },
      { name: 'cargo', label: 'Cargo', type: 'select', options: optCargos },
      { name: 'turma', label: 'Turma', placeholder: 'ex.: 2º A' },
      { name: 'senha', label: 'Senha de acesso', placeholder: 'vazio = gerar uma provisória', help: 'Se você definir, a pessoa já entra com ela e pode trocar quando quiser.' },
      { name: 'gestao', label: 'Gestão', type: 'select', options: gestoesL.filter(g => g.ativa).map(g => ({ value: g.id, label: g.nome })), value: gestaoAtiva?.id },
      S.equipe ? { name: 'adm', label: 'Responsável da escola (só a Avaplix define)', type: 'checkbox' } : null,
    ].filter(Boolean), {}, { okLabel: 'Criar acesso' });
    if (!v) return;
    if (v.senha && v.senha.length < 6) return toast('A senha precisa ter pelo menos 6 caracteres.', 'bad');
    const senha = v.senha || senhaProvisoria();
    try {
      toast('Criando acesso…');
      const r = await criarConta({ escolaId: S.escola.id, nome: v.nome, usuario: v.usuario, senha,
        cargo: v.cargo, papel: v.adm ? 'adm_escola' : 'membro', turma: v.turma, gestao: v.gestao, trocarSenha: !v.senha });
      await membrosDaEscola(true);
      await mostrarCredenciais(v.nome, S.escola.codigo, r.usuario, senha);
      membros(el);
    } catch (e) { erro(e); }
  };
  const editar = async m => {
    const v = await formModal(`Editar ${m.nome}`, [
      { name: 'nome', label: 'Nome', required: true },
      { name: 'cargo_id', label: 'Cargo', type: 'select', options: optCargos },
      { name: 'turma', label: 'Turma' },
      { name: 'gestao_id', label: 'Gestão', type: 'select', options: gestoesL.map(g => ({ value: g.id, label: g.nome + (g.ativa ? '' : ' (encerrada)') })) },
      S.equipe ? { name: 'adm', label: 'Responsável/ADM da escola', type: 'checkbox', value: m.papel === 'adm_escola' } : null,
      m.id === S.escola.responsavel_id && !S.equipe ? null : { name: 'ativo', label: 'Acesso ativo', type: 'checkbox' },
      { name: 'ausente', label: 'Marcado como ausente (o substituto assume)', type: 'checkbox' },
    ].filter(Boolean), m);
    if (!v) return;
    if (m.id === S.user.id && v.ativo === false) return toast('Você não pode tirar o próprio acesso.', 'bad');
    const { adm, ...dados } = v;
    if (S.equipe) dados.papel = adm ? 'adm_escola' : 'membro';
    try { await q(sb.from('membros').update(dados).eq('id', m.id)); await membrosDaEscola(true); toast('Salvo', 'ok'); membros(el); } catch (e) { erro(e); }
  };
  const resetar = m => definirSenha(m, S.escola.codigo);
  const cargoNome = id => cargosL.find(c => c.id === id)?.nome;
  clear(el,
    h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Novo membro', novo, 'primary', 'plus'),
      h('span', { class: 'small muted' }, `${lista.filter(m => m.ativo).length} ativos · código da escola: `, h('b', {}, S.escola.codigo))),
    h('div', { class: 'card' }, table([
      { label: 'Nome', render: m => h('div', {}, h('div', { style: { fontWeight: 600 } }, m.nome), h('div', { class: 'small muted' }, '@' + m.usuario + (m.turma ? ' · ' + m.turma : ''))) },
      { label: 'Cargo', render: m => h('div', {}, cargoNome(m.cargo_id) || '—',
        m.id === S.escola.responsavel_id ? h('div', {}, badge('Responsável da escola', 'brand')) : m.papel === 'adm_escola' ? h('div', {}, badge('ADM', 'brand')) : null) },
      { label: 'Situação', render: m => !m.ativo ? badge('inativo') : m.ausente ? badge('ausente', 'warn') : m.trocar_senha ? badge('1º acesso pendente', 'warn') : badge('ativo', 'ok') },
      { label: '', render: m => h('div', { class: 'row' },
        h('button', { class: 'btn sm', onclick: e => { e.stopPropagation(); resetar(m); }, title: 'Nova senha' }, 'Senha'),
        h('button', { class: 'btn sm ghost', onclick: e => { e.stopPropagation(); editar(m); } }, icon('edit'))) },
    ], lista, editar)));
}

async function cargos(el) {
  const [lista, setores, ocupantes] = await Promise.all([
    q(sb.from('cargos').select('*').order('ordem')),
    rpc('setores_da_escola'),
    q(sb.from('membros').select('nome,cargo_id').eq('ativo', true)),
  ]);
  const nomeSetor = s => setores.find(x => x.setor === s)?.nome || s;
  const editar = async c => {
    const permsBox = h('div', { class: 'grid c2' }, Object.entries(PERMISSOES).map(([k, l]) =>
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: k, checked: c?.permissoes?.includes(k) }), l)));
    const nome = h('input', { value: c?.nome || '' });
    const setor = h('select', {}, setores.map(s => h('option', { value: s.setor, selected: s.setor === c?.setor }, s.nome)));
    const substitui = h('select', {}, h('option', { value: '' }, 'Não substitui ninguém'),
      lista.filter(x => x.id !== c?.id).map(x => h('option', { value: x.id, selected: x.id === c?.substitui }, x.nome)));
    const titular = h('input', { type: 'checkbox', checked: c ? c.titular : true });
    const ok = await modal(c ? 'Editar cargo' : 'Novo cargo', h('div', {},
      h('label', { class: 'f' }, h('span', {}, 'Nome do cargo *'), nome),
      h('label', { class: 'f' }, h('span', {}, 'Setor (sala que a pessoa acessa)'), setor),
      h('label', { class: 'f' }, h('span', {}, 'Substitui quando o titular estiver ausente'), substitui),
      h('label', { class: 'chk' }, titular, 'Cargo titular (não é 1º/2º auxiliar)'),
      h('div', { class: 'small muted', style: { margin: '.6rem 0 .4rem' } }, 'Permissões'), permsBox),
      { wide: true, actions: [{ label: 'Cancelar', value: false }, { label: 'Salvar', cls: 'primary', value: true }] });
    if (!ok || !nome.value.trim()) return;
    const dados = { nome: nome.value.trim(), setor: setor.value, substitui: substitui.value || null, titular: titular.checked,
      permissoes: [...permsBox.querySelectorAll('input:checked')].map(i => i.value) };
    try { if (c) await q(sb.from('cargos').update(dados).eq('id', c.id)); else await q(sb.from('cargos').insert({ ...dados, ordem: 50 })); cargos(el); } catch (e) { erro(e); }
  };
  const novoSetor = async () => {
    const v = await formModal('Nova diretoria', [
      { name: 'nome', label: 'Nome da diretoria', required: true, placeholder: 'ex.: Diretoria de Tecnologia' },
      { name: 'setor', label: 'Código curto', required: true, placeholder: 'ex.: tecnologia', help: 'Só letras minúsculas, números e _' },
    ]);
    if (!v) return;
    try { await rpc('criar_setor', { p_setor: v.setor.toLowerCase(), p_nome: v.nome }); toast('Diretoria criada com sala própria. Agora crie o cargo dela.', 'ok'); cargos(el); } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Novo cargo', () => editar(null), 'primary', 'plus'), btn('Nova diretoria', novoSetor, '', 'rooms')),
    h('div', { class: 'card' }, table([
      { label: 'Cargo', render: c => h('div', {}, h('div', { style: { fontWeight: 600 } }, c.nome), h('div', { class: 'small muted' }, nomeSetor(c.setor))) },
      { label: 'Ocupado por', render: c => ocupantes.filter(o => o.cargo_id === c.id).map(o => o.nome).join(', ') || '—' },
      { label: 'Permissões', render: c => h('div', { class: 'row' }, c.permissoes.map(p => badge(PERMISSOES[p] || p))) },
      { label: '', render: c => h('button', { class: 'btn sm ghost', onclick: async e => {
        e.stopPropagation();
        if (await confirmar(`Apagar o cargo "${c.nome}"? Quem ocupa fica sem cargo.`, 'Apagar', 'bad')) { try { await q(sb.from('cargos').delete().eq('id', c.id)); cargos(el); } catch (er) { erro(er); } }
      } }, icon('trash')) },
    ], lista, editar)));
}

async function gestoes(el) {
  const lista = await q(sb.from('gestoes').select('*').order('created_at', { ascending: false }));
  const nova = async () => {
    const v = await formModal('Nova gestão', [{ name: 'nome', label: 'Nome da chapa / gestão', required: true, placeholder: 'ex.: Chapa União 2027' }, { name: 'inicio', label: 'Início', type: 'date' }]);
    if (!v) return;
    try { await q(sb.from('gestoes').insert(v)); gestoes(el); } catch (e) { erro(e); }
  };
  clear(el,
    h('p', { class: 'small muted' }, 'Ao encerrar uma gestão, os membros dela perdem o acesso, mas atas, caixa, arquivos e histórico ficam para a próxima chapa.'),
    h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Nova gestão', nova, 'primary', 'plus')),
    h('div', { class: 'card' }, lista.length ? h('ul', { class: 'list' }, lista.map(g => h('li', {},
      h('div', { class: 'grow' }, h('div', { class: 't' }, g.nome), h('div', { class: 's' }, `${dt(g.inicio)} → ${g.fim ? dt(g.fim) : 'atual'}`)),
      g.ativa ? [badge('ativa', 'ok'), btn('Encerrar', async () => {
        if (!await confirmar(`Encerrar "${g.nome}"? Os membros dessa gestão perdem o acesso.`, 'Encerrar', 'bad')) return;
        try { await rpc('encerrar_gestao', { p_gestao: g.id }); toast('Gestão encerrada', 'ok'); gestoes(el); } catch (e) { erro(e); }
      }, 'sm')] : badge('encerrada')))) : empty('Nenhuma gestão.')));
}

async function registro(el) {
  const [lista, membros] = await Promise.all([q(sb.from('log_acoes').select('*').order('em', { ascending: false }).limit(150)), membrosDaEscola()]);
  const OP = { INSERT: 'criou', UPDATE: 'alterou', DELETE: 'apagou' };
  clear(el, h('div', { class: 'card' }, table([
    { label: 'Quando', render: l => dt(l.em, true) },
    { label: 'Quem', render: l => membros.find(m => m.id === l.por)?.nome || '—' },
    { label: 'Ação', render: l => `${OP[l.operacao] || l.operacao} em ${l.tabela}` },
  ], lista)));
}
