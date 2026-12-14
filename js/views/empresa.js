import { h, clear, dt, money, bytes, empty, erro, toast, formModal, confirmar, btn, badge, tabs, table, hoje } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, eqPode } from '../lib/state.js';
import { criarConta, senhaProvisoria, definirSenha } from '../lib/contas.js';
import { mostrarCredenciais } from './admin.js';
import { recarregarSessao } from '../app.js';

// Área da Avaplix: escolas, responsáveis, planos, limites, cobranças e acesso técnico
const PAG = { isento: ['Isento', ''], em_dia: ['Em dia', 'ok'], pendente: ['Pendente', 'warn'], atrasado: ['Atrasado', 'bad'] };
const LIMITE_DB = 500 * 1048576, LIMITE_ARQ = 1024 * 1048576;

export default async function (el, args) {
  if (!S.equipe) return clear(el, empty('Área exclusiva da equipe Avaplix.', 'shield'));
  if (args?.[0]) return escola(el, args[0]);
  const corpo = h('div');
  const abas = [['escolas', 'Escolas']];
  if (eqPode('cobranca')) abas.push(['planos', 'Planos'], ['cobrancas', 'Cobranças']);
  const abrir = k => ({ escolas, planos, cobrancas }[k])(corpo).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Avaplix — escolas')), tabs(abas, 'escolas', abrir), corpo);
  await abrir('escolas');
}

async function escolas(el) {
  const [p, planosL] = await Promise.all([rpc('painel_plataforma'), q(sb.from('planos').select('*').eq('ativo', true).order('valor_mensal'))]);
  const pctDb = Math.round(p.db_bytes / LIMITE_DB * 100), pctArq = Math.round(p.arquivos_bytes / LIMITE_ARQ * 100);
  const nova = async () => {
    const v = await formModal('Nova escola', [
      { name: 'nome', label: 'Nome da escola', required: true },
      { name: 'codigo', label: 'Código (usado no login)', required: true, placeholder: 'ex.: ee-joao-silva', help: 'Só letras sem acento, números e traço, sem espaço (ex.: ee-joao-silva). Não pode mudar depois.' },
      { name: 'cidade', label: 'Cidade' }, { name: 'telefone', label: 'Telefone da escola' },
      { name: 'plano', label: 'Plano', type: 'select', required: true, options: planosL.map(x => ({ value: x.id, label: `${x.nome} — ${x.cota_mb} MB, ${x.max_membros} membros, ${money(x.valor_mensal)}/mês` })) },
      { name: 'resp_nome', label: 'Nome do responsável da escola', required: true },
      { name: 'resp_usuario', label: 'Usuário do responsável', required: true, placeholder: 'ex.: diretora.ana' },
      { name: 'resp_senha', label: 'Senha de acesso do responsável', type: 'text', placeholder: 'deixe vazio para gerar uma provisória', help: 'Se você definir a senha, o responsável entra com ela e pode trocar quando quiser em Meu perfil.' },
    ], { plano: planosL[0]?.id }, { okLabel: 'Criar escola' });
    if (!v) return;
    const codigo = v.codigo.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[\s_.]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (codigo.length < 3 || codigo.length > 40) return toast('O código precisa ter de 3 a 40 letras, números ou traços (ex.: ee-joao-silva).', 'bad');
    if (['empresa', 'avaplix', 'admin'].includes(codigo)) return toast('Esse código é reservado. Escolha outro.', 'bad');
    if (codigo !== v.codigo.trim() && !await confirmar(`O código vai ficar assim: ${codigo}. Usar esse código?`, 'Usar')) return;
    try {
      const esc = await q(sb.from('escolas').insert({ nome: v.nome, codigo, cidade: v.cidade, telefone: v.telefone }).select().single());
      if (v.plano) await rpc('aplicar_plano', { p_escola: esc.id, p_plano: v.plano });
      if (v.resp_senha && v.resp_senha.length < 6) throw new Error('A senha precisa ter pelo menos 6 caracteres.');
      const senha = v.resp_senha || senhaProvisoria();
      const r = await criarConta({ escolaId: esc.id, nome: v.resp_nome, usuario: v.resp_usuario, senha, papel: 'adm_escola', trocarSenha: !v.resp_senha });
      await mostrarCredenciais(v.resp_nome, codigo, r.usuario, senha);
      location.hash = '#/empresa/' + esc.id;
    } catch (e) { erro(e); }
  };
  clear(el,
    h('div', { class: 'grid stats' },
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, String(p.escolas.length)), h('div', { class: 'l' }, 'Escolas')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, money(p.escolas.filter(e => e.ativa).reduce((s, e) => s + Number(e.valor_mensal || 0), 0))), h('div', { class: 'l' }, 'Receita mensal (planos)')),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, bytes(p.db_bytes)), h('div', { class: 'l' }, `Banco · ${pctDb}% de 500 MB`),
        h('div', { class: 'progress', style: { marginTop: '.4rem' } }, h('div', { style: { width: Math.min(100, pctDb) + '%', background: pctDb > 70 ? 'var(--bad)' : '' } }))),
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, bytes(p.arquivos_bytes)), h('div', { class: 'l' }, `Arquivos · ${pctArq}% de 1 GB`),
        h('div', { class: 'progress', style: { marginTop: '.4rem' } }, h('div', { style: { width: Math.min(100, pctArq) + '%', background: pctArq > 70 ? 'var(--bad)' : '' } })))),
    pctDb > 70 || pctArq > 70 ? h('div', { class: 'card', style: { borderColor: 'var(--bad)' } }, '⚠️ Uso acima de 70% do plano gratuito do Supabase. Limpe dados antigos ou passe para o plano Pro.') : null,
    eqPode('escolas') ? h('div', { class: 'row', style: { margin: '.85rem 0' } }, btn('Nova escola', nova, 'primary', 'plus'),
      btn('Limpar chats com mais de 1 ano', async () => {
        if (!await confirmar('Apagar mensagens de chat e registros com mais de 365 dias em TODAS as escolas?', 'Limpar', 'bad')) return;
        try { const n = await rpc('limpar_mensagens_antigas', { p_dias: 365 }); toast(`${n} mensagens apagadas`, 'ok'); escolas(el); } catch (e) { erro(e); }
      }, '', 'trash')) : h('div', { style: { height: '.85rem' } }),
    h('div', { class: 'card' }, table([
      { label: 'Escola', render: e => h('div', {}, h('div', { style: { fontWeight: 600 } }, e.nome),
        h('div', { class: 'small muted' }, `${e.codigo} · responsável: ${e.responsavel || '—'}`)) },
      { label: 'Plano', render: e => h('div', {}, e.plano || 'Personalizado', h('div', { class: 'small muted' }, money(e.valor_mensal) + '/mês')) },
      { label: 'Uso', render: e => h('div', { class: 'small' }, `${e.membros}/${e.max_membros} membros`, h('br'), `${bytes(e.bytes)} / ${e.cota_mb} MB`) },
      { label: 'Situação', render: e => h('div', { class: 'row' },
        e.ativa ? badge(...PAG[e.situacao_pagamento] || ['—']) : badge('bloqueada', 'bad'),
        e.cobrancas_atrasadas ? badge(`${e.cobrancas_atrasadas} cobrança(s) vencida(s)`, 'bad') : null,
        e.chamados ? badge(`${e.chamados} ticket(s)`, 'warn') : null) },
    ], p.escolas, e => { location.hash = '#/empresa/' + e.id; })));
}

async function escola(el, id) {
  const [e, membros, cobr, planosL] = await Promise.all([
    q(sb.from('escolas').select('*').eq('id', id).single()),
    q(sb.from('membros').select('id,nome,usuario,papel,ativo,cargo_id').eq('escola_id', id).order('nome')),
    eqPode('cobranca') || eqPode('escolas') ? q(sb.from('cobrancas').select('*').eq('escola_id', id).order('vencimento', { ascending: false })) : [],
    q(sb.from('planos').select('*').order('valor_mensal')),
  ]);
  const resp = membros.find(m => m.id === e.responsavel_id);
  const recarregar = () => escola(el, id);

  const acessar = async () => {
    const abertas = await q(sb.from('os_suporte').select('numero,titulo,tipo,status').eq('escola_id', id).in('status', ['aberta', 'em_atendimento']).order('numero', { ascending: false }));
    const v = await formModal(`Acessar ${e.nome} como técnico`, [
      { name: 'os', label: 'O.S. de suporte em aberto desta escola', type: 'select', placeholder: abertas.length ? 'Escolha a O.S.' : 'Nenhuma O.S. aberta — digite o número ou abra uma nova',
        options: abertas.map(o => ({ value: o.numero, label: `Nº ${o.numero} — ${o.titulo} (${o.status === 'aberta' ? 'aberta' : 'em atendimento'})` })) },
      { name: 'numero', label: 'Ou digite o número da O.S.', type: 'number' },
      { name: 'nova', label: 'Abrir uma O.S. nova agora (dúvida, cadastro, ajuda…)', type: 'checkbox', value: !abertas.length },
    ], {}, { okLabel: 'Continuar' });
    if (!v) return;
    let num = Number(v.os || v.numero || 0);
    if (v.nova || !num) {
      const { novaOSSuporte } = await import('./ossuporte.js');
      num = await novaOSSuporte(id);
      if (!num) return;
    }
    try {
      await rpc('entrar_como_tecnico', { p_escola: id, p_os: num });
      location.hash = '#/inicio'; await recarregarSessao();
      toast(`Você está na escola pela O.S. nº ${num}. O responsável foi avisado.`, 'ok');
    } catch (er) { erro(er); }
  };
  const limites = async () => {
    const v = await formModal('Plano, limites e cobrança', [
      { name: 'plano', label: 'Aplicar um plano (preenche cota, membros e valor)', type: 'select', placeholder: 'Não mudar o plano', options: planosL.map(x => ({ value: x.id, label: `${x.nome} — ${x.cota_mb} MB, ${x.max_membros} membros, ${money(x.valor_mensal)}` })) },
      { name: 'cota_mb', label: 'Cota de arquivos (MB) — ajuste manual', type: 'number' },
      { name: 'max_membros', label: 'Máximo de membros', type: 'number' },
      { name: 'valor_mensal', label: 'Valor mensal (R$)', type: 'money' },
      { name: 'situacao_pagamento', label: 'Situação do pagamento', type: 'select', required: true, options: Object.entries(PAG).map(([value, [label]]) => ({ value, label })) },
      { name: 'ativa', label: 'Escola ativa (desmarque para bloquear o acesso de todos)', type: 'checkbox' },
      { name: 'observacoes', label: 'Observações internas (só a Avaplix vê)', type: 'textarea' },
    ], e);
    if (!v) return;
    try {
      const { plano, ...dados } = v;
      await q(sb.from('escolas').update(dados).eq('id', id));
      if (plano) await rpc('aplicar_plano', { p_escola: id, p_plano: plano });
      toast('Escola atualizada', 'ok'); recarregar();
    } catch (er) { erro(er); }
  };
  const trocarResp = async () => {
    const v = await formModal('Trocar responsável da escola', [
      { name: 'existente', label: 'Escolher um membro atual', type: 'select', placeholder: 'Ninguém — criar um novo responsável',
        options: membros.filter(m => m.id !== e.responsavel_id).map(m => ({ value: m.id, label: `${m.nome} (@${m.usuario})${m.ativo ? '' : ' — inativo'}` })) },
      { name: 'nome', label: 'Ou nome do novo responsável' },
      { name: 'usuario', label: 'Usuário do novo responsável' },
      { name: 'senha', label: 'Senha do novo responsável', placeholder: 'vazio = gerar provisória' },
      { name: 'desativar', label: 'Tirar o acesso do responsável antigo', type: 'checkbox' },
    ], {}, { okLabel: 'Trocar' });
    if (!v) return;
    try {
      let novo = v.existente, senha = null, usuario = null;
      if (!novo) {
        if (!v.nome || !v.usuario) return toast('Escolha um membro ou preencha nome e usuário do novo responsável.', 'bad');
        if (v.senha && v.senha.length < 6) return toast('A senha precisa ter pelo menos 6 caracteres.', 'bad');
        senha = v.senha || senhaProvisoria();
        const r = await criarConta({ escolaId: id, nome: v.nome, usuario: v.usuario, senha, papel: 'membro', trocarSenha: !v.senha });
        novo = r.uid; usuario = r.usuario;
      }
      await rpc('trocar_responsavel', { p_escola: id, p_novo: novo, p_desativar_antigo: !!v.desativar });
      if (senha) await mostrarCredenciais(v.nome, e.codigo, usuario, senha);
      toast('Responsável trocado', 'ok'); recarregar();
    } catch (er) { erro(er); }
  };
  const novaSenha = m => definirSenha(m, e.codigo);
  const novaCobranca = async () => {
    const v = await formModal('Nova cobrança', [
      { name: 'descricao', label: 'Descrição', required: true, value: `Mensalidade Agorê — ${new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}` },
      { name: 'valor', label: 'Valor (R$)', type: 'money', required: true, value: e.valor_mensal },
      { name: 'vencimento', label: 'Vencimento', type: 'date', required: true, value: hoje() },
    ]);
    if (!v) return;
    try { await q(sb.from('cobrancas').insert({ ...v, escola_id: id })); toast('Cobrança criada', 'ok'); recarregar(); } catch (er) { erro(er); }
  };
  const marcar = async (c, status) => {
    try { await q(sb.from('cobrancas').update({ status, pago_em: status === 'paga' ? hoje() : null }).eq('id', c.id)); recarregar(); } catch (er) { erro(er); }
  };
  const planoNome = planosL.find(x => x.id === e.plano_id)?.nome || 'Personalizado';
  clear(el,
    h('a', { href: '#/empresa', class: 'small' }, '‹ Escolas'),
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, e.nome), h('div', { class: 'muted small' }, `Código: ${e.codigo}${e.cidade ? ' · ' + e.cidade : ''}${e.telefone ? ' · ' + e.telefone : ''}`)),
      h('div', { class: 'row' }, e.ativa ? badge('ativa', 'ok') : badge('bloqueada', 'bad'),
        eqPode('acessar_escolas') ? btn('Acessar como técnico', acessar, 'primary', 'shield') : null)),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' }, h('h2', {}, 'Responsável da escola'),
        resp ? [h('p', {}, h('b', {}, resp.nome), ` (@${resp.usuario})`), !resp.ativo ? badge('inativo', 'bad') : null] : h('p', { class: 'muted' }, 'Sem responsável definido.'),
        eqPode('escolas') ? h('div', { class: 'row' }, btn('Trocar responsável', trocarResp, '', 'users'),
          resp ? btn('Nova senha', () => novaSenha(resp), 'sm') : null) : null),
      h('div', { class: 'card' }, h('h2', {}, 'Plano e limites'),
        h('p', {}, h('b', {}, planoNome), ` · ${money(e.valor_mensal)}/mês`),
        h('p', { class: 'small' }, `${membros.filter(m => m.ativo).length} de ${e.max_membros} membros · cota de ${e.cota_mb} MB · limite de aprovação ${money(e.limite_aprovacao)}`),
        h('div', { class: 'row' }, badge(...PAG[e.situacao_pagamento] || ['—'])),
        e.observacoes ? h('p', { class: 'small muted', style: { whiteSpace: 'pre-wrap' } }, e.observacoes) : null,
        eqPode('cobranca') || eqPode('escolas') ? btn('Alterar plano e limites', limites, 'sm', 'edit') : null)),
    eqPode('cobranca') ? h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, 'Cobranças'), btn('Nova cobrança', novaCobranca, 'sm primary', 'plus')),
      h('p', { class: 'small muted' }, 'O pagamento é feito fora do sistema. Aqui você registra e marca como pago. A escola vê as cobranças dela em "Plano e configurações".'),
      table([
        { label: 'Vencimento', render: c => dt(c.vencimento) }, { label: 'Descrição', key: 'descricao' },
        { label: 'Valor', num: true, render: c => money(c.valor) },
        { label: 'Situação', render: c => c.status === 'paga' ? badge('paga ' + dt(c.pago_em), 'ok') : c.status === 'cancelada' ? badge('cancelada')
          : badge(c.vencimento < hoje() ? 'vencida' : 'aberta', c.vencimento < hoje() ? 'bad' : 'warn') },
        { label: '', render: c => c.status === 'aberta' ? h('div', { class: 'row' }, btn('Pago', () => marcar(c, 'paga'), 'sm ok'), btn('Cancelar', () => marcar(c, 'cancelada'), 'sm ghost')) : null },
      ], cobr)) : null,
    h('div', { class: 'card' }, h('h2', {}, `Membros (${membros.length})`),
      h('p', { class: 'small muted' }, 'Para cadastrar membros ou mudar acessos no lugar da escola, use "Acessar como técnico".'),
      table([
        { label: 'Nome', render: m => h('div', {}, m.nome, h('div', { class: 'small muted' }, '@' + m.usuario)) },
        { label: '', render: m => h('div', { class: 'row' }, m.id === e.responsavel_id ? badge('responsável', 'brand') : null, m.ativo ? null : badge('inativo')) },
        eqPode('escolas') ? { label: '', render: m => btn('Nova senha', () => novaSenha(m), 'sm') } : null,
      ].filter(Boolean), membros)));
}

async function planos(el) {
  const lista = await q(sb.from('planos').select('*').order('valor_mensal'));
  const editar = async pl => {
    const v = await formModal(pl ? 'Editar plano' : 'Novo plano', [
      { name: 'nome', label: 'Nome', required: true }, { name: 'cota_mb', label: 'Espaço de arquivos (MB)', type: 'number', required: true },
      { name: 'max_membros', label: 'Máximo de membros', type: 'number', required: true }, { name: 'valor_mensal', label: 'Valor mensal (R$)', type: 'money', required: true },
      { name: 'ativo', label: 'Disponível para venda', type: 'checkbox', value: true },
    ], pl || { ativo: true });
    if (!v) return;
    try { if (pl) await q(sb.from('planos').update(v).eq('id', pl.id)); else await q(sb.from('planos').insert(v)); planos(el); } catch (e) { erro(e); }
  };
  clear(el,
    h('p', { class: 'small muted' }, 'Mudar um plano aqui não altera as escolas que já o usam. Para atualizar uma escola, aplique o plano de novo na página dela.'),
    h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Novo plano', () => editar(null), 'primary', 'plus')),
    h('div', { class: 'card' }, table([
      { label: 'Plano', key: 'nome' }, { label: 'Espaço', num: true, render: x => x.cota_mb + ' MB' },
      { label: 'Membros', num: true, key: 'max_membros' }, { label: 'Valor/mês', num: true, render: x => money(x.valor_mensal) },
      { label: '', render: x => x.ativo ? badge('à venda', 'ok') : badge('pausado') },
    ], lista, editar)));
}

async function cobrancas(el) {
  const [lista, escs] = await Promise.all([
    q(sb.from('cobrancas').select('*').neq('status', 'cancelada').order('vencimento', { ascending: false }).limit(300)),
    q(sb.from('escolas').select('id,nome')),
  ]);
  const abertas = lista.filter(c => c.status === 'aberta');
  clear(el,
    h('div', { class: 'grid stats' },
      h('div', { class: 'card stat' }, h('div', { class: 'v' }, money(abertas.reduce((s, c) => s + Number(c.valor), 0))), h('div', { class: 'l' }, 'Em aberto')),
      h('div', { class: 'card stat' }, h('div', { class: 'v', style: { color: 'var(--bad)' } }, money(abertas.filter(c => c.vencimento < hoje()).reduce((s, c) => s + Number(c.valor), 0))), h('div', { class: 'l' }, 'Vencido'))),
    h('div', { class: 'card', style: { marginTop: '.85rem' } }, table([
      { label: 'Escola', render: c => escs.find(x => x.id === c.escola_id)?.nome || '—' },
      { label: 'Vencimento', render: c => dt(c.vencimento) }, { label: 'Descrição', key: 'descricao' },
      { label: 'Valor', num: true, render: c => money(c.valor) },
      { label: '', render: c => c.status === 'paga' ? badge('paga', 'ok') : badge(c.vencimento < hoje() ? 'vencida' : 'aberta', c.vencimento < hoje() ? 'bad' : 'warn') },
    ], lista, c => { location.hash = '#/empresa/' + c.escola_id; })));
}
