'use client';

import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, Plus, Trash2, X } from 'lucide-react';
import { BuscaBling, distribuirParcelas } from '../orcamentos/ModalGerarVenda';
import { carregarEditorPedidoQuadro, salvarEditorPedidoQuadro } from './acoesFinanceiro';

type Dados = NonNullable<Awaited<ReturnType<typeof carregarEditorPedidoQuadro>>['dados']>;
type Produto = { codigo: string; nome: string };
type Cliente = { id: number; nome: string };
const campo = 'min-h-10 w-full min-w-0 rounded-lg border border-line-strong bg-surface-soft px-3 py-2 text-sm';
const acao = 'inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm font-semibold text-info-ink hover:bg-surface-muted disabled:opacity-50';
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const centavos = (v: number) => Math.round(v * 100);
const somarItens = (itens: Dados['itens']) => itens.reduce((s, i) => s + Math.round(i.quantidade * centavos(i.valor)), 0);

function FormularioPedido({ cartao, dados, fechar }: { cartao: string; dados: Dados; fechar: () => void }) {
  const [contato, setContato] = useState(dados.contato);
  const [itens, setItens] = useState(() => dados.itens.map((i, ordem) => ({ ...i, chave: String(ordem) })));
  const [descricao, setDescricao] = useState(dados.descricao);
  const [parcelas, setParcelas] = useState(() => {
    const total = somarItens(dados.itens) + dados.ajuste;
    const plano = dados.parcelas.length ? dados.parcelas.map((p, chave) => ({ ...p, chave })) : [
      { chave: 0, forma: 0, vencimento: new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date()), valor: 0 },
    ];
    return plano.every(p => p.valor > 0) && plano.reduce((s, p) => s + centavos(p.valor), 0) === total
      ? plano : distribuirParcelas(plano, total);
  });
  const seq = useRef(dados.parcelas.length + 1);
  const [estado, salvar, pendente] = useActionState(async (_: { erro: string; salvo: boolean }, form: FormData) => {
    const resultado = await salvarEditorPedidoQuadro(cartao, form);
    return { ...resultado, salvo: !resultado.erro };
  }, { erro: '', salvo: false });
  const total = somarItens(itens) + dados.ajuste;
  const totalParcelas = parcelas.reduce((s, p) => s + centavos(p.valor), 0);
  const atualizarItens = (proximos: typeof itens) => {
    setItens(proximos);
    const novoTotal = somarItens(proximos) + dados.ajuste;
    if (novoTotal !== total) setParcelas(atuais => distribuirParcelas(atuais, novoTotal));
  };
  const alterarItem = (chave: string, dados: Partial<(typeof itens)[number]>) =>
    atualizarItens(itens.map(i => i.chave === chave ? { ...i, ...dados } : i));
  const alterarParcela = (chave: number, dados: Partial<(typeof parcelas)[number]>) =>
    setParcelas(atuais => atuais.map(p => p.chave === chave ? { ...p, ...dados } : p));

  if (estado.salvo) return <div className="space-y-4 p-5">
    <p role="status" className="flex items-start gap-2 text-success-ink"><Check size={20} aria-hidden="true" />
      Pedido salvo no Bling. Contas a receber e parcelas do cartão sincronizadas.
    </p>
    <button type="button" className={acao} autoFocus onClick={fechar}>Fechar</button>
  </div>;

  return <form className="space-y-4" aria-busy={pendente} onSubmit={e => {
    e.preventDefault();
    if (pendente || dados.bloqueio) return;
    if (dados.temRecebimentos && !window.confirm('Estornar os recebimentos deste pedido no Bling e gerar novas contas em aberto?')) return;
    const form = new FormData(e.currentTarget);
    if (dados.temRecebimentos) form.set('confirmarRecebimentos', 'sim');
    startTransition(() => salvar(form));
  }}>
    <input type="hidden" name="revisaoPedido" value={dados.revisao} />
    <input type="hidden" name="contato" value={contato.id} />
    {dados.bloqueio && <p role="status" className="rounded-lg bg-warning-soft p-3 text-sm text-warning-ink">{dados.bloqueio}</p>}
    <fieldset disabled={pendente || Boolean(dados.bloqueio)} className="space-y-5 p-4 sm:p-5">
      <section className="space-y-2">
        <h3 className="font-semibold">Comprador e cadastro no Bling</h3>
        {!dados.bloqueio && <BuscaBling<Cliente> tipo="cliente" rotulo="Buscar cliente por nome ou CPF/CNPJ" ativo={!pendente}
          escolher={setContato} chave={c => c.id} rotuloOpcao={c => c.nome} />}
        {contato.nome && <p className="text-sm text-muted">Cadastro do pedido · {contato.nome}</p>}
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">Materiais e detalhes</h3>
        {itens.map((item, i) => <div key={item.chave} className="grid grid-cols-2 gap-2 rounded-xl border border-line p-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
          <input type="hidden" name="itemId" value={item.id ?? ''} />
          {!item.id && !dados.bloqueio && <BuscaBling<Produto> tipo="material" rotulo="Buscar material pelo nome" ativo={!pendente}
            escolher={p => alterarItem(item.chave, { sku: p.codigo, descricao: p.nome })} chave={p => p.codigo} rotuloOpcao={p => `${p.nome} · ${p.codigo}`} />}
          <label className="col-span-full grid gap-1 text-sm">Descrição do item
            <input name="itemDescricao" className={campo} required maxLength={255} value={item.descricao} onChange={e => alterarItem(item.chave, { descricao: e.target.value })} />
          </label>
          <label className="grid gap-1 text-sm">SKU no Bling
            <input name="sku" className={campo} readOnly={Boolean(item.id)} required={!item.id} maxLength={60} value={item.sku} onChange={e => alterarItem(item.chave, { sku: e.target.value })} />
          </label>
          <label className="grid gap-1 text-sm">Quantidade
            <input name="quantidade" className={campo} type="number" step="any" min="0.001" max="100000" required value={item.quantidade} onChange={e => alterarItem(item.chave, { quantidade: Number(e.target.value) })} />
          </label>
          <label className="grid gap-1 text-sm">Valor unitário (R$)
            <input name="preco" className={campo} type="number" step="0.01" min="0" required value={item.valor} onChange={e => alterarItem(item.chave, { valor: Number(e.target.value) })} />
          </label>
          <button type="button" aria-label={`Remover item ${i + 1}`} title="Remover item" disabled={itens.length === 1}
            onClick={() => atualizarItens(itens.filter(l => l.chave !== item.chave))} className="self-end rounded-lg p-2.5 text-danger-ink disabled:opacity-40"><Trash2 size={17} /></button>
        </div>)}
        <button type="button" className={acao} disabled={itens.length >= 50} onClick={() => atualizarItens([...itens, {
          chave: crypto.randomUUID(), id: undefined, sku: '', descricao: '', quantidade: 1, valor: 0,
        }])}><Plus size={16} /> Adicionar material</button>
        <label className="grid gap-1 text-sm">Descrição para produção
          <textarea className={campo} name="descricao" rows={3} maxLength={4000} value={descricao} onChange={e => setDescricao(e.target.value)} />
        </label>
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">Pagamentos</h3>
        {parcelas.map((p, i) => <div key={p.chave} className="grid grid-cols-2 gap-2 rounded-xl border border-line p-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
          <label className="grid gap-1 text-sm">Forma
            <select className={campo} name="pagamentoForma" required value={p.forma || ''} onChange={e => alterarParcela(p.chave, { forma: Number(e.target.value) })}>
              <option value="">Selecione</option>
              {!!p.forma && !dados.formas.some(f => f.id === p.forma) && <option value={p.forma}>Forma #{p.forma}</option>}
              {dados.formas.map(f => <option key={f.id} value={f.id}>{f.descricao}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">Vencimento
            <input className={campo} name="pagamentoData" type="date" required value={p.vencimento} onChange={e => alterarParcela(p.chave, { vencimento: e.target.value })} />
          </label>
          <label className="grid gap-1 text-sm">Valor (R$)
            <input className={campo} name="pagamentoValor" type="number" min="0.01" step="0.01" required readOnly={parcelas.length === 1}
              value={p.valor || ''} onChange={e => alterarParcela(p.chave, { valor: Number(e.target.value) })}
              onBlur={e => {
                const valor = centavos(Number(e.target.value));
                if (valor < 1 || valor > total - parcelas.length + 1 || totalParcelas === total) return;
                setParcelas(atuais => distribuirParcelas(atuais, total, { chave: p.chave, valor }));
              }} />
          </label>
          <button type="button" aria-label={`Remover parcela ${i + 1}`} title="Remover parcela" disabled={parcelas.length === 1}
            onClick={() => setParcelas(atuais => distribuirParcelas(atuais.filter(l => l.chave !== p.chave), total))}
            className="self-end rounded-lg p-2.5 text-danger-ink disabled:opacity-40"><Trash2 size={17} /></button>
        </div>)}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={acao} disabled={parcelas.length >= 50 || total <= parcelas.length}
            onClick={() => setParcelas(distribuirParcelas([...parcelas,
              { chave: seq.current++, forma: parcelas.at(-1)?.forma ?? 0, vencimento: parcelas.at(-1)?.vencimento ?? '', valor: 0 }], total))}><Plus size={16} /> Adicionar parcela</button>
        </div>
      </section>
    </fieldset>
    {estado.erro && <p role="alert" className="px-5 text-sm text-danger-ink">{estado.erro}</p>}
    {descricao.length > 4000 && <p role="status" className="px-5 text-sm text-warning-ink">Reduza a descrição para até 4.000 caracteres.</p>}
    <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface p-4">
      {pendente && <p role="status" className="flex w-full items-center gap-2 text-sm text-info-ink">
        <LoaderCircle size={17} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Aguardando o Bling confirmar o pedido e as contas a receber…
      </p>}
      <p className="text-sm">Total <strong>{moeda.format(total / 100)}</strong> · <span className={total !== totalParcelas ? 'text-warning-ink' : 'text-muted'}>Parcelas {moeda.format(totalParcelas / 100)}</span></p>
      <div className="flex gap-2">
        <button type="button" className={acao} disabled={pendente} onClick={fechar}>Cancelar</button>
        <button type="submit" className={acao} disabled={pendente || Boolean(dados.bloqueio) || total <= 0 || total !== totalParcelas || descricao.length > 4000}>
          {pendente ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </footer>
  </form>;
}

export default function EditorPedidoQuadroModal({ cartao, fechar }: { cartao: string; fechar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [resposta, setResposta] = useState<Awaited<ReturnType<typeof carregarEditorPedidoQuadro>>>();
  useEffect(() => {
    const modal = dialogo.current;
    if (modal && !modal.open) modal.showModal();
    return () => modal?.close();
  }, []);
  useEffect(() => {
    let ativo = true;
    carregarEditorPedidoQuadro(cartao).then(r => { if (ativo) setResposta(r); },
      () => { if (ativo) setResposta({ erro: 'Não foi possível carregar o pedido.' }); });
    return () => { ativo = false; };
  }, [cartao]);
  return <dialog ref={dialogo} aria-label="Editar pedido do Bling" onCancel={e => { e.preventDefault(); fechar(); }}
    className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-3xl overflow-y-auto rounded-xl border border-line bg-surface text-foreground backdrop:bg-black/50">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-surface p-4">
      <h2 className="text-lg font-bold">Editar pedido{resposta?.dados ? ` ${resposta.dados.numero}` : ''} no Bling</h2>
      <button type="button" aria-label="Fechar" onClick={fechar} className={acao}><X size={18} aria-hidden="true" /></button>
    </header>
    {!resposta && <p role="status" className="p-4 text-sm text-muted">Carregando pedido…</p>}
    {resposta?.erro && <p role="alert" className="p-4 text-sm text-danger-ink">{resposta.erro}</p>}
    {resposta?.dados && <FormularioPedido cartao={cartao} dados={resposta.dados} fechar={fechar} />}
  </dialog>;
}
