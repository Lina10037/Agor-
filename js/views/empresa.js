import { h, clear, dt, bytes, empty, erro, toast, formModal, confirmar, btn, icon, badge, tabs, table } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S } from '../lib/state.js';
import { criarConta, senhaProvisoria } from '../lib/contas.js';
import { mostrarCredenciais } from './admin.js';

// Painel da empresa Agorê (Super ADM): escolas, acessos, uso e suporte
export default async function (el) {
  if (!S.superadm) return clear(el, empty('Área exclusiva da empresa Agorê.', 'shield'));
  const corpo = h('div');
  const abrir = k => ({ escolas, chamados }[k])(corpo).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Empresa Agorê')),
    tabs([['escolas', 'Escolas e uso'], ['chamados', 'Chamados de suporte']], 'escolas', abrir), corpo);
  await abrir('escolas');
}

const LIMITE_DB = 500 * 1048576, LIMITE_ARQ = 1024 * 1048576;

async function escolas(el) {
  const p = await rpc('painel_plataforma');
  const pctDb = Math.round(p.db_bytes / LIMITE_DB * 100), pctArq = Math.round(p.arquivos_bytes / LIMITE_ARQ * 100);
  const nova = async () => {
    const v = await formModal('Nova escola', [
      { name: 'nome', label: 'Nome da escola', required: true },
      { name: 'codigo', label: 'Código (usado no login)', required: true, placeholder: 'ex.: ee-joao-silva', help: 'Minúsculas, números e traço. Não pode mudar depois.' },
      { name: 'cidade', label: 'Cidade' }, { name: 'responsavel', label: 'Responsável' }, { name: 'telefone', label: 'Telefone' },
      { name: 'cota_mb', label: 'Cota de arquivos (MB)', type: 'number', value: 50 },
      { name: 'adm_nome', label: 'Nome do ADM da escola', required: true },
      { name: 'adm_usuario', label: 'Usuário do ADM', required: true, placeholder: 'ex.: diretor' },
    ], {}, { okLabel: 'Criar escola' });
    if (!v) return;
    const codigo = v.codigo.toLowerCase().trim();
    try {
      const esc = await q(sb.from('escolas').insert({ nome: v.nome, codigo, cidade: v.cidade, responsavel: v.responsavel, telefone: v.telefone, cota_mb: v.cota_mb || 50 }).select().single());
      const senha = senhaProvisoria();
      const r = await criarConta({ escolaId: esc.id, codigo, nome: v.adm_nome, usuario: v.adm_usuario, senha, papel: 'adm_escola' });
      await mostrarCredenciais(v.adm_nome, codigo, r.usuario, senha);
      escolas(el);
    } catch (e) { erro(e); }
  };
  const gerir = async e => {
    const adms = await q(sb.from('membros').select('id,nome,usuario').eq('escola_id', e.id).eq('papel', 'adm_escola'));
    const acao = await formModal(e.nome, [
      { name: 'cota_mb', label: 'Cota de arquivos (MB)', type: 'number', value: e.cota_mb },
      { name: 'ativa', label: 'Escola ativa (desmarque para bloquear o acesso)', type: 'checkbox', value: e.ativa },
      { name: 'reset', label: 'Gerar nova senha para o ADM', type: 'select', options: adms.map(a => ({ value: a.id, label: `${a.nome} (@${a.usuario})` })) },
      { name: 'novo_adm', label: 'Ou criar outro ADM — usuário', placeholder: 'deixe vazio para não criar' },
      { name: 'novo_adm_nome', label: 'Nome do novo ADM' },
    ], {}, { okLabel: 'Aplicar' });
    if (!acao) return;
    try {
      await q(sb.from('escolas').update({ cota_mb: acao.cota_mb || e.cota_mb, ativa: acao.ativa }).eq('id', e.id));
      if (acao.reset) {
        const senha = senhaProvisoria(); const a = adms.find(x => x.id === acao.reset);
        await rpc('redefinir_senha', { p_uid: a.id, p_senha: senha });
        await mostrarCredenciais(a.nome, e.codigo, a.usuario, senha);
      }
      if (acao.novo_adm) {
        const senha = senhaProvisoria();
        const r = await criarConta({ escolaId: e.id, codigo: e.codigo, nome: acao.novo_adm_nome || acao.novo_adm, usuario: acao.novo_adm, senha, papel: 'adm_escola' });
        await mostrarCredenciais(acao.novo_adm_nome || acao.novo_adm, e.codigo, r.usuario, senha);
      }
      toast('Escola atualizada', 'ok'); escolas(el);
    } catch (er) { erro(er); }
  };
  clear(el,
    h('div', { class: 'grid c3' },
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, String(p.escolas.length)), h('div', { class: 'l' }, 'Escolas')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, bytes(p.db_bytes)), h('div', { class: 'l' }, `Banco de dados · ${pctDb}% de 500 MB`),
        h('div', { class: 'progress', style: { marginTop: '.4rem' } }, h('div', { style: { width: Math.min(100, pctDb) + '%', background: pctDb > 70 ? 'var(--bad)' : '' } }))),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, bytes(p.arquivos_bytes)), h('div', { class: 'l' }, `Arquivos · ${pctArq}% de 1 GB`),
        h('div', { class: 'progress', style: { marginTop: '.4rem' } }, h('div', { style: { width: Math.min(100, pctArq) + '%', background: pctArq > 70 ? 'var(--bad)' : '' } })))),
    pctDb > 70 || pctArq > 70 ? h('div', { class: 'card', style: { borderColor: 'var(--bad)' } }, '⚠️ Uso acima de 70% do plano gratuito do Supabase. Limpe dados antigos ou considere o plano Pro.') : null,
    h('div', { class: 'row', style: { margin: '.85rem 0' } }, btn('Nova escola', nova, 'primary', 'plus'),
      btn('Limpar chats com mais de 1 ano', async () => {
        if (!await confirmar('Apagar mensagens de chat e registros de ações com mais de 365 dias em TODAS as escolas?', 'Limpar', 'bad')) return;
        try { const n = await rpc('limpar_mensagens_antigas', { p_dias: 365 }); toast(`${n} mensagens apagadas`, 'ok'); escolas(el); } catch (e) { erro(e); }
      }, '', 'trash')),
    h('div', { class: 'card' }, table([
      { label: 'Escola', render: e => h('div', {}, h('div', { style: { fontWeight: 600 } }, e.nome), h('div', { class: 'small muted' }, `${e.codigo}${e.cidade ? ' · ' + e.cidade : ''}`)) },
      { label: 'Membros', num: true, key: 'membros' },
      { label: 'Arquivos', num: true, render: e => `${bytes(e.bytes)} / ${e.cota_mb} MB` },
      { label: 'Mensagens', num: true, key: 'mensagens' },
      { label: 'Situação', render: e => h('div', { class: 'row' }, e.ativa ? badge('ativa', 'ok') : badge('bloqueada', 'bad'), e.chamados ? badge(`${e.chamados} chamado(s)`, 'warn') : null) },
    ], p.escolas, gerir)));
}

async function chamados(el) {
  const [lista, escs] = await Promise.all([
    q(sb.from('chamados').select('*').order('status').order('created_at', { ascending: false }).limit(200)),
    q(sb.from('escolas').select('id,nome')),
  ]);
  const responder = async c => {
    const v = await formModal(c.assunto, [
      { name: 'resposta', label: 'Resposta', type: 'textarea', required: true },
      { name: 'status', label: 'Situação', type: 'select', required: true, options: [{ value: 'respondido', label: 'Respondido' }, { value: 'fechado', label: 'Fechado' }, { value: 'aberto', label: 'Aberto' }] },
    ], { ...c, status: 'respondido' });
    if (!v) return;
    try { await q(sb.from('chamados').update(v).eq('id', c.id)); chamados(el); } catch (e) { erro(e); }
  };
  clear(el, h('div', { class: 'card' }, lista.length ? h('ul', { class: 'list' }, lista.map(c => h('li', { class: 'click', onclick: () => responder(c) },
    icon('help'),
    h('div', { class: 'grow' }, h('div', { class: 't' }, c.assunto), h('div', { class: 's' }, `${escs.find(e => e.id === c.escola_id)?.nome || ''} · ${dt(c.created_at, true)}`),
      h('div', { class: 's', style: { whiteSpace: 'pre-wrap' } }, c.texto)),
    badge(c.status, c.status === 'aberto' ? 'warn' : c.status === 'respondido' ? 'brand' : 'ok')))) : empty('Nenhum chamado.', 'help')));
}
