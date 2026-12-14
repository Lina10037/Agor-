import { h, clear, dt, empty, erro, toast, formModal, confirmar, btn, badge, table } from '../lib/ui.js';
import { sb, q } from '../lib/supa.js';
import { S, eqPode } from '../lib/state.js';
import { TIPOS_POPUP } from '../lib/popups.js';

// Avaplix publica pop-ups: manutenção, aviso, cobrança, notificação, atualização
export default async function render(el) {
  if (!S.equipe || !(eqPode('suporte') || eqPode('escolas'))) return clear(el, empty('Área da equipe Avaplix.', 'shield'));
  const [lista, escs] = await Promise.all([q(sb.from('popups').select('*').order('created_at', { ascending: false }).limit(200)), q(sb.from('escolas').select('id,nome').order('nome'))]);
  const editar = async p => {
    const v = await formModal(p ? 'Editar pop-up' : 'Novo pop-up', [
      { name: 'tipo', label: 'Tipo', type: 'select', required: true, options: Object.entries(TIPOS_POPUP).map(([value, [ic, label]]) => ({ value, label: `${ic} ${label}` })) },
      { name: 'titulo', label: 'Título', required: true }, { name: 'mensagem', label: 'Mensagem', type: 'textarea', required: true },
      { name: 'escola_id', label: 'Para', type: 'select', placeholder: 'Todas as escolas', options: escs.map(e => ({ value: e.id, label: 'Só ' + e.nome })) },
      { name: 'so_responsavel', label: 'Mostrar só para o responsável da escola', type: 'checkbox' },
      { name: 'inicio', label: 'Mostrar a partir de', type: 'datetime-local', value: new Date().toISOString() },
      { name: 'fim', label: 'Mostrar até (vazio = sem fim)', type: 'datetime-local' },
      { name: 'bloqueante', label: 'Bloquear o uso do sistema enquanto estiver ativo (manutenção)', type: 'checkbox' },
      { name: 'link', label: 'Link "Saiba mais" (opcional)', placeholder: 'https://…' },
      { name: 'ativo', label: 'Ativo', type: 'checkbox', value: true },
    ], p || { tipo: 'aviso', ativo: true }, { wide: true });
    if (!v) return;
    v.para_todas = !v.escola_id;
    if (v.bloqueante && !await confirmar('Pop-up bloqueante impede que as escolas usem o sistema até o horário de fim. Continuar?', 'Continuar', 'bad')) return;
    try { if (p) await q(sb.from('popups').update(v).eq('id', p.id)); else await q(sb.from('popups').insert(v)); toast('Pop-up salvo', 'ok'); render(el); } catch (e) { erro(e); }
  };
  const agora = new Date().toISOString();
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Pop-ups e avisos'), btn('Novo pop-up', () => editar(null), 'primary', 'plus')),
    h('p', { class: 'small muted' }, 'O pop-up aparece uma vez para cada pessoa quando ela entra no sistema (o bloqueante aparece sempre, até acabar). Cobranças vencidas já geram um lembrete automático para o responsável da escola.'),
    lista.length ? h('div', { class: 'card' }, table([
      { label: 'Pop-up', render: p => h('div', {}, h('div', { style: { fontWeight: 600 } }, `${TIPOS_POPUP[p.tipo][0]} ${p.titulo}`), h('div', { class: 'small muted' }, p.mensagem.slice(0, 90))) },
      { label: 'Para', render: p => (p.para_todas ? 'Todas as escolas' : escs.find(e => e.id === p.escola_id)?.nome || '—') + (p.so_responsavel ? ' (responsável)' : '') },
      { label: 'Período', render: p => `${dt(p.inicio, true)}${p.fim ? ' → ' + dt(p.fim, true) : ''}` },
      { label: '', render: p => !p.ativo ? badge('desligado') : p.fim && p.fim < agora ? badge('encerrado') : p.inicio > agora ? badge('agendado', 'brand') : badge(p.bloqueante ? 'BLOQUEANDO' : 'no ar', p.bloqueante ? 'bad' : 'ok') },
    ], lista, editar)) : empty('Nenhum pop-up criado.', 'megaphone'));
}
