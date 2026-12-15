'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, Columns3, ExternalLink, Pencil, Plus, Tag, UserPlus, X } from 'lucide-react';
import { exibirTelefone } from '@/lib/atendimento/regras';
import EditorCartaoTrello from './EditorCartaoTrello';
import CartaoQuadroModal from './CartaoQuadroModal';

type Contato = { id: string; nome: string; telefone?: string | null };
type Pedido = { cartao: string; titulo: string; resumo: string | null; criadoEm: string; vinculos: { cliente: Contato }[] };
type Situacao = {
  colunas: { nome: string; cartao: string; arquivado: boolean }[];
  estado: 'andamento' | 'entregue' | null;
  etiquetas?: { id: string; nome: string; financeiro: 'total' | 'entrada' | null }[];
};
const data = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' });
const acaoPedido = 'inline-flex items-center gap-1.5 rounded border border-current/25 px-2 py-1.5 text-xs font-semibold hover:underline disabled:opacity-50';

export default function HistoricoPedidos({ cliente, fechar }: {
  cliente: { id: string; nome: string }; fechar: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [pagina, setPagina] = useState(0);
  const [resultado, setResultado] = useState<{ pagina: number; pedidos: Pedido[]; mais?: boolean; erro?: string; editorQuadro?: boolean }>();
  const [situacoes, setSituacoes] = useState<{ chave: string; itens?: Record<string, Situacao> }>();
  const [atualizacao, setAtualizacao] = useState(0);
  const [editando, setEditando] = useState<string | null>(null);
  const [cartaoEditando, setCartaoEditando] = useState<string | null>(null);
  const [adicionandoPedido, setAdicionandoPedido] = useState(false);
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState<{ termo: string; contatos: Contato[]; erro?: boolean }>();
  const [mensagem, setMensagem] = useState('');
  const [erroVinculo, setErroVinculo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const envio = useRef(false);
  const termo = busca.trim();
  const atual = resultado?.pagina === pagina ? resultado : undefined;
  const chaveSituacoes = `${pagina}:${atualizacao}`;
  const situacoesAtuais = situacoes?.chave === chaveSituacoes ? situacoes : undefined;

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
  }, [cliente.id, pagina, atualizacao]);

  useEffect(() => {
    const controle = new AbortController();
    const url = `/api/atendimento/${encodeURIComponent(cliente.id)}/pedidos?offset=${pagina * 30}&situacao=1`;
    fetch(url, { signal: controle.signal, cache: 'no-store' })
      .then(async resposta => {
        const dados = resposta.ok ? await resposta.json() : null;
        if (!controle.signal.aborted) setSituacoes({ chave: chaveSituacoes, itens: dados?.situacoes });
      })
      .catch(() => { if (!controle.signal.aborted) setSituacoes({ chave: chaveSituacoes }); });
    return () => controle.abort();
  }, [cliente.id, pagina, chaveSituacoes]);

  useEffect(() => {
    if (!editando || termo.length < 2) return;
    const controle = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ fila: 'todos', busca: termo });
        const resposta = await fetch('/api/atendimento/clientes?' + params, { signal: controle.signal });
        if (!resposta.ok) throw new Error();
        const dados = await resposta.json();
        if (!controle.signal.aborted) setAchados({ termo, contatos: dados.clientes });
      } catch {
        if (!controle.signal.aborted) setAchados({ termo, contatos: [], erro: true });
      }
    }, 250);
    return () => { clearTimeout(timer); controle.abort(); };
  }, [editando, termo]);

  async function alterarVinculo(cartao: string, contato: Contato, remover = false) {
    if (envio.current) return;
    envio.current = true;
    setSalvando(true);
    setErroVinculo('');
    setMensagem('');
    try {
      const resposta = await fetch(`/api/atendimento/${encodeURIComponent(cliente.id)}/pedidos`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cartao, clienteId: contato.id, remover }),
      });
      const dados = await resposta.json();
      if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível atualizar o vínculo.');
      setMensagem(remover ? `Vínculo de ${contato.nome} removido.` : `Pedido vinculado a ${contato.nome}.`);
      setEditando(null);
      setAtualizacao(n => n + 1);
      window.dispatchEvent(new Event('atendimento:atualizar'));
    } catch (erro) {
      setErroVinculo(erro instanceof Error ? erro.message : 'Não foi possível atualizar o vínculo.');
    } finally {
      envio.current = false;
      setSalvando(false);
    }
  }

  return <><dialog ref={dialogo} aria-labelledby="titulo-historico-pedidos"
    onCancel={event => { event.preventDefault(); fechar(); }}
    className="m-auto max-h-[88dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/60">
    <header className="sticky top-0 flex items-start justify-between gap-2 border-b border-line bg-surface px-4 py-3">
      <div className="min-w-0"><h2 id="titulo-historico-pedidos" className="font-bold">Histórico de pedidos</h2><p className="break-words text-sm text-muted">{cliente.nome}</p></div>
      <button type="button" onClick={fechar} aria-label="Fechar histórico de pedidos" className="shrink-0 rounded-lg p-2 hover:bg-surface-muted"><X size={19} /></button>
    </header>
    <div className="space-y-3 p-4">
      <button type="button" aria-expanded={adicionandoPedido} className={`${acaoPedido} bg-info-soft text-info-ink`}
        onClick={() => setAdicionandoPedido(aberto => !aberto)}>
        <Plus size={15} aria-hidden="true" />{adicionandoPedido ? 'Fechar busca de pedidos' : 'Adicionar pedido'}
      </button>
      {adicionandoPedido && <AdicionarPedido clienteId={cliente.id} aoVincular={() => {
        setPagina(0);
        setAtualizacao(n => n + 1);
        setMensagem('Pedido adicionado ao histórico deste contato.');
        window.dispatchEvent(new Event('atendimento:atualizar'));
      }} />}
      {!atual && <p role="status" className="text-sm text-muted">Carregando pedidos…</p>}
      {atual?.erro && <p role="alert" className="text-sm text-danger-ink">{atual.erro}</p>}
      {atual && !atual.erro && !atual.pedidos.length && <p role="status" className="text-sm text-muted">
        Nenhum pedido vinculado a este contato.
      </p>}
      {mensagem && <p role="status" className="text-sm text-success-ink">{mensagem}</p>}
      {erroVinculo && <p role="alert" className="text-sm text-danger-ink">{erroVinculo}</p>}
      {!!atual?.pedidos.length && <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
        {atual.pedidos.map(pedido => {
          const somenteBling = pedido.cartao.startsWith('blingVenda');
          const situacao = situacoesAtuais?.itens?.[pedido.cartao];
          return <li key={pedido.cartao}>
          <details className="group">
            <summary className={`flex cursor-pointer list-none items-start justify-between gap-3 px-3 py-2.5 hover:bg-surface-muted [&::-webkit-details-marker]:hidden ${situacao?.estado === 'andamento' ? 'bg-warning-soft' : ''}`}>
            <div className="min-w-0 space-y-1.5">
              <p className="break-words text-sm font-semibold">{pedido.titulo}</p>
              {pedido.resumo && <p className="break-words text-sm text-muted">{pedido.resumo}</p>}
              <time dateTime={pedido.criadoEm} className="block text-xs text-muted">{data.format(new Date(pedido.criadoEm))}</time>
              {somenteBling ? <p className="text-xs text-muted">Pedido do Bling</p>
                : <ColunasPedido situacao={situacao} carregando={!situacoesAtuais} />}
            </div>
            <ChevronDown size={16} className="mt-0.5 shrink-0 text-secondary group-open:rotate-180" aria-hidden="true" />
            </summary>
          <div className="space-y-2 border-t border-line px-3 py-2.5">
            <div className="flex flex-wrap gap-2">
              {!somenteBling && <button type="button" onClick={() => setCartaoEditando(pedido.cartao)}
                className={`${acaoPedido} bg-info-soft text-info-ink`}><Pencil size={14} aria-hidden="true" />Editar cartão</button>}
              <button type="button" disabled={salvando} aria-expanded={editando === pedido.cartao}
                onClick={() => { setEditando(editando === pedido.cartao ? null : pedido.cartao); setBusca(''); setAchados(undefined); setErroVinculo(''); }}
                className={`${acaoPedido} bg-success-soft text-success-ink`}>
                <UserPlus size={14} aria-hidden="true" />{editando === pedido.cartao ? 'Cancelar vínculo' : 'Vincular outro contato'}
              </button>
              {!somenteBling && <a href={`https://trello.com/c/${encodeURIComponent(pedido.cartao)}`} target="_blank" rel="noreferrer"
                className={`${acaoPedido} bg-surface-muted text-secondary`}><ExternalLink size={14} aria-hidden="true" />Ver pedido no Trello</a>}
            </div>
            {!!pedido.vinculos.length && <ul aria-label="Contatos vinculados manualmente" className="space-y-1">
              {pedido.vinculos.map(({ cliente: contato }) => <li key={contato.id} className="flex items-center justify-between gap-2 text-xs">
                <span>{contato.nome}</span>
                <button type="button" disabled={salvando} onClick={() => void alterarVinculo(pedido.cartao, contato, true)}
                  aria-label={`Desvincular ${contato.nome}`} className="rounded p-1 text-danger-ink hover:bg-surface-muted"><X size={15} /></button>
              </li>)}
            </ul>}
            {editando === pedido.cartao && <div className="space-y-2">
              <input type="search" aria-label="Buscar contato para vincular" placeholder="Buscar nome ou telefone" value={busca} maxLength={120}
                onChange={event => setBusca(event.target.value)} disabled={salvando}
                className="w-full rounded-lg border border-line bg-surface-muted p-2 text-sm" />
              {termo.length >= 2 && (achados?.termo !== termo
                ? <p role="status" className="text-xs text-muted">Buscando contatos…</p>
                : achados.erro ? <p role="alert" className="text-xs text-danger-ink">Não foi possível buscar contatos.</p>
                  : <ul className="max-h-40 divide-y divide-line overflow-y-auto">
                    {achados.contatos.filter(contato => contato.id !== cliente.id && !pedido.vinculos.some(vinculo => vinculo.cliente.id === contato.id)).map(contato => <li key={contato.id}>
                      <button type="button" disabled={salvando} onClick={() => void alterarVinculo(pedido.cartao, contato)}
                        className="w-full rounded p-2 text-left text-sm hover:bg-surface-muted">
                        {contato.nome}{contato.telefone && <span className="block text-xs text-muted">{exibirTelefone(contato.telefone)}</span>}
                      </button>
                    </li>)}
                    {!achados.contatos.some(contato => contato.id !== cliente.id && !pedido.vinculos.some(vinculo => vinculo.cliente.id === contato.id))
                      && <li className="text-xs text-muted">Nenhum outro contato disponível.</li>}
                  </ul>)}
            </div>}
          </div>
          </details>
        </li>;
        })}
      </ul>}
      {(pagina > 0 || atual?.mais) && <div className="flex justify-between gap-2 text-sm">
        <button type="button" disabled={!pagina || !atual} onClick={() => setPagina(n => n - 1)} className="rounded border border-line px-3 py-2 disabled:opacity-40">Anterior</button>
        <button type="button" disabled={!atual?.mais} onClick={() => setPagina(n => n + 1)} className="rounded border border-line px-3 py-2 disabled:opacity-40">Próxima</button>
      </div>}
    </div>
  </dialog>
  {cartaoEditando && (atual?.editorQuadro
    ? <CartaoQuadroModal codigo={cartaoEditando} fechar={() => { setCartaoEditando(null); setAtualizacao(n => n + 1); }} />
    : <EditorCartaoTrello rota={`/api/atendimento/${encodeURIComponent(cliente.id)}/pedidos/${encodeURIComponent(cartaoEditando)}`}
      fechar={() => setCartaoEditando(null)} atualizar={() => setAtualizacao(n => n + 1)} />)}
  </>;
}

function AdicionarPedido({ clienteId, aoVincular }: { clienteId: string; aoVincular: () => void }) {
  const [busca, setBusca] = useState('');
  const [resultado, setResultado] = useState<{ pedidos: Pick<Pedido, 'cartao' | 'titulo' | 'criadoEm'>[]; mais: boolean }>();
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const rota = `/api/atendimento/${encodeURIComponent(clienteId)}/pedidos`;

  async function executar(cartao?: string) {
    if (ocupado) return;
    setOcupado(true);
    setErro('');
    if (!cartao) setResultado(undefined);
    try {
      const resposta = cartao ? await fetch(rota, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cartao }),
      }) : await fetch(`${rota}?${new URLSearchParams({ buscar: busca.trim() })}`, { cache: 'no-store' });
      const dados = await resposta.json();
      if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível consultar ou vincular o pedido.');
      if (cartao) {
        setResultado(atual => atual && { ...atual, pedidos: atual.pedidos.filter(pedido => pedido.cartao !== cartao) });
        aoVincular();
      } else {
        setResultado(dados);
      }
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível concluir a operação.');
    } finally {
      setOcupado(false);
    }
  }

  return <section aria-label="Adicionar pedido ao contato" className="space-y-2 rounded-lg border border-line p-3">
    <form className="flex flex-wrap items-end gap-2" onSubmit={(evento: FormEvent) => { evento.preventDefault(); void executar(); }}>
      <label className="grid min-w-0 flex-1 gap-1 text-xs">Título do cartão, número do pedido ou telefone antigo com DDD
        <input type="search" required maxLength={160} disabled={ocupado} value={busca}
          onChange={evento => { setBusca(evento.target.value); setResultado(undefined); setErro(''); }}
          className="w-full rounded border border-line bg-surface-muted p-2 text-sm" />
      </label>
      <button type="submit" disabled={ocupado || !busca.trim()} className={`${acaoPedido} bg-surface-muted text-secondary`}>Buscar</button>
    </form>
    {ocupado && <p role="status" className="text-xs text-muted">Aguarde…</p>}
    {erro && <p role="alert" className="text-xs text-danger-ink">{erro}</p>}
    {resultado && !resultado.pedidos.length && <p className="text-xs text-muted">Nenhum pedido disponível para vincular.</p>}
    {!!resultado?.pedidos.length && <ul className="max-h-48 divide-y divide-line overflow-y-auto">
      {resultado.pedidos.map(pedido => <li key={pedido.cartao} className="flex items-center justify-between gap-2 py-2 text-xs">
        <div className="min-w-0 break-words">{pedido.titulo}
          <time dateTime={pedido.criadoEm} className="block text-muted">{data.format(new Date(pedido.criadoEm))}</time>
        </div>
        <button type="button" disabled={ocupado} onClick={() => void executar(pedido.cartao)}
          aria-label={`Vincular ${pedido.titulo}`} className={`${acaoPedido} bg-success-soft text-success-ink`}>Vincular</button>
      </li>)}
    </ul>}
    {resultado?.mais && <p className="text-xs text-muted">Há mais resultados. Digite um título mais específico ou informe o número do pedido.</p>}
  </section>;
}

function ColunasPedido({ situacao, carregando }: { situacao?: Situacao; carregando: boolean }) {
  if (!situacao?.colunas.length) return <p className="text-xs text-muted">
    {carregando ? 'Consultando colunas do Trello…' : 'Coluna do Trello indisponível.'}
  </p>;
  return <div className="space-y-2">
    {situacao.estado === 'andamento' && <p className="text-xs font-semibold text-warning-ink">Em andamento</p>}
    <div className="space-y-1">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-violet-ink">
        <Columns3 size={13} aria-hidden="true" />Colunas do Trello
      </p>
      <ul aria-label="Colunas do Trello" className="flex flex-wrap gap-1.5">
        {situacao.colunas.map(coluna => <li key={`${coluna.nome}:${coluna.cartao}`}
          className="rounded border border-violet-line bg-violet-soft px-2 py-1 text-xs text-violet-ink">
          {coluna.nome}{coluna.arquivado ? ' · arquivado' : ''}
        </li>)}
      </ul>
    </div>
    {situacao.etiquetas && <div className="space-y-1 border-t border-line pt-2">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-secondary">
        <Tag size={13} aria-hidden="true" />Etiquetas
      </p>
      {situacao.etiquetas.length > 0 ? <ul aria-label="Etiquetas do Trello" className="flex flex-wrap gap-1.5">
        {situacao.etiquetas.map(etiqueta => <li key={etiqueta.id} className={`rounded-full border border-current/25 px-2 py-1 text-xs font-semibold ${
          etiqueta.financeiro === 'total' ? 'bg-success-soft text-success-ink'
            : etiqueta.financeiro === 'entrada' ? 'bg-warning-soft text-warning-ink' : 'bg-surface-muted text-secondary'
        }`}>{etiqueta.nome}</li>)}
      </ul> : <p className="text-xs text-muted">Sem etiquetas</p>}
    </div>}
  </div>;
}
