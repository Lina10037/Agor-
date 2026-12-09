import { h, clear, money, bytes, empty, erro, toast, btn } from '../lib/ui.js';
import { sb, q, rpc } from '../lib/supa.js';
import { S, ehAdm } from '../lib/state.js';

export default async function render(el) {
  if (!ehAdm()) return clear(el, empty('Área exclusiva do ADM da escola.', 'shield'));
  const [esc, uso] = await Promise.all([q(sb.from('escolas').select('*').eq('id', S.escola.id).single()), rpc('uso_escola')]);
  const campos = {
    nome: h('input', { value: esc.nome }), responsavel: h('input', { value: esc.responsavel || '' }),
    telefone: h('input', { value: esc.telefone || '' }), cidade: h('input', { value: esc.cidade || '' }),
    cor: h('input', { type: 'color', value: esc.cor || '#2f6fed', style: { width: '80px', padding: '4px' } }),
    limite_aprovacao: h('input', { type: 'number', step: '0.01', value: esc.limite_aprovacao }),
  };
  const pct = Math.min(100, Math.round(uso.bytes / (uso.cota_mb * 1048576) * 100));
  clear(el,
    h('div', { class: 'head' }, h('h1', {}, 'Configurações da escola')),
    h('div', { class: 'grid c2' },
      h('div', { class: 'card' },
        h('label', { class: 'f' }, h('span', {}, 'Nome da escola'), campos.nome),
        h('label', { class: 'f' }, h('span', {}, 'Responsável'), campos.responsavel),
        h('label', { class: 'f' }, h('span', {}, 'Telefone'), campos.telefone),
        h('label', { class: 'f' }, h('span', {}, 'Cidade'), campos.cidade),
        h('label', { class: 'f' }, h('span', {}, 'Cor do sistema'), campos.cor),
        h('label', { class: 'f' }, h('span', {}, 'Compras acima deste valor precisam da aprovação do ADM da escola (R$)'), campos.limite_aprovacao),
        btn('Salvar', async () => {
          const dados = Object.fromEntries(Object.entries(campos).map(([k, i]) => [k, i.value.trim() || null]));
          dados.limite_aprovacao = Number(dados.limite_aprovacao || 0);
          if (!dados.nome) return toast('Informe o nome.', 'bad');
          try { await q(sb.from('escolas').update(dados).eq('id', esc.id)); Object.assign(S.escola, dados);
            document.documentElement.style.setProperty('--brand', dados.cor); toast('Configurações salvas', 'ok'); } catch (e) { erro(e); }
        }, 'primary')),
      h('div', { class: 'card' },
        h('h2', {}, 'Dados fixos'),
        h('p', {}, 'Código da escola (usado no login): ', h('b', {}, esc.codigo)),
        h('h2', { style: { marginTop: '1rem' } }, 'Armazenamento de arquivos'),
        h('div', { class: 'progress', style: { margin: '.5rem 0' } }, h('div', { style: { width: pct + '%', background: pct > 85 ? 'var(--bad)' : '' } })),
        h('p', { class: 'small muted' }, `${bytes(uso.bytes)} de ${uso.cota_mb} MB usados (${pct}%). Para aumentar a cota, fale com o suporte.`),
        h('p', { class: 'small muted' }, `Limite atual de aprovação: ${money(esc.limite_aprovacao)}.`))));
}
