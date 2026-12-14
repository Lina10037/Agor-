import { h, clear, icon, money, dt, empty, badge, toast, erro } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, ehAdm, atualizarPermissoes } from '../lib/state.js';

export function etapasQueEuDecido() {
  const st = [];
  if (pode('almoxarifado')) st.push('pendente_almox', 'parcial');
  if (pode('aprovar_presidencia')) st.push('pendente_presidencia');
  if (pode('aprovar_financeiro')) st.push('pendente_financeiro');
  if (ehAdm()) st.push('pendente_escola');
  if (pode('caixa') || pode('aprovar_financeiro')) st.push('aprovada', 'em_compra');
  return st;
}

export default async function (el) {
  const agora = new Date();
  const semana = new Date(Date.now() + 14 * 864e5).toISOString();
  const etapas = etapasQueEuDecido();

  const [lanc, pend, tarefas, avisos, reunioes, eventos, itens, substituto] = await Promise.all([
    q(sb.from('lancamentos').select('tipo,valor')),
    etapas.length ? q(sb.from('requisicoes').select('id,numero,titulo,status,valor_total,tipo').in('status', etapas).order('created_at')) : [],
    q(sb.from('tarefas').select('id,titulo,prazo,status,sala_id').eq('responsavel', S.user.id).neq('status', 'feito').order('prazo', { nullsFirst: false }).limit(8)),
    q(sb.from('avisos').select('*').order('fixado', { ascending: false }).order('created_at', { ascending: false }).limit(3)),
    q(sb.from('reunioes').select('id,titulo,data,local').gte('data', agora.toISOString()).lte('data', semana).order('data')),
    q(sb.from('eventos').select('id,nome,data,local').gte('data', agora.toISOString()).lte('data', semana).order('data')),
    pode('almoxarifado') ? q(sb.from('itens').select('nome,quantidade,minimo,unidade')) : [],
    S.cargo ? q(sb.from('cargos').select('id,nome').eq('substitui', S.cargo.id)) : [],
  ]);
  const [sols, oss, forms] = await Promise.all([
    q(sb.from('solicitacoes').select('id,numero,titulo,tipo,etapas,etapa,status,valor').eq('status', 'pendente')),
    q(sb.from('ordens_servico').select('id,numero,titulo,prioridade').eq('responsavel', S.user.id).in('status', ['aberta', 'em_andamento'])),
    q(sb.from('formularios').select('id,titulo,criado_por,para_todos,destino_setores,destino_membros').eq('ativo', true)),
  ]);
  const { etapaDecidoEu } = await import('./solicitacoes.js');
  const minhasResp = forms.length ? new Set((await q(sb.from('respostas_formulario').select('formulario_id').eq('membro_id', S.user.id))).map(r => r.formulario_id)) : new Set();
  const formsPend = forms.filter(f => f.criado_por !== S.user.id && !minhasResp.has(f.id) && (f.para_todos || f.destino_setores.includes(S.cargo?.setor) || f.destino_membros.includes(S.user.id)));
  pend.push(...sols.filter(etapaDecidoEu).map(x => ({ ...x, _sol: true })));

  const saldo = lanc.reduce((s, l) => s + (l.tipo === 'entrada' ? 1 : -1) * Number(l.valor), 0);
  const baixos = itens.filter(i => Number(i.minimo) > 0 && Number(i.quantidade) <= Number(i.minimo));
  const compromissos = [
    ...reunioes.map(r => ({ t: r.titulo, d: r.data, l: r.local, k: 'Reunião', go: '#/reunioes' })),
    ...eventos.map(e => ({ t: e.nome, d: e.data, l: e.local, k: 'Evento', go: '#/eventos' })),
  ].sort((a, b) => a.d.localeCompare(b.d));

  const ausencia = substituto.length ? h('div', { class: 'card row between' },
    h('div', {}, h('div', { class: 'list t' }, S.membro.ausente ? 'Você está marcado(a) como ausente' : 'Vai se ausentar?'),
      h('div', { class: 'small muted' }, `Enquanto ausente, ${substituto.map(s => s.nome).join(', ')} assume suas aprovações.`)),
    h('button', { class: 'btn ' + (S.membro.ausente ? 'primary' : ''), onclick: async () => {
      try {
        await rpc('definir_ausente', { p: !S.membro.ausente });
        S.membro.ausente = !S.membro.ausente; await atualizarPermissoes();
        toast(S.membro.ausente ? 'Ausência ativada' : 'Bem-vindo(a) de volta!', 'ok');
        location.reload();
      } catch (e) { erro(e); }
    } }, S.membro.ausente ? 'Voltei' : 'Marcar ausência')) : null;

  clear(el,
    h('div', { class: 'head' }, h('div', {},
      h('h1', {}, `Olá, ${S.membro.nome.split(' ')[0]}!`),
      h('div', { class: 'muted' }, `${S.tecnico ? 'Técnico Avaplix (modo técnico)' : S.cargo?.nome || (S.adm ? 'Responsável da escola' : 'Membro')} · ${S.escola.nome}`))),
    h('div', { class: 'grid stats' },
      stat(money(saldo), 'Saldo do caixa', '#/caixa'),
      stat(pend.length + oss.length + formsPend.length, 'Aguardando sua ação', '#/inicio'),
      stat(tarefas.length, 'Suas tarefas abertas', '#/salas'),
      pode('almoxarifado') ? stat(baixos.length, 'Itens abaixo do mínimo', '#/almoxarifado') : null),
    ausencia,
    h('div', { class: 'grid c2', style: { marginTop: '.85rem' } },
      bloco('Aguardando sua ação', 'cart', pend.length || oss.length || formsPend.length ? h('ul', { class: 'list' },
        pend.map(r => h('li', { class: 'click', onclick: () => { location.hash = (r._sol ? '#/solicitacoes/' : '#/requisicoes/') + r.id; } },
          h('div', { class: 'grow' }, h('div', { class: 't' }, `#${r.numero} ${r.titulo}`),
            h('div', { class: 's' }, r._sol ? 'Solicitação · ' + r.tipo + (r.valor ? ' · ' + money(r.valor) : '') : r.tipo === 'compra' ? money(r.valor_total) : 'Material do almoxarifado')),
          badge(['aprovada', 'em_compra'].includes(r.status) ? 'comprar' : r.status === 'parcial' ? 'atender' : 'decidir', 'warn'))),
        oss.map(o => h('li', { class: 'click', onclick: () => { location.hash = '#/os/' + o.id; } },
          h('div', { class: 'grow' }, h('div', { class: 't' }, `O.S. #${o.numero} ${o.titulo}`), h('div', { class: 's' }, 'Ordem de serviço com você')), badge(o.prioridade, o.prioridade === 'urgente' ? 'bad' : 'brand'))),
        formsPend.map(f => h('li', { class: 'click', onclick: () => { location.hash = '#/formularios/' + f.id; } },
          h('div', { class: 'grow' }, h('div', { class: 't' }, f.titulo), h('div', { class: 's' }, 'Formulário para responder')), badge('responder', 'warn')))) : empty('Nada pendente. 🎉', 'check')),
      bloco('Próximos 14 dias', 'cal', compromissos.length ? h('ul', { class: 'list' }, compromissos.map(c =>
        h('li', { class: 'click', onclick: () => { location.hash = c.go; } },
          h('div', { class: 'grow' }, h('div', { class: 't' }, c.t), h('div', { class: 's' }, `${dt(c.d, true)}${c.l ? ' · ' + c.l : ''}`)),
          badge(c.k, 'brand')))) : empty('Nenhum compromisso marcado.', 'cal')),
      bloco('Minhas tarefas', 'task', tarefas.length ? h('ul', { class: 'list' }, tarefas.map(t =>
        h('li', { class: 'click', onclick: () => { location.hash = '#/salas/' + t.sala_id + '/tarefas'; } },
          h('div', { class: 'grow' }, h('div', { class: 't' }, t.titulo), h('div', { class: 's' }, t.prazo ? 'Prazo ' + dt(t.prazo) : 'Sem prazo')),
          badge(t.status === 'fazendo' ? 'fazendo' : 'a fazer')))) : empty('Nenhuma tarefa com você.', 'task')),
      bloco('Avisos', 'bell', avisos.length ? h('ul', { class: 'list' }, avisos.map(a =>
        h('li', { class: 'click', onclick: () => { location.hash = '#/avisos'; } },
          h('div', { class: 'grow' }, h('div', { class: 't' }, (a.fixado ? '📌 ' : '') + a.titulo),
            h('div', { class: 's' }, a.texto.slice(0, 90)))))) : empty('Sem avisos.', 'bell')),
      baixos.length ? bloco('Estoque baixo', 'box', h('ul', { class: 'list' }, baixos.map(i =>
        h('li', {}, h('div', { class: 'grow t' }, i.nome), badge(`${Number(i.quantidade)} ${i.unidade}`, 'bad'))))) : null));
}

function stat(v, l, href) {
  return h('a', { class: 'card stat', href, style: { textDecoration: 'none', color: 'inherit' } },
    h('div', { class: 'v' }, String(v)), h('div', { class: 'l' }, l));
}
function bloco(titulo, ic, corpo) {
  return h('div', { class: 'card' }, h('div', { class: 'row', style: { marginBottom: '.3rem' } }, icon(ic), h('h2', { style: { margin: 0 } }, titulo)), corpo);
}
