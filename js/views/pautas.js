import { h, clear, dt, empty, erro, toast, formModal, confirmar, btn, badge, tabs } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, pode, ehAdm, membrosDaEscola, nomeMembro } from '../lib/state.js';

// Pautas (propostas de assunto para as reuniões) e votações (projetos, pautas e decisões)
const STP = { proposta: ['Proposta', 'warn'], aceita: ['Na pauta', 'brand'], em_discussao: ['Em discussão', 'brand'], deliberada: ['Deliberada', 'ok'], rejeitada: ['Rejeitada', 'bad'], adiada: ['Adiada', ''] };
const gestor = () => pode('reunioes') || ehAdm();

export default async function render(el, args, aba = 'pautas') {
  if (args?.[0] === 'votacao' && args[1]) return votacao(el, args[1]);
  const corpo = h('div');
  const abrir = k => (k === 'votacoes' ? votacoes(corpo) : pautas(corpo)).catch(e => clear(corpo, h('p', {}, e.message)));
  clear(el, h('div', { class: 'head' }, h('h1', {}, 'Pautas e votações')),
    tabs([['pautas', 'Pautas'], ['votacoes', 'Votações']], aba, abrir), corpo);
  await abrir(aba);
}

async function pautas(el) {
  const [lista, reus, membros] = await Promise.all([
    q(sb.from('pautas').select('*').order('ordem').order('created_at')),
    q(sb.from('reunioes').select('id,titulo,data').order('data', { ascending: false }).limit(40)),
    membrosDaEscola()]);
  const propor = async p => {
    const v = await formModal(p ? 'Editar pauta' : 'Propor assunto para a pauta', [
      { name: 'titulo', label: 'Assunto', required: true, placeholder: 'ex.: Trocar o horário do interclasse' },
      { name: 'descricao', label: 'Explicação / proposta', type: 'textarea' },
      { name: 'reuniao_id', label: 'Para qual reunião', type: 'select', placeholder: 'A definir', options: reus.map(r => ({ value: r.id, label: `${dt(r.data)} — ${r.titulo}` })) },
    ], p || {});
    if (!v) return;
    try { if (p) await q(sb.from('pautas').update(v).eq('id', p.id)); else await q(sb.from('pautas').insert(v)); toast(p ? 'Pauta salva' : 'Proposta enviada', 'ok'); pautas(el); } catch (e) { erro(e); }
  };
  const tratar = async p => {
    const v = await formModal(p.titulo, [
      { name: 'status', label: 'Situação', type: 'select', required: true, options: Object.entries(STP).map(([value, [label]]) => ({ value, label })) },
      { name: 'reuniao_id', label: 'Reunião', type: 'select', placeholder: 'A definir', options: reus.map(r => ({ value: r.id, label: `${dt(r.data)} — ${r.titulo}` })) },
      { name: 'ordem', label: 'Ordem na pauta', type: 'number' },
      { name: 'deliberacao', label: 'O que foi decidido', type: 'textarea' },
    ], p);
    if (!v) return;
    try { await q(sb.from('pautas').update(v).eq('id', p.id)); pautas(el); } catch (e) { erro(e); }
  };
  const levarVotacao = async p => {
    try {
      const vt = await q(sb.from('votacoes').insert({ titulo: p.titulo, descricao: p.descricao, pauta_id: p.id }).select().single());
      await q(sb.from('pautas').update({ status: 'em_discussao' }).eq('id', p.id));
      location.hash = '#/pautas/votacao/' + vt.id;
    } catch (e) { erro(e); }
  };
  const porReuniao = new Map([['', []]]);
  lista.forEach(p => { const k = p.reuniao_id || ''; if (!porReuniao.has(k)) porReuniao.set(k, []); porReuniao.get(k).push(p); });
  const nomeReu = id => { const r = reus.find(x => x.id === id); return r ? `${r.titulo} — ${dt(r.data)}` : 'Sem reunião definida'; };
  clear(el,
    h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Propor assunto', () => propor(null), 'primary', 'plus')),
    h('p', { class: 'small muted' }, 'Qualquer membro propõe assuntos. A Presidência/Secretaria organiza a pauta de cada reunião, registra o que foi decidido e pode abrir uma votação.'),
    lista.length ? [...porReuniao].filter(([, l]) => l.length).map(([rid, l]) => h('div', { class: 'card' }, h('h2', {}, nomeReu(rid)),
      h('ul', { class: 'list' }, l.map((p, i) => h('li', { style: { flexWrap: 'wrap' } },
        h('div', { style: { width: '26px', fontWeight: 800, color: 'var(--muted)' } }, String(i + 1)),
        h('div', { class: 'grow', style: { minWidth: '200px' } }, h('div', { class: 't' }, p.titulo),
          h('div', { class: 's' }, `Proposta por ${nomeMembro(membros, p.proposto_por)} · ${dt(p.created_at)}`),
          p.descricao ? h('div', { class: 's' }, p.descricao) : null,
          p.deliberacao ? h('div', { class: 's' }, h('b', {}, 'Decisão: '), p.deliberacao) : null),
        badge(...STP[p.status]),
        h('div', { class: 'row' },
          gestor() ? btn('Tratar', () => tratar(p), 'sm') : null,
          gestor() && !['deliberada', 'rejeitada'].includes(p.status) ? btn('Votar', () => levarVotacao(p), 'sm primary') : null,
          p.proposto_por === S.user.id && p.status === 'proposta' ? btn('Editar', () => propor(p), 'sm ghost') : null)))))) : empty('Nenhum assunto proposto ainda.', 'check'));
}

async function votacoes(el) {
  const lista = await q(sb.from('votacoes').select('*').order('created_at', { ascending: false }).limit(100));
  const setores = gestor() ? await rpc('setores_da_escola') : [];
  const [projetos] = await Promise.all([gestor() ? q(sb.from('solicitacoes').select('id,numero,titulo,descricao').eq('tipo', 'projeto').in('status', ['pendente', 'aprovada'])) : []]);
  const nova = async () => {
    const v = await formModal('Nova votação', [
      { name: 'titulo', label: 'O que está sendo votado', required: true },
      { name: 'descricao', label: 'Explicação', type: 'textarea' },
      { name: 'solicitacao_id', label: 'Projeto relacionado (opcional)', type: 'select', options: projetos.map(p => ({ value: p.id, label: `#${p.numero} ${p.titulo}` })) },
      { name: 'opcoes', label: 'Opções (separe por ;)', value: 'Sim; Não; Abstenção', required: true },
      { name: 'secreta', label: 'Voto secreto (ninguém vê quem votou em quê)', type: 'checkbox' },
      { name: 'setor', label: 'Quem vota', type: 'select', placeholder: 'Todos os membros do grêmio', options: setores.map(s => ({ value: s.setor, label: 'Só ' + s.nome })) },
      { name: 'fecha_em', label: 'Encerra em', type: 'datetime-local' },
      { name: 'quorum', label: 'Quórum mínimo de votos (opcional)', type: 'number' },
    ], { secreta: false }, { okLabel: 'Abrir votação', wide: true });
    if (!v) return;
    const { setor, opcoes, ...dados } = v;
    dados.opcoes = opcoes.split(';').map(x => x.trim()).filter(Boolean);
    if (dados.opcoes.length < 2) return toast('Coloque pelo menos duas opções.', 'bad');
    if (setor) { dados.para_todos = false; dados.destino_setores = [setor]; }
    try { const r = await q(sb.from('votacoes').insert(dados).select().single()); location.hash = '#/pautas/votacao/' + r.id; } catch (e) { erro(e); }
  };
  const agora = new Date().toISOString();
  const aberta = v => v.status === 'aberta' && (!v.fecha_em || v.fecha_em > agora);
  clear(el,
    gestor() ? h('div', { class: 'row', style: { marginBottom: '.8rem' } }, btn('Nova votação', nova, 'primary', 'plus')) : null,
    lista.length ? h('div', { class: 'card' }, h('ul', { class: 'list' }, lista.map(v => h('li', { class: 'click', onclick: () => { location.hash = '#/pautas/votacao/' + v.id; } },
      h('div', { class: 'grow' }, h('div', { class: 't' }, v.titulo), h('div', { class: 's' }, `${v.secreta ? 'Secreta' : 'Aberta'} · ${v.fecha_em ? 'até ' + dt(v.fecha_em, true) : 'sem prazo'}`)),
      badge(aberta(v) ? 'votação aberta' : 'encerrada', aberta(v) ? 'warn' : 'ok'))))) : empty('Nenhuma votação ainda.', 'check'));
}

async function votacao(el, id) {
  const v = await q(sb.from('votacoes').select('*').eq('id', id).maybeSingle());
  if (!v) return clear(el, empty('Votação não encontrada.'));
  const r = await rpc('resultado_votacao', { p_votacao: id });
  const aberta = v.status === 'aberta' && (!v.fecha_em || new Date(v.fecha_em) > new Date());
  const total = r.total || 0;
  const votar = async op => { try { await rpc('votar', { p_votacao: id, p_opcao: op }); toast('Voto registrado', 'ok'); votacao(el, id); } catch (e) { erro(e); } };
  const vencedor = Object.entries(r.contagem || {}).sort((a, b) => b[1] - a[1])[0];
  const quorumOk = !v.quorum || total >= v.quorum;
  clear(el,
    h('a', { href: '#/pautas', class: 'small' }, '‹ Pautas e votações'),
    h('div', { class: 'head' }, h('h1', {}, v.titulo), badge(aberta ? 'votação aberta' : 'encerrada', aberta ? 'warn' : 'ok')),
    v.descricao ? h('p', { style: { whiteSpace: 'pre-wrap' } }, v.descricao) : null,
    h('p', { class: 'small muted' }, `${v.secreta ? 'Voto secreto' : 'Voto aberto (os nomes aparecem)'} · ${total} de ${r.eleitores} votaram${v.quorum ? ` · quórum ${v.quorum}` : ''}${v.fecha_em ? ' · encerra ' + dt(v.fecha_em, true) : ''}`),
    aberta ? h('div', { class: 'card' }, h('h2', {}, r.meu_voto ? `Seu voto: ${r.meu_voto} (pode mudar até encerrar)` : 'Seu voto'),
      h('div', { class: 'grid tiles' }, v.opcoes.map(op => h('button', { class: 'btn ' + (r.meu_voto === op ? 'primary' : ''), style: { minHeight: '64px', fontSize: '1.05rem' }, onclick: () => votar(op) }, op)))) : null,
    h('div', { class: 'card' }, h('h2', {}, aberta ? 'Parcial' : 'Resultado'),
      v.opcoes.map(op => {
        const n = r.contagem?.[op] || 0, pct = total ? Math.round(n / total * 100) : 0;
        return h('div', { style: { marginBottom: '.7rem' } }, h('div', { class: 'row between' }, h('b', {}, op), h('span', {}, `${n} voto(s) · ${pct}%`)),
          h('div', { class: 'progress' }, h('div', { style: { width: pct + '%' } })));
      }),
      !aberta && vencedor ? h('p', {}, h('b', {}, quorumOk ? `Resultado: ${vencedor[0]}` : 'Quórum não atingido — votação sem validade')) : null,
      r.nominal?.length ? h('div', { style: { marginTop: '.8rem' } }, h('div', { class: 'small muted' }, 'Votos nominais'),
        h('ul', { class: 'list' }, r.nominal.map(x => h('li', {}, h('div', { class: 'grow' }, x.nome), badge(x.opcao))))) : null),
    aberta && (v.criado_por === S.user.id || gestor()) ? btn('Encerrar votação', async () => {
      if (!await confirmar('Encerrar a votação agora?', 'Encerrar', 'bad')) return;
      try {
        await q(sb.from('votacoes').update({ status: 'encerrada' }).eq('id', id));
        if (v.pauta_id && vencedor) await q(sb.from('pautas').update({ status: 'deliberada', deliberacao: `Votação: ${Object.entries(r.contagem).map(([k, n]) => `${k} ${n}`).join(', ')} — resultado: ${quorumOk ? vencedor[0] : 'sem quórum'}` }).eq('id', v.pauta_id));
        votacao(el, id);
      } catch (e) { erro(e); }
    }, 'bad', 'x') : null);
}
