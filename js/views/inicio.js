import { h, clear, icon, money, dt, empty, badge, toast, erro } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, ehAdm, atualizarPermissoes } from '../lib/state.js';

export function etapasQueEuDecido() {
  const st = [];
  if (pode('almoxarifado')) st.push('pendente_almox');
  if (pode('aprovar_presidencia')) st.push('pendente_presidencia');
  if (pode('aprovar_financeiro')) st.push('pendente_financeiro');
  if (ehAdm()) st.push('pendente_escola');
  if (pode('caixa')) st.push('aprovada');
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
      stat(pend.length, 'Aguardando sua ação', '#/requisicoes'),
      stat(tarefas.length, 'Suas tarefas abertas', '#/salas'),
      pode('almoxarifado') ? stat(baixos.length, 'Itens abaixo do mínimo', '#/almoxarifado') : null),
    ausencia,
    h('div', { class: 'grid c2', style: { marginTop: '.85rem' } },
      bloco('Aguardando sua ação', 'cart', pend.length ? h('ul', { class: 'list' }, pend.map(r =>
        h('li', { class: 'click', onclick: () => { location.hash = '#/requisicoes/' + r.id; } },
          h('div', { class: 'grow' }, h('div', { class: 't' }, `#${r.numero} ${r.titulo}`),
            h('div', { class: 's' }, r.tipo === 'compra' ? money(r.valor_total) : 'Material do almoxarifado')),
          badge(r.status === 'aprovada' ? 'registrar compra' : 'decidir', 'warn')))) : empty('Nada pendente. 🎉', 'check')),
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
