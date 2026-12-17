'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Columns3, ExternalLink, Plus, Tag, Trash2, X } from 'lucide-react';
import { corEtiquetaQuadro } from '@/lib/quadro';
import { excluirCartaoQuadro } from '../../../quadro/actions';
import EditorCartaoTrello from './EditorCartaoTrello';
import CartaoQuadroModal from './CartaoQuadroModal';

type Pedido = { cartao: string; titulo: string; resumo: string | null; criadoEm: string; quadroCartaoId?: string };
type Situacao = {
  colunas: { nome: string; cartao: string; arquivado: boolean }[];
  estado: 'andamento' | 'entregue' | null;
  etiquetas?: { id: string; nome: string; cor: string }[];
};
const data = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' });
const acaoPedido = 'inline-flex items-center gap-1.5 rounded border border-current/25 px-2 py-1.5 text-xs font-semibold hover:underline disabled:opacity-50';

export default function HistoricoPedidos({ cliente, administrador, fechar }: {
  cliente: { id: string; nome: string }; administrador: boolean; fechar: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [pagina, setPagina] = useState(0);
  const [resultado, setResultado] = useState<{ pagina: number; pedidos: Pedido[]; mais?: boolean; erro?: string; editorQuadro?: boolean; quadroLocal?: boolean }>();
  const [situacoes, setSituacoes] = useState<{ chave: string; itens?: Record<string, Situacao> }>();
  const [atualizacao, setAtualizacao] = useState(0);
  const [cartaoEditando, setCartaoEditando] = useState<string | null>(null);
  const [adicionandoPedido, setAdicionandoPedido] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [pedidoParaExcluir, setPedidoParaExcluir] = useState<Pedido | null>(null);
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

  function concluirExclusao(pedido: Pedido) {
    setPedidoParaExcluir(null);
    setResultado(estado => estado && { ...estado, pedidos: estado.pedidos.filter(item => item.cartao !== pedido.cartao) });
    if (atual?.pedidos.length === 1 && pagina > 0) setPagina(n => n - 1);
    setAtualizacao(n => n + 1);
    setMensagem('Cartão excluído do quadro e do histórico.');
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
      {!!atual?.pedidos.length && <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
        {atual.pedidos.map(pedido => {
          const somenteBling = pedido.cartao.startsWith('blingVenda');
          const podeAbrir = atual.quadroLocal ? Boolean(pedido.quadroCartaoId) : !somenteBling;
          const situacao = situacoesAtuais?.itens?.[pedido.cartao];
          const conteudo = <>
            <span className="block break-words text-sm font-semibold">{pedido.titulo}</span>
            {pedido.resumo && <span className="block break-words text-sm text-muted">{pedido.resumo}</span>}
            <time dateTime={pedido.criadoEm} className="block text-xs text-muted">{data.format(new Date(pedido.criadoEm))}</time>
            {somenteBling ? <span className="block text-xs text-muted">Pedido do Bling</span>
              : <ColunasPedido situacao={situacao} carregando={!situacoesAtuais} />}
          </>;
          return <li key={pedido.cartao} className={`relative ${situacao?.estado === 'andamento' ? 'bg-warning-soft' : ''}`}>
            <div className={`space-y-1.5 px-3 py-2.5 ${somenteBling ? '' : 'pr-12'}`}>{conteudo}</div>
            {podeAbrir && <>
                <button type="button" aria-label={`Abrir cartão ${pedido.titulo}`} onClick={() => setCartaoEditando(pedido.quadroCartaoId ?? pedido.cartao)}
                  className="absolute inset-0 w-full hover:bg-foreground/5 focus-visible:outline focus-visible:-outline-offset-2" />
                {!atual.quadroLocal && <a href={`https://trello.com/c/${encodeURIComponent(pedido.cartao)}`} target="_blank" rel="noreferrer"
                  aria-label={`Abrir ${pedido.titulo} no Trello`} title="Abrir no Trello"
                  className="absolute right-2 top-2 rounded-md p-2 text-secondary hover:bg-surface-muted hover:text-foreground">
                  <ExternalLink size={15} aria-hidden="true" />
                </a>}
              </>}
            {administrador && atual.quadroLocal && pedido.quadroCartaoId && <button type="button"
              aria-label={`Excluir cartão ${pedido.titulo}`} title="Excluir cartão" onClick={() => setPedidoParaExcluir(pedido)}
              className="absolute right-2 top-2 rounded-md p-2 text-danger-ink hover:bg-danger-soft disabled:opacity-50">
              <Trash2 size={16} aria-hidden="true" />
            </button>}
          </li>;
        })}
      </ul>}
      {(pagina > 0 || atual?.mais) && <div className="flex justify-between gap-2 text-sm">
        <button type="button" disabled={!pagina || !atual} onClick={() => setPagina(n => n - 1)} className="rounded border border-line px-3 py-2 disabled:opacity-40">Anterior</button>
        <button type="button" disabled={!atual?.mais} onClick={() => setPagina(n => n + 1)} className="rounded border border-line px-3 py-2 disabled:opacity-40">Próxima</button>
      </div>}
    </div>
  </dialog>
  {pedidoParaExcluir && <ConfirmarExclusao pedido={pedidoParaExcluir} fechar={() => setPedidoParaExcluir(null)}
    aoExcluir={() => concluirExclusao(pedidoParaExcluir)} />}
  {cartaoEditando && (atual?.editorQuadro
    ? <CartaoQuadroModal {...(atual.quadroLocal ? { cartao: cartaoEditando } : { codigo: cartaoEditando })}
      fechar={() => { setCartaoEditando(null); setAtualizacao(n => n + 1); }} />
    : <EditorCartaoTrello rota={`/api/atendimento/${encodeURIComponent(cliente.id)}/pedidos/${encodeURIComponent(cartaoEditando)}`}
      fechar={() => setCartaoEditando(null)} atualizar={() => setAtualizacao(n => n + 1)} />)}
  </>;
}

function ConfirmarExclusao({ pedido, fechar, aoExcluir }: { pedido: Pedido; fechar: () => void; aoExcluir: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const emCurso = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);

  async function confirmar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (emCurso.current || !pedido.quadroCartaoId) return;
    const formulario = evento.currentTarget;
    const senha = new FormData(formulario).get('senha');
    formulario.reset();
    if (typeof senha !== 'string' || !senha) return;
    emCurso.current = true;
    setOcupado(true);
    setErro('');
    try {
      const resposta = await excluirCartaoQuadro(pedido.quadroCartaoId, senha);
      if (resposta.erro) { setErro(resposta.erro); return; }
      aoExcluir();
    } catch {
      setErro('Não foi possível confirmar a exclusão.');
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  }

  return <dialog ref={modal} aria-labelledby="titulo-excluir-cartao"
    onCancel={evento => { evento.preventDefault(); if (!emCurso.current) fechar(); }}
    className="m-auto w-[calc(100%-1.5rem)] max-w-sm rounded-xl border border-line bg-surface p-5 text-foreground shadow-xl backdrop:bg-black/60">
    <form onSubmit={confirmar} className="space-y-3">
      <h2 id="titulo-excluir-cartao" className="font-bold">Confirmar exclusão</h2>
      <p className="wrap-anywhere text-sm text-muted">O cartão <strong>{pedido.titulo}</strong> será removido do quadro e do histórico dos contatos vinculados.</p>
      <label className="grid gap-1 text-sm">
        Sua senha
        <input autoFocus name="senha" type="password" autoComplete="current-password" required maxLength={256} disabled={ocupado}
          className="rounded-lg border border-line bg-surface-soft px-3 py-2" />
      </label>
      {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={fechar} disabled={ocupado} className={acaoPedido}>Cancelar</button>
        <button type="submit" disabled={ocupado} className={`${acaoPedido} bg-danger-soft text-danger-ink`}>
          {ocupado ? 'Confirmando…' : 'Excluir cartão'}
        </button>
      </div>
    </form>
  </dialog>;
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
    {carregando ? 'Consultando colunas…' : 'Coluna indisponível.'}
  </p>;
  return <div className="space-y-2">
    {situacao.estado === 'andamento' && <p className="text-xs font-semibold text-warning-ink">Em andamento</p>}
    <div className="space-y-1">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-violet-ink">
        <Columns3 size={13} aria-hidden="true" />Colunas do quadro
      </p>
      <ul aria-label="Colunas do quadro" className="flex flex-wrap gap-1.5">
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
      {situacao.etiquetas.length > 0 ? <ul aria-label="Etiquetas" className="flex flex-wrap gap-1.5">
        {situacao.etiquetas.map(etiqueta => {
          const cor = corEtiquetaQuadro(etiqueta.cor);
          return <li key={etiqueta.id} style={cor.estilo}
            className={`rounded-full border border-current/25 px-2 py-1 text-xs font-semibold ${cor.classe}`}>{etiqueta.nome}</li>;
        })}
      </ul> : <p className="text-xs text-muted">Sem etiquetas</p>}
    </div>}
  </div>;
}
