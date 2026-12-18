'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Plus, UserRound, MessageCircle, Tags, Settings2, X, ChevronDown, MoreVertical, GripVertical, Pin, PinOff, Bot } from 'lucide-react';
import Formulario from './Formulario';
import GerenciarEtiquetas from './GerenciarEtiquetas';
import EtiquetasCliente from './EtiquetasCliente';
import { alterarAtendimento } from './actions';
import AvatarContato from './AvatarContato';
import { useFotosContatos } from './useFotosContatos';
import { exibirTelefone, mascararTelefone } from '@/lib/atendimento/regras';
import type { ItemOrcamento } from '../orcamentos/utils/constants';

const Conversa = dynamic(() => import('./conversas/[id]/Conversa'), { loading: () => <div className="flex h-full items-center justify-center text-sm text-subtle">Abrindo conversa…</div> });
const CalculadorChapa = dynamic(() => import('../orcamentos/CalculadorChapa'));
const ModalGerarVenda = dynamic(() => import('../orcamentos/ModalGerarVenda'));
type Comprador = { clienteNome: string; clienteContato: string; clienteDocumento: string };
type Cliente = { id: string; nome: string; telefone: string | null; responsavelId: string | null; naoLida: boolean; responsavelNome?: string | null; fixado?: boolean; pedidoEncontrado?: boolean };
type Etiqueta = { id: string; nome: string };
type Detalhes = { cliente: Omit<Cliente, 'naoLida'>; etiquetas: Etiqueta[]; selecionadas: string[]; operadores: { id: string; nome: string }[] };
const campo = 'mt-1 block w-full rounded-lg border border-line-strong bg-surface p-2.5 text-sm text-foreground';
const opcaoFiltro = 'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface-muted';

function alternarSelecao(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter(atual => atual !== id) : [...ids, id];
}

function Dialogo({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onClose={fechar} className="m-auto max-h-[85dvh] w-[min(92vw,440px)] overflow-y-auto rounded-2xl border-0 bg-surface p-6 text-foreground shadow-2xl backdrop:bg-black/60">
    <div className="mb-6 flex items-center justify-between gap-4"><h2 className="text-lg font-semibold">{titulo}</h2><button onClick={() => ref.current?.close()} aria-label="Fechar" className="rounded-lg p-2 hover:bg-surface-muted"><X size={20} /></button></div>
    {children}
  </dialog>;
}

type ModoFiltro = 'somar' | 'cruzar';

export default function PainelAtendimento({ usuario, etiquetas: etiquetasIniciais, responsaveis, carteirasIniciais, clienteInicial, etiquetasSelecionadas, modoInicial }: {
  usuario: { id: string; role: string; apelido?: string }; etiquetas: Etiqueta[]; responsaveis: { id: string; nome: string }[];
  carteirasIniciais: string[]; clienteInicial?: string; etiquetasSelecionadas: string[]; modoInicial: ModoFiltro;
}) {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [etiquetas, setEtiquetas] = useState(etiquetasIniciais);
  const [selecionado, setSelecionado] = useState<Cliente | null>(null);
  const [painelComercial, setPainelComercial] = useState<'orcamento' | 'venda' | null>(null);
  const [menuSistema, setMenuSistema] = useState(false);
  const [listaExpandida, setListaExpandida] = useState(false);
  const [orcamentoIniciado, setOrcamentoIniciado] = useState(false);
  const [venda, setVenda] = useState<{ itens: ItemOrcamento[]; comprador: Comprador; versao: number } | null>(null);
  const { urls: fotos, informarFalha } = useFotosContatos(clientes.map(c => c.id), selecionado?.id);
  const [busca, setBusca] = useState('');
  const [carteirasAtivas, setCarteirasAtivas] = useState(carteirasIniciais);
  const [etiquetasAtivas, setEtiquetasAtivas] = useState(etiquetasSelecionadas);
  const [modo, setModo] = useState(modoInicial);
  const [filtrosProntos, setFiltrosProntos] = useState(false);
  const menuFiltros = useRef<HTMLDetailsElement>(null);
  const listaConversas = useRef<HTMLDivElement>(null);
  const fimDaLista = useRef<HTMLDivElement>(null);
  const paginasCarregadas = useRef(1);
  const [mais, setMais] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erroMais, setErroMais] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [online, setOnline] = useState(false);
  const [modal, setModal] = useState<'cliente' | 'etiqueta' | 'detalhes' | 'apelido' | 'excluir' | null>(null);
  const [menuConversa, setMenuConversa] = useState<string | null>(null);
  const [arrastado, setArrastado] = useState<string | null>(null);
  const [destinoArrasto, setDestinoArrasto] = useState<{ id: string; lado: 'antes' | 'depois' } | null>(null);
  const [salvandoFixacao, setSalvandoFixacao] = useState(false);
  const fixacaoEmCurso = useRef(false);
  const [clienteParaExcluir, setClienteParaExcluir] = useState<Cliente | null>(null);
  const [detalhes, setDetalhes] = useState<Detalhes | null>(null);
  const [clienteDetalhesId, setClienteDetalhesId] = useState<string | null>(null);
  const [erroDetalhes, setErroDetalhes] = useState('');
  const entrada = useRef(clienteInicial);
  const requestId = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const busy = useRef<string | null>(null);
  const pending = useRef(false);
  const selectedId = selecionado?.id;
  const comprador = selecionado ? {
    clienteNome: selecionado.nome, clienteContato: selecionado.telefone ?? '', clienteDocumento: '',
  } : null;
  const chaveFiltros = `atendimento:filtros:${usuario.id}`;
  const carteiras = [
    { id: 'meus', nome: 'Meus clientes' },
    { id: 'todos', nome: 'Todos os clientes' },
  ];
  const resumoCarteiras = [
    ...carteiras.filter(item => carteirasAtivas.includes(item.id)),
    ...responsaveis.filter(item => carteirasAtivas.includes(item.id)),
  ].map(item => item.nome).join(' + ');
  const resumoEtiquetas = etiquetas.filter(item => etiquetasAtivas.includes(item.id)).map(item => item.nome).join(' + ');
  const resumoFiltros = [resumoCarteiras, resumoEtiquetas].filter(Boolean).join(modo === 'cruzar' ? ' com ' : ' + ');

  useEffect(() => {
    function fecharAoClicarFora(event: PointerEvent) {
      const menu = menuFiltros.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }
    document.addEventListener('pointerdown', fecharAoClicarFora);
    return () => document.removeEventListener('pointerdown', fecharAoClicarFora);
  }, []);

  useEffect(() => {
    const drag = (event: DragEvent) => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); };
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault(); setErro('Abra uma conversa e solte o arquivo sobre ela para anexar.');
    };
    window.addEventListener('dragover', drag); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', drag); window.removeEventListener('drop', drop); };
  }, []);

  const escolher = useCallback((cliente: Cliente | null) => {
    entrada.current = undefined;
    setSelecionado(cliente);
    if (cliente?.id !== selectedId) {
      setPainelComercial(null);
      setListaExpandida(false);
      setOrcamentoIniciado(false);
      setVenda(null);
    }
    const url = new URL(window.location.href);
    if (cliente) url.searchParams.set('cliente', cliente.id); else url.searchParams.delete('cliente');
    window.history.replaceState(null, '', url);
  }, [selectedId]);

  function abrirOrcamento() {
    setOrcamentoIniciado(true);
    setPainelComercial('orcamento');
    setListaExpandida(false);
  }

  function abrirVenda(itens?: ItemOrcamento[], cliente = comprador) {
    if (!cliente) return;
    if (itens && venda && !window.confirm('Substituir o rascunho de venda pelos itens deste orçamento?')) return;
    if (itens || !venda) {
      setVenda({ itens: itens ?? [], comprador: cliente, versao: (venda?.versao ?? 0) + 1 });
    }
    setPainelComercial('venda');
    setListaExpandida(false);
  }
  const abrirClienteCriado = useCallback(({ clienteCriadoId }: Awaited<ReturnType<typeof alterarAtendimento>>) => {
    if (!clienteCriadoId) return;
    const url = new URL(window.location.href);
    url.searchParams.set('cliente', clienteCriadoId);
    window.location.replace(url);
  }, []);
  const concluirExclusao = useCallback(() => {
    if (!clienteParaExcluir) return;
    setClientes(atuais => atuais.filter(c => c.id !== clienteParaExcluir.id));
    if (selectedId === clienteParaExcluir.id) escolher(null);
    setModal(null);
    setClienteParaExcluir(null);
    window.dispatchEvent(new Event('atendimento:atualizar'));
  }, [clienteParaExcluir, selectedId, escolher]);
  async function alterarResponsabilidade(acao: 'assumir' | 'desatribuir' | 'transferir', destino?: { id: string; nome: string }) {
    const cliente = selecionado;
    if (!cliente) return;
    const form = new FormData(); form.set('acao', acao); form.set('clienteId', cliente.id);
    form.set('responsavelAtualId', cliente.responsavelId ?? '');
    if (destino) form.set('responsavelId', destino.id);
    const resultado = await alterarAtendimento({ sucesso: false, mensagem: '' }, form);
    if (!resultado.sucesso) {
      window.dispatchEvent(new Event('atendimento:atualizar'));
      throw new Error(resultado.mensagem);
    }
    const atribuido = { ...cliente, responsavelId: destino?.id ?? (acao === 'assumir' ? usuario.id : null), responsavelNome: destino?.nome ?? (acao === 'assumir' ? usuario.apelido || 'Você' : null) };
    setClientes(atuais => atuais.map(c => c.id === cliente.id ? { ...c, responsavelId: atribuido.responsavelId, responsavelNome: atribuido.responsavelNome } : c));
    setSelecionado(atual => atual?.id === cliente.id ? { ...atual, responsavelId: atribuido.responsavelId, responsavelNome: atribuido.responsavelNome } : atual);
    window.dispatchEvent(new Event('atendimento:atualizar'));
  }
  function atualizarNome(id: string, nome: string) {
    setClientes(atuais => atuais.map(cliente => cliente.id === id ? { ...cliente, nome } : cliente));
    setSelecionado(atual => atual?.id === id ? { ...atual, nome } : atual);
    window.dispatchEvent(new Event('atendimento:atualizar'));
  }
  const reiniciarLista = useCallback(() => {
    requestId.current++;
    abort.current?.abort();
    busy.current = null;
    pending.current = false;
    paginasCarregadas.current = 1;
    setMais(false);
    setErroMais(false);
    setCarregandoMais(false);
    if (listaConversas.current) listaConversas.current.scrollTop = 0;
  }, []);
  const marcarLida = useCallback((id: string) => setClientes(atuais => atuais.map(c => c.id === id ? { ...c, naoLida: false } : c)), []);
  const mudarFiltros = useCallback((carteiras: string[], etiquetas: string[], modo: ModoFiltro) => {
    setCarteirasAtivas(carteiras);
    setEtiquetasAtivas(etiquetas);
    setModo(modo);
    reiniciarLista();
    const url = new URL(window.location.href);
    url.searchParams.delete('fila');
    url.searchParams.delete('responsavel');
    url.searchParams.delete('carteira');
    url.searchParams.delete('etiqueta');
    url.searchParams.set('modo', modo);
    for (const id of carteiras.length ? carteiras : ['']) url.searchParams.append('carteira', id);
    for (const id of etiquetas) url.searchParams.append('etiqueta', id);
    window.history.replaceState(null, '', url);
    try {
      localStorage.setItem(chaveFiltros, JSON.stringify({ carteiras, etiquetas, modo }));
    } catch {
      // A seleção continua disponível na URL quando o navegador bloqueia o armazenamento.
    }
  }, [chaveFiltros, reiniciarLista]);

  useEffect(() => {
    if (filtrosProntos) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const temFiltrosNaUrl = ['fila', 'carteira', 'responsavel', 'etiqueta', 'modo'].some(chave => params.has(chave));
      if (!temFiltrosNaUrl) {
        try {
          const salvos = JSON.parse(localStorage.getItem(chaveFiltros) ?? 'null');
          if (Array.isArray(salvos?.carteiras) && Array.isArray(salvos?.etiquetas)) {
            const carteirasValidas = salvos.carteiras.filter((id: unknown) => id === 'meus' || id === 'todos' || responsaveis.some(pessoa => pessoa.id === id));
            const etiquetasValidas = salvos.etiquetas.filter((id: unknown) => etiquetasIniciais.some(etiqueta => etiqueta.id === id));
            mudarFiltros(carteirasValidas, etiquetasValidas, salvos.modo === 'cruzar' ? 'cruzar' : 'somar');
          }
        } catch {
          // O filtro inicial segue disponível se a preferência não puder ser lida.
        }
      }
      setFiltrosProntos(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [chaveFiltros, etiquetasIniciais, filtrosProntos, mudarFiltros, responsaveis]);

  const carregar = useCallback(async (ampliar = false) => {
    const key = JSON.stringify([carteirasAtivas, busca, etiquetasAtivas, modo]);
    if (busy.current === key && !ampliar) { pending.current = true; return; }
    const atePagina = Math.min(10000, paginasCarregadas.current + Number(ampliar));
    if (ampliar && atePagina === paginasCarregadas.current) { setMais(false); return; }
    busy.current = key;
    const version = ++requestId.current;
    abort.current?.abort();
    const controller = new AbortController(); abort.current = controller;
    if (ampliar) { setCarregandoMais(true); setErroMais(false); }
    try {
      const params = new URLSearchParams({ busca, atePagina: String(atePagina), fixados: '1', buscarPedido: '1', modo });
      for (const id of carteirasAtivas.length ? carteirasAtivas : ['']) params.append('carteira', id);
      for (const id of etiquetasAtivas) params.append('etiqueta', id);
      const response = await fetch('/api/atendimento/clientes?' + params, { cache: 'no-store', signal: controller.signal });
      const data = await response.json();
      if (!response.ok) { if (response.status === 401) { setClientes([]); setSelecionado(null); } throw new Error(data.erro || 'Não foi possível carregar os clientes.'); }
      if (version !== requestId.current) return;
      const catalogo: Etiqueta[] = data.etiquetas;
      setEtiquetas(catalogo);
      const etiquetasValidas = etiquetasAtivas.filter(id => catalogo.some(item => item.id === id));
      if (etiquetasValidas.length !== etiquetasAtivas.length) {
        mudarFiltros(carteirasAtivas, etiquetasValidas, modo);
        return;
      }
      paginasCarregadas.current = atePagina;
      setClientes(data.clientes); setMais(data.temMais); setErro('');
      const id = entrada.current ?? selectedId;
      if (!id) return;
      const local = data.clientes.find((c: Cliente) => c.id === id);
      if (local) {
        if (entrada.current === id) escolher(local);
        else setSelecionado(atual => atual?.id === id ? local : atual);
        return;
      }
      const resposta = await fetch(`/api/atendimento/${encodeURIComponent(id)}/detalhes?resumo=1`, { signal: controller.signal });
      const resumo = resposta.ok ? await resposta.json() : null;
      if (version !== requestId.current) return;
      if (entrada.current === id) {
        entrada.current = undefined;
        if (resumo) escolher({ ...resumo.cliente, naoLida: false });
      } else if (resumo) {
        setSelecionado(atual => atual?.id === id ? { ...atual, ...resumo.cliente } : atual);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (ampliar) setErroMais(true);
        else setErro(error instanceof Error ? error.message : 'Falha na atualização.');
      }
    } finally {
      if (version === requestId.current) {
        busy.current = null;
        setCarregando(false);
        setCarregandoMais(false);
        if (pending.current) { pending.current = false; void carregar(); }
      }
    }
  }, [carteirasAtivas, busca, etiquetasAtivas, modo, escolher, selectedId, mudarFiltros]);

  async function organizarFixados(id: string, acao: 'fixar' | 'desafixar' | 'antes' | 'depois', alvo?: string) {
    if (fixacaoEmCurso.current) return;
    fixacaoEmCurso.current = true;
    setSalvandoFixacao(true);
    setMenuConversa(null);
    try {
      const resposta = await fetch('/api/atendimento/clientes', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, acao, alvo }),
      });
      if (!resposta.ok) throw new Error((await resposta.json()).erro || 'Não foi possível salvar a posição.');
      window.dispatchEvent(new Event('atendimento:atualizar'));
    } catch (falha) { setErro(falha instanceof Error ? falha.message : 'Não foi possível salvar a posição.'); }
    finally { fixacaoEmCurso.current = false; setSalvandoFixacao(false); }
  }

  useEffect(() => {
    if (!filtrosProntos) return;
    const requests = requestId;
    const timer = setTimeout(() => void carregar(), busca ? 250 : 0);
    let refresh: ReturnType<typeof setTimeout>;
    const invalidate = () => { clearTimeout(refresh); refresh = setTimeout(() => void carregar(), 100); };
    window.addEventListener('atendimento:atualizar', invalidate);
    return () => { clearTimeout(timer); clearTimeout(refresh); requests.current++; busy.current = null; pending.current = false; abort.current?.abort(); window.removeEventListener('atendimento:atualizar', invalidate); };
  }, [carregar, busca, filtrosProntos]);

  useEffect(() => {
    const root = listaConversas.current;
    const fim = fimDaLista.current;
    if (!root || !fim || !mais || carregandoMais || erroMais) return;
    const observer = new IntersectionObserver(([entrada]) => {
      if (!entrada.isIntersecting) return;
      observer.disconnect();
      void carregar(true);
    }, { root, rootMargin: '0px 0px 240px' });
    observer.observe(fim);
    return () => observer.disconnect();
  }, [mais, carregandoMais, erroMais, carregar]);

  useEffect(() => {
    let source: EventSource | null = null;
    let connected = false;
    const invalidate = () => window.dispatchEvent(new Event('atendimento:atualizar'));
    function connect() {
      source?.close();
      if (document.visibilityState === 'hidden') { connected = false; return; }
      source = new EventSource('/api/atendimento/eventos');
      source.addEventListener('pronto', () => { connected = true; setOnline(true); });
      source.onerror = () => { connected = false; setOnline(false); };
      source.addEventListener('atualizar', invalidate);
    }
    const fallback = setInterval(() => { if (!connected && document.visibilityState === 'visible') invalidate(); }, 5000);
    const visibility = () => { connect(); if (document.visibilityState === 'visible') invalidate(); };
    connect();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', invalidate);
    return () => { source?.close(); clearInterval(fallback); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('focus', invalidate); };
  }, []);

  useEffect(() => {
    if (modal !== 'detalhes' || !clienteDetalhesId) return;
    let requisicao: AbortController;
    const load = async () => {
      requisicao?.abort();
      const controller = new AbortController();
      requisicao = controller;
      try {
        const r = await fetch(`/api/atendimento/${clienteDetalhesId}/detalhes`, { signal: controller.signal, cache: 'no-store' });
        if (!r.ok) throw new Error('Não foi possível carregar este cliente.');
        const data = await r.json();
        if (controller.signal.aborted) return;
        setDetalhes(data); setErroDetalhes('');
        setSelecionado(atual => atual?.id === data.cliente.id ? { ...atual, ...data.cliente } : atual);
      } catch { if (!controller.signal.aborted) setErroDetalhes('Não foi possível carregar este cliente.'); }
    };
    void load();
    const refresh = () => { void load(); };
    window.addEventListener('atendimento:atualizar', refresh);
    return () => { requisicao?.abort(); window.removeEventListener('atendimento:atualizar', refresh); };
  }, [modal, clienteDetalhesId]);

  function abrirDetalhes(clienteId: string) {
    setMenuConversa(null);
    setClienteDetalhesId(clienteId);
    setDetalhes(null);
    setErroDetalhes('');
    setModal('detalhes');
  }

  return <div data-atendimento data-menu-sistema-recolhido={selecionado && !menuSistema ? '' : undefined}
    className="flex h-full min-h-0 overflow-hidden bg-background text-foreground">
    <aside aria-label="Lista de clientes" className={`${!selecionado ? 'flex' : painelComercial ? listaExpandida ? 'hidden lg:flex' : 'hidden' : 'hidden md:flex'} w-full shrink-0 flex-col border-r border-line bg-background md:w-[320px] lg:w-[360px] xl:w-[390px]`}>
      <h1 className="sr-only">Atendimento</h1>
      <div className="space-y-2 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <button onClick={() => setModal('apelido')} aria-label="Meu apelido" className="min-w-0 truncate text-left text-xs text-success-ink hover:underline">Meu apelido: {usuario.apelido || 'Atendimento'}</button>
          <span role="img" title={online ? 'Atualização em tempo real ativa' : 'Reconectando atualização automática'} className={`mr-1 size-2 shrink-0 rounded-full ${online ? 'bg-emerald-400' : 'bg-amber-400'}`} aria-label={online ? 'Tempo real ativo' : 'Reconectando'} />
        </div>
        <div className="flex items-center gap-2">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg bg-surface px-3 py-2.5 text-muted"><Search size={17} className="shrink-0" /><input aria-label="Buscar cliente por nome, telefone ou pedido" value={busca} onChange={e => { reiniciarLista(); setBusca(e.target.value); }} placeholder="Buscar nome, telefone ou pedido" className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted" /></label>
          <button type="button" onClick={() => setModal('cliente')} title="Novo cliente" aria-label="Novo cliente" className="grid size-11 shrink-0 place-items-center rounded-full bg-chat-action text-white hover:bg-emerald-800"><Plus size={20} /></button>
        </div>
        <details ref={menuFiltros} className="group relative" onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm focus-visible:outline-emerald-500 [&::-webkit-details-marker]:hidden">
            <span className="truncate"><span className="sr-only">Filtros: </span>{resumoFiltros || 'Selecione os filtros'}</span>
            <ChevronDown size={16} className="shrink-0 text-muted group-open:rotate-180" />
          </summary>
          <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-[min(22rem,50dvh)] space-y-3 overflow-y-auto rounded-lg border border-line bg-surface p-2 text-sm shadow-lg">
            <fieldset className="space-y-1 border-b border-line pb-2">
              <legend className="px-2 text-xs font-semibold text-muted">Combinar filtros</legend>
              <div className="grid grid-cols-2 gap-1 px-1">
                <label className={opcaoFiltro}>
                  <input type="radio" name="modo-filtro-atendimento" checked={modo === 'somar'} onChange={() => mudarFiltros(carteirasAtivas, etiquetasAtivas, 'somar')} className="accent-emerald-600" />
                  Somar resultados
                </label>
                <label className={opcaoFiltro}>
                  <input type="radio" name="modo-filtro-atendimento" checked={modo === 'cruzar'} onChange={() => mudarFiltros(carteirasAtivas, etiquetasAtivas, 'cruzar')} className="accent-emerald-600" />
                  Cruzar com etiquetas
                </label>
              </div>
              <p className="px-2 text-xs text-muted">{modo === 'somar'
                ? 'Mostra os clientes da carteira, dos responsáveis ou das etiquetas selecionadas.'
                : 'Mostra apenas os clientes da carteira ou dos responsáveis com alguma das etiquetas selecionadas.'}</p>
            </fieldset>
            <fieldset>
              <legend className="px-2 text-xs font-semibold text-muted">Carteira</legend>
              {carteiras.map(carteira => <label key={carteira.id} className={opcaoFiltro}>
                <input type="checkbox" checked={carteirasAtivas.includes(carteira.id)} onChange={() => mudarFiltros(alternarSelecao(carteirasAtivas, carteira.id), etiquetasAtivas, modo)} className="accent-emerald-600" />
                {carteira.nome}
              </label>)}
            </fieldset>
            {etiquetas.length > 0 && <fieldset>
              <legend className="px-2 text-xs font-semibold text-muted">Etiquetas</legend>
              {etiquetas.map(item => <label key={item.id} className={opcaoFiltro}>
                <input type="checkbox" checked={etiquetasAtivas.includes(item.id)} onChange={() => mudarFiltros(carteirasAtivas, alternarSelecao(etiquetasAtivas, item.id), modo)} className="accent-emerald-600" />
                {item.nome}
              </label>)}
            </fieldset>}
            {responsaveis.length > 0 && <fieldset>
              <legend className="px-2 text-xs font-semibold text-muted">Responsável</legend>
              {responsaveis.map(pessoa => <label key={pessoa.id} className={opcaoFiltro}>
                <input type="checkbox" checked={carteirasAtivas.includes(pessoa.id)} onChange={() => mudarFiltros(alternarSelecao(carteirasAtivas, pessoa.id), etiquetasAtivas, modo)} className="accent-emerald-600" />
                {pessoa.nome}
              </label>)}
            </fieldset>}
          </div>
        </details>
      </div>
      <div ref={listaConversas} className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin] [scrollbar-color:var(--line-strong)_transparent]">
        {erro && <p role="alert" className="px-5 py-3 text-xs text-warning-ink">{erro}</p>}
        {carregando && <p className="p-8 text-center text-sm text-muted">Carregando clientes…</p>}
        {!carregando && !clientes.length && <p className="p-8 text-center text-sm text-muted">Nenhum cliente nesta lista.</p>}
        {clientes.map(c => <div key={c.id}
          onDragOver={evento => {
            if (!arrastado || arrastado === c.id || salvandoFixacao) return;
            evento.preventDefault();
            evento.dataTransfer.dropEffect = 'move';
            const caixa = evento.currentTarget.getBoundingClientRect();
            const lado = evento.clientY < caixa.top + caixa.height / 2 ? 'antes' : 'depois';
            setDestinoArrasto(atual => atual?.id === c.id && atual.lado === lado ? atual : { id: c.id, lado });
          }}
          onDrop={evento => {
            if (!arrastado || destinoArrasto?.id !== c.id) return;
            evento.preventDefault();
            void organizarFixados(arrastado, destinoArrasto.lado, c.id);
            setArrastado(null); setDestinoArrasto(null);
          }}
          className={`relative ${selecionado?.id === c.id ? 'bg-chat-selected before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-info-ink' : 'hover:bg-surface'} ${arrastado === c.id ? 'opacity-60' : ''}`}>
          {destinoArrasto?.id === c.id && <div className={`pointer-events-none absolute inset-x-2 z-10 h-0.5 bg-success-ink ${destinoArrasto.lado === 'antes' ? 'top-0' : 'bottom-0'}`} />}
          <div className="flex items-center">
          <span draggable={!salvandoFixacao} title="Arraste para fixar ou reordenar"
            onDragStart={evento => {
              evento.dataTransfer.effectAllowed = 'move';
              evento.dataTransfer.setData('text/plain', c.id);
              setArrastado(c.id); setMenuConversa(null);
            }}
            onDragEnd={() => { setArrastado(null); setDestinoArrasto(null); }}
            className="ml-1 cursor-grab select-none p-1 text-muted hover:text-success-ink active:cursor-grabbing"><GripVertical size={15} aria-hidden="true" /></span>
          <button data-cliente-id={c.id} onClick={() => { setMenuConversa(null); escolher(c); }} aria-label={`Conversar com ${c.nome}${c.naoLida ? ', mensagens não lidas' : ''}`} aria-current={selecionado?.id === c.id ? 'true' : undefined}
          className="flex min-w-0 flex-1 items-center gap-3 px-4 py-4 text-left focus-visible:outline-2 focus-visible:outline-emerald-400">
          <AvatarContato nome={c.nome} url={fotos[c.id]} onFalha={url => informarFalha(c.id, url)} />
          <span className="min-w-0 flex-1"><span className={`block truncate text-[15px] text-foreground ${c.naoLida ? 'font-semibold' : ''}`}>{c.nome}</span><span className="mt-1 block truncate text-xs text-muted">{c.telefone ? exibirTelefone(c.telefone) : 'Contato do WhatsApp'}</span>
            {c.pedidoEncontrado && <span className="mt-1 block text-xs text-success-ink">Pedido encontrado</span>}
          </span>
          {c.responsavelId && <span role="img" title={`Responsável: ${c.responsavelNome || 'Atribuído'}`} aria-label={`Responsável: ${c.responsavelNome || 'Atribuído'}`} className={`shrink-0 ${c.responsavelId === usuario.id ? 'text-success-ink' : 'text-danger-ink'}`}><UserRound size={17} /></span>}
          {c.naoLida && <span role="img" aria-label="Mensagens não lidas" className="size-2.5 shrink-0 rounded-full bg-success-ink" />}
          {c.fixado && <span role="img" title="Conversa fixada" aria-label="Conversa fixada" className="shrink-0 text-success-ink"><Pin size={15} /></span>}
          </button>
          <button type="button" aria-label={`Opções da conversa com ${c.nome}`}
            aria-expanded={menuConversa === c.id} onClick={() => setMenuConversa(atual => atual === c.id ? null : c.id)}
            className="mr-2 shrink-0 rounded-md p-2 text-secondary hover:bg-foreground/10">
            <MoreVertical size={18} />
          </button>
          </div>
          {menuConversa === c.id && <div className="flex flex-wrap justify-end gap-2 px-3 pb-2">
            <button type="button" disabled={salvandoFixacao}
              onClick={() => void organizarFixados(c.id, c.fixado ? 'desafixar' : 'fixar')}
              className="flex items-center gap-2 rounded-md bg-surface px-3 py-2 text-sm text-success-ink hover:bg-foreground/10">
              {c.fixado ? <PinOff size={16} /> : <Pin size={16} />}{c.fixado ? 'Desafixar conversa' : 'Fixar conversa'}
            </button>
            <button type="button" onClick={() => abrirDetalhes(c.id)}
              className="rounded-md bg-surface px-3 py-2 text-sm text-primary-ink hover:bg-foreground/10">
              Organizar cliente
            </button>
            {usuario.role === 'ADMIN' && <button type="button" onClick={() => {
              setMenuConversa(null);
              setClienteParaExcluir(c);
              setModal('excluir');
            }} className="rounded-md bg-surface px-3 py-2 text-sm text-danger-ink hover:bg-foreground/10">
              Excluir conversa
            </button>}
          </div>}
        </div>)}
        {mais && <div ref={fimDaLista} className="min-h-px">
          {carregandoMais && <p role="status" className="p-4 text-center text-sm text-muted">Carregando mais conversas…</p>}
          {erroMais && <button type="button" onClick={() => void carregar(true)} className="w-full p-4 text-sm text-info-ink">Tentar carregar mais conversas</button>}
        </div>}
      </div>
      {usuario.role === 'ADMIN' && <div className="flex h-14 shrink-0 items-center justify-end gap-2 border-t border-line px-4 text-muted"><Link href="/atendimento/mensagens-automaticas" aria-label="Mensagens automáticas" title="Mensagens automáticas" className="rounded p-2 hover:bg-foreground/5"><Bot size={18} /></Link><button onClick={() => setModal('etiqueta')} aria-label="Gerenciar etiquetas" title="Gerenciar etiquetas" className="rounded p-2 hover:bg-foreground/5"><Tags size={18} /></button><Link href="/atendimento/conexao" aria-label="Conexão WhatsApp" title="Conexão WhatsApp" className="rounded p-2 hover:bg-foreground/5"><Settings2 size={18} /></Link></div>}
    </aside>
    <main className={`${painelComercial ? 'hidden lg:flex' : selecionado ? 'flex' : 'hidden md:flex'} min-h-0 min-w-0 flex-1 flex-col`}>
      {selecionado ? <Conversa key={selecionado.id} cliente={selecionado} fotoUrl={fotos[selecionado.id]} usuario={usuario}
        operadores={responsaveis} onAtribuir={alterarResponsabilidade} onRenomear={nome => atualizarNome(selecionado.id, nome)}
        onVoltar={() => { setMenuSistema(false); escolher(null); }} onDetalhes={() => abrirDetalhes(selecionado.id)} onLida={marcarLida}
        onOrcamento={abrirOrcamento} onVenda={() => abrirVenda()}
        onAbrirContato={id => { if (id !== selecionado.id) abrirClienteCriado({ sucesso: true, mensagem: '', clienteCriadoId: id }); }}
        onClientes={painelComercial ? () => setListaExpandida(atual => !atual) : undefined}
        clientesExpandidos={listaExpandida} menuSistemaVisivel={menuSistema} alternarMenuSistema={() => setMenuSistema(atual => !atual)} /> : <div className="flex h-full flex-col items-center justify-center border-b-4 border-chat-action bg-surface-soft p-8 text-center"><div className="mb-6 rounded-full bg-surface-muted p-7"><MessageCircle size={56} strokeWidth={1.2} className="text-chat-action" /></div><h2 className="text-2xl font-light text-foreground">Suas conversas, em um só lugar</h2><p className="mt-3 max-w-sm text-sm leading-relaxed text-muted">Selecione um cliente à esquerda para conversar.<br />A bolinha verde indica mensagens ainda não visualizadas.</p></div>}
    </main>
    {selecionado && comprador && (orcamentoIniciado || venda) && <section key={selecionado.id} aria-label="Orçamento e venda" data-painel-comercial
      className={`${painelComercial ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-1 flex-col border-l border-line bg-surface`}>
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 text-sm">
        <button type="button" aria-pressed={painelComercial === 'orcamento'} onClick={abrirOrcamento}
          className="rounded-lg px-3 py-2 hover:bg-surface-muted aria-pressed:bg-surface-muted aria-pressed:font-semibold">Orçamento</button>
        <button type="button" aria-pressed={painelComercial === 'venda'} onClick={() => abrirVenda()}
          className="rounded-lg px-3 py-2 hover:bg-surface-muted aria-pressed:bg-surface-muted aria-pressed:font-semibold">Venda</button>
        <button type="button" onClick={() => setPainelComercial(null)} aria-label="Voltar à conversa" title="Voltar à conversa"
          className="ml-auto rounded-lg p-2 hover:bg-surface-muted"><X size={18} /></button>
      </div>
      {orcamentoIniciado && <div hidden={painelComercial !== 'orcamento'} className="min-h-0 flex-1 overflow-y-auto">
        <CalculadorChapa clienteInicial={comprador} aoGerarVenda={abrirVenda} />
      </div>}
      {venda && <div hidden={painelComercial !== 'venda'} className="min-h-0 flex-1 overflow-y-auto">
        <ModalGerarVenda key={venda.versao} itens={venda.itens} cliente={venda.comprador} emPainel aberto={painelComercial === 'venda'}
          fechar={() => setPainelComercial(null)} novaVenda={() => setVenda(atual => atual && ({ ...atual, versao: atual.versao + 1 }))} />
      </div>}
    </section>}
    {modal && <Dialogo titulo={modal === 'apelido' ? 'Meu apelido' : modal === 'cliente' ? 'Novo cliente' : modal === 'etiqueta' ? 'Gerenciar etiquetas' : modal === 'excluir' ? 'Excluir conversa' : 'Organizar cliente'} fechar={() => setModal(null)}>
      {modal === 'excluir' && clienteParaExcluir && <Formulario acao="excluirConversa" clienteId={clienteParaExcluir.id}
        botao="Excluir conversa" aoSalvar={concluirExclusao}>
        <p className="text-sm">Excluir o histórico de <strong>{clienteParaExcluir.nome}</strong> para todos os operadores? Essa ação é permanente no sistema.</p>
        <p className="text-sm text-secondary">O contato permanece cadastrado. Uma nova mensagem do WhatsApp reabre a conversa.</p>
      </Formulario>}
      {modal === 'apelido' && <Formulario acao="meuApelido" botao="Salvar apelido">
        <label className="block text-sm">Apelido para o cliente<input name="apelido" required maxLength={40} defaultValue={usuario.apelido || 'Atendimento'} className={campo} autoFocus autoComplete="nickname" placeholder="Ex.: Junior" /></label>
        <p className="text-xs text-muted">Nas próximas mensagens, seu apelido aparecerá em negrito acima do texto. Vale para textos e legendas de imagens/PDFs; áudios não recebem cabeçalho.</p>
        <div className="rounded-lg bg-success-soft p-3 text-sm"><strong>{usuario.apelido || 'Atendimento'}:</strong><br />Mensagem normal</div>
        <p className="text-xs text-muted">Esta configuração pertence ao seu login e funciona em todos os computadores.</p>
      </Formulario>}
      {modal === 'cliente' && <Formulario acao="criarCliente" botao="Adicionar cliente" aoSalvar={abrirClienteCriado}><label className="block text-sm">Nome<input name="nome" required maxLength={120} className={campo} autoFocus /></label><label className="block text-sm">WhatsApp com DDD<input name="telefone" required type="tel" inputMode="tel" autoComplete="tel-national" className={campo} placeholder="(00) 00000-0000" onChange={evento => {
        evento.currentTarget.value = mascararTelefone(evento.currentTarget.value);
      }} /></label></Formulario>}
      {modal === 'etiqueta' && <GerenciarEtiquetas etiquetas={etiquetas} />}
      {modal === 'detalhes' && <div className="space-y-6">{erroDetalhes ? <p role="alert" className="text-sm text-danger-ink">{erroDetalhes}</p> : !detalhes ? <p className="text-sm text-muted">Carregando…</p> : <>
        <div><h3 className="font-semibold">{detalhes.cliente.nome}</h3><p className="text-sm text-muted">{detalhes.cliente.telefone && exibirTelefone(detalhes.cliente.telefone)}</p></div>
        <Formulario acao="renomear" clienteId={detalhes.cliente.id} botao="Salvar nome">
          <label className="block text-sm">Nome do contato<input name="nome" required maxLength={120} defaultValue={detalhes.cliente.nome} className={campo} autoComplete="off" /></label>
          <p className="text-xs text-muted">Este nome será exibido para todos os usuários com acesso ao contato.</p>
        </Formulario>
        <EtiquetasCliente key={detalhes.cliente.id} clienteId={detalhes.cliente.id}
          etiquetas={detalhes.etiquetas} selecionadas={detalhes.selecionadas}
          aoSalvar={(etiquetaId, marcada) => setDetalhes(atual => {
            if (atual?.cliente.id !== detalhes.cliente.id) return atual;
            const selecionadas = new Set(atual.selecionadas);
            if (marcada) selecionadas.add(etiquetaId);
            else selecionadas.delete(etiquetaId);
            return { ...atual, selecionadas: [...selecionadas] };
          })} />
        <Formulario acao="transferir" clienteId={detalhes.cliente.id} botao="Alterar responsável">
          <input type="hidden" name="responsavelAtualId" value={detalhes.cliente.responsavelId ?? ''} />
          <label className="block text-sm">Responsável
            <select key={detalhes.cliente.responsavelId ?? ''} name="responsavelId" defaultValue={detalhes.cliente.responsavelId ?? ''} className={campo}>
              <option value="">Sem responsável</option>
              {detalhes.operadores.map(operador => <option key={operador.id} value={operador.id}>{operador.nome}</option>)}
            </select>
          </label>
        </Formulario>
      </>}</div>}
    </Dialogo>}
  </div>;
}
