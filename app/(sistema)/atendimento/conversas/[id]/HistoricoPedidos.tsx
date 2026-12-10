'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';

type Pedido = { cartao: string; titulo: string; resumo: string | null; criadoEm: string };
const data = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' });

export default function HistoricoPedidos({ cliente, fechar }: {
  cliente: { id: string; nome: string }; fechar: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [pagina, setPagina] = useState(0);
  const [resultado, setResultado] = useState<{ pagina: number; pedidos: Pedido[]; mais?: boolean; semTelefone?: boolean; erro?: string }>();
  const atual = resultado?.pagina === pagina ? resultado : undefined;

  useEffect(() => {
    const modal = dialogo.current;
    modal?.showModal();
    return () => { modal?.close(); };
  }, []);

  useEffect(() => {
    const controle = new AbortController();
    async function carregar() {
      try {
        const resposta = await fetch(`/api/atendimento/${encodeURIComponent(cliente.id)}/pedidos?offset=${pagina * 30}`,
          { signal: controle.signal, cache: 'no-store' });
        const dados = await resposta.json();
        if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível consultar os pedidos.');
        if (!controle.signal.aborted) setResultado({ ...dados, pagina });
      } catch (erro) {
        if (!controle.signal.aborted) setResultado({ pagina, pedidos: [], erro: erro instanceof Error ? erro.message : 'Não foi possível consultar os pedidos.' });
      }
    }
    void carregar();
    return () => controle.abort();
  }, [cliente.id, pagina]);

  return <dialog ref={dialogo} aria-labelledby="titulo-historico-pedidos"
    onCancel={event => { event.preventDefault(); fechar(); }}
    className="m-auto max-h-[88dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/60">
    <header className="sticky top-0 flex items-start justify-between gap-2 border-b border-line bg-surface px-4 py-3">
      <div className="min-w-0"><h2 id="titulo-historico-pedidos" className="font-bold">Histórico de pedidos</h2><p className="break-words text-sm text-muted">{cliente.nome}</p></div>
      <button type="button" onClick={fechar} aria-label="Fechar histórico de pedidos" className="shrink-0 rounded-lg p-2 hover:bg-surface-muted"><X size={19} /></button>
    </header>
    <div className="space-y-3 p-4">
      {!atual && <p role="status" className="text-sm text-muted">Carregando pedidos…</p>}
      {atual?.erro && <p role="alert" className="text-sm text-danger-ink">{atual.erro}</p>}
      {atual && !atual.erro && !atual.pedidos.length && <p role="status" className="text-sm text-muted">
        {atual.semTelefone ? 'Cadastre um telefone válido para consultar os pedidos deste cliente.' : 'Nenhum pedido vinculado a este telefone.'}
      </p>}
      {!!atual?.pedidos.length && <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
        {atual.pedidos.map(pedido => <li key={pedido.cartao}>
          <a href={`https://trello.com/c/${encodeURIComponent(pedido.cartao)}`} target="_blank" rel="noreferrer"
            className="flex items-start justify-between gap-3 px-3 py-2.5 hover:bg-surface-muted">
            <div className="min-w-0 space-y-1">
              <p className="break-words text-sm font-semibold">{pedido.titulo}</p>
              {pedido.resumo && <p className="break-words text-sm text-muted">{pedido.resumo}</p>}
              <time dateTime={pedido.criadoEm} className="block text-xs text-muted">{data.format(new Date(pedido.criadoEm))}</time>
            </div>
            <ExternalLink size={16} className="mt-0.5 shrink-0 text-primary-ink" aria-hidden="true" />
          </a>
        </li>)}
      </ul>}
      {(pagina > 0 || atual?.mais) && <div className="flex justify-between gap-2 text-sm">
        <button type="button" disabled={!pagina || !atual} onClick={() => setPagina(n => n - 1)} className="rounded border border-line px-3 py-2 disabled:opacity-40">Anterior</button>
        <button type="button" disabled={!atual?.mais} onClick={() => setPagina(n => n + 1)} className="rounded border border-line px-3 py-2 disabled:opacity-40">Próxima</button>
      </div>}
    </div>
  </dialog>;
}
