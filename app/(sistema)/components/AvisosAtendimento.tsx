'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { Bell, BellOff, MessageSquare, Monitor } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';

type ConversaPendente = {
  clienteId: string; nomeCliente: string; mensagemId: string | null; recebidaEm: string | null; previa: string;
};
export type AvisoInterno = { colegaId: string; nome: string; mensagemId: number; recebidaEm: string; previa: string };
export type HistoricoAvisos = { usuarioId: string; consultadoEm: number; mensagens: Map<string, string | null> };
const JanelaChatInterno = dynamic(() => import('../chat-interno/JanelaChatInterno'));
const abrirChat = 'chat-interno:abrir';
const linkConversa = (id: string) => '/atendimento?fila=meus&cliente=' + encodeURIComponent(id);

export default function AvisosAtendimento({ usuarioId, historicoRef, chatInterno, atendimento, paginaChat }: {
  usuarioId: string;
  historicoRef: RefObject<HistoricoAvisos | null>;
  chatInterno: boolean;
  atendimento: boolean;
  paginaChat: boolean;
}) {
  const chave = 'gyn:avisos-atendimento:' + usuarioId;
  const [ativos, setAtivos] = useState<boolean | null>(null);
  const [total, setTotal] = useState(0);
  const [painelAberto, setPainelAberto] = useState(false);
  const [conversas, setConversas] = useState<ConversaPendente[] | null>(null);
  const [erroConversas, setErroConversas] = useState(false);
  const areaAvisos = useRef<HTMLDivElement>(null);
  const botaoAvisos = useRef<HTMLButtonElement>(null);
  const painelId = useId();
  const consultarSilenciado = atendimento && painelAberto && ativos === false;
  const [totalInternas, setTotalInternas] = useState(0);
  const [permissao, setPermissao] = useState<NotificationPermission | null>(null);
  const [janela, setJanela] = useState<{ colegaId: string | null; minimizada: boolean; mostrarColegas?: boolean } | null>(null);
  const [novoInterno, setNovoInterno] = useState<AvisoInterno | null>(null);
  const janelaAberta = janela !== null;
  const janelaExpandida = janelaAberta && !janela.minimizada;

  useEffect(() => {
    if (!painelAberto) return;
    function fecharFora(evento: PointerEvent) {
      if (evento.target instanceof Node && !areaAvisos.current?.contains(evento.target)) setPainelAberto(false);
    }
    function fecharComEscape(evento: KeyboardEvent) {
      if (evento.key !== 'Escape' || !areaAvisos.current?.contains(document.activeElement)) return;
      evento.preventDefault();
      setPainelAberto(false);
      botaoAvisos.current?.focus();
    }
    document.addEventListener('pointerdown', fecharFora);
    document.addEventListener('keydown', fecharComEscape);
    return () => {
      document.removeEventListener('pointerdown', fecharFora);
      document.removeEventListener('keydown', fecharComEscape);
    };
  }, [painelAberto]);

  useEffect(() => {
    if (!chatInterno) return;
    function abrir(evento: Event) {
      const { destinatario, colegaId } = (evento as CustomEvent<{ destinatario: string; colegaId: string }>).detail;
      if (destinatario === usuarioId) setJanela({ colegaId, minimizada: false });
    }
    window.addEventListener(abrirChat, abrir);
    return () => window.removeEventListener(abrirChat, abrir);
  }, [chatInterno, usuarioId]);

  useEffect(() => {
    function sincronizar() {
      const habilitados = window.localStorage.getItem(chave) !== '0';
      if (!habilitados) historicoRef.current = null;
      setAtivos(habilitados);
    }
    function aoAlterar(event: StorageEvent) {
      if (event.key === chave || event.key === null) sincronizar();
    }
    sincronizar();
    window.addEventListener('storage', aoAlterar);
    return () => window.removeEventListener('storage', aoAlterar);
  }, [chave, historicoRef]);

  useEffect(() => {
    function atualizarPermissao() {
      setPermissao(typeof Notification === 'undefined' ? null : Notification.permission);
    }
    atualizarPermissao();
    window.addEventListener('focus', atualizarPermissao);
    return () => window.removeEventListener('focus', atualizarPermissao);
  }, []);

  async function permitirAvisos() {
    if (typeof Notification === 'undefined' || Notification.permission !== 'default') return;
    try {
      setPermissao(await Notification.requestPermission());
    } catch {
      setPermissao(Notification.permission);
    }
  }

  useEffect(() => {
    if (!ativos && !consultarSilenciado && !(ativos === false && chatInterno && (janelaAberta || paginaChat))) return;
    let requisicao: AbortController | undefined;
    let espera: ReturnType<typeof setTimeout>;

    async function atualizar() {
      requisicao?.abort();
      const controller = new AbortController();
      requisicao = controller;
      const consultadoEm = Date.now();
      try {
        const resposta = await fetch('/api/atendimento/nao-lidas', { cache: 'no-store', signal: controller.signal });
        if (!resposta.ok) throw new Error();
        const dados: { total: number; conversas: ConversaPendente[]; internas?: AvisoInterno[] } = await resposta.json();
        if (controller.signal.aborted) return;
        setTotal(dados.total);
        setConversas([...dados.conversas].sort((a, b) => (b.recebidaEm ?? '').localeCompare(a.recebidaEm ?? '')));
        setErroConversas(false);
        const internas = dados.internas ?? [];
        setTotalInternas(internas.length);
        setNovoInterno(atual => atual && internas.some(item => item.mensagemId === atual.mensagemId) ? atual : null);
        window.dispatchEvent(new CustomEvent('chat-interno:pendentes', { detail: internas.map(item => item.colegaId) }));
        if (!ativos) return;
        const avisos = [
          ...dados.conversas.map(item => ({
            chave: 'atendimento:' + item.clienteId, id: item.mensagemId, recebidaEm: item.recebidaEm,
            titulo: item.nomeCliente || 'Nova mensagem no Atendimento', previa: item.previa,
            abrir: () => window.location.assign(linkConversa(item.clienteId)),
          })),
          ...internas.map(item => ({
            chave: 'interno:' + item.colegaId, id: String(item.mensagemId), recebidaEm: item.recebidaEm,
            titulo: item.nome + ' · Chat interno', previa: item.previa,
            abrir: () => window.dispatchEvent(new CustomEvent(abrirChat, {
              detail: { destinatario: usuarioId, colegaId: item.colegaId },
            })),
          })),
        ];
        const anterior = historicoRef.current;
        historicoRef.current = {
          usuarioId, consultadoEm, mensagens: new Map(avisos.map(item => [item.chave, item.id])),
        };
        if (anterior?.usuarioId !== usuarioId) return;
        const chegou = (item: { chave: string; id: string | null; recebidaEm: string | null }) =>
          !!item.id && !!item.recebidaEm && item.id !== anterior.mensagens.get(item.chave)
          && (anterior.mensagens.has(item.chave) || Date.parse(item.recebidaEm) >= anterior.consultadoEm);
        let abriuPorMensagem = false;
        if (chatInterno && !paginaChat) {
          const nova = internas.filter(item => chegou({
            chave: 'interno:' + item.colegaId, id: String(item.mensagemId), recebidaEm: item.recebidaEm,
          })).sort((a, b) => b.mensagemId - a.mensagemId)[0];
          if (nova) {
            setNovoInterno(nova);
            abriuPorMensagem = !janelaAberta;
            setJanela(atual => atual ?? { colegaId: nova.colegaId, minimizada: false });
          }
        }
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
        const chatVisivel = !document.hidden && document.hasFocus() && (janelaExpandida || abriuPorMensagem);
        const modalAberto = document.querySelector('dialog:modal, [role="dialog"][aria-modal="true"]') !== null;
        for (const conversa of avisos) {
          if (!chegou(conversa)) continue;
          if ((chatVisivel || modalAberto) && conversa.chave.startsWith('interno:')) continue;
          const notificacao = new Notification(conversa.titulo, {
            body: conversa.previa || 'Enviou uma mensagem.',
            icon: '/favicon.ico',
            tag: 'gyn:' + conversa.chave + ':' + conversa.id,
          });
          notificacao.onclick = () => {
            window.focus();
            notificacao.close();
            conversa.abrir();
          };
        }
      } catch {
        if (!controller.signal.aborted) setErroConversas(true);
      }
    }

    function agendar() {
      clearTimeout(espera);
      espera = setTimeout(() => void atualizar(), 200);
    }

    void atualizar();
    const intervalo = setInterval(atualizar, chatInterno ? 10000 : 15000);
    window.addEventListener('focus', agendar);
    document.addEventListener('visibilitychange', agendar);
    window.addEventListener('atendimento:atualizar', agendar);
    window.addEventListener('chat-interno:atualizar-avisos', agendar);
    return () => {
      requisicao?.abort();
      clearTimeout(espera);
      clearInterval(intervalo);
      window.removeEventListener('focus', agendar);
      document.removeEventListener('visibilitychange', agendar);
      window.removeEventListener('atendimento:atualizar', agendar);
      window.removeEventListener('chat-interno:atualizar-avisos', agendar);
    };
  }, [ativos, consultarSilenciado, chatInterno, historicoRef, janelaAberta, janelaExpandida, paginaChat, usuarioId]);

  const pendentes = ativos ? total : 0;
  const aviso = pendentes
    ? pendentes + (pendentes === 1 ? ' cliente com mensagens não lidas' : ' clientes com mensagens não lidas')
    : 'Avisos do Atendimento';
  const Icone = ativos === false ? BellOff : Bell;
  const pendentesInternas = ativos ? totalInternas : 0;
  const avisoInterno = pendentesInternas ? `Chat interno, ${pendentesInternas} conversa(s) com mensagens não lidas` : 'Chat interno';

  return (
    <div className="flex shrink-0 items-center gap-1">
      {chatInterno && <button type="button" aria-label={avisoInterno} title={avisoInterno} aria-expanded={janelaExpandida}
        onClick={() => setJanela(atual => atual && !atual.minimizada
          ? { ...atual, minimizada: true } : { colegaId: atual?.colegaId ?? null, minimizada: false, mostrarColegas: true })}
        className={`relative grid size-9 place-items-center rounded-md hover:bg-surface-muted ${pendentesInternas ? 'text-success-ink' : 'text-secondary'}`}>
        <MessageSquare size={19} aria-hidden="true" />
        {pendentesInternas > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-chat-action px-1 text-center text-[10px] leading-4 font-semibold text-white">
          {pendentesInternas > 99 ? '99+' : pendentesInternas}
        </span>}
      </button>}
      {chatInterno && janela && <JanelaChatInterno usuarioId={usuarioId} colegaId={janela.colegaId} minimizada={janela.minimizada}
        mostrarColegas={janela.mostrarColegas} aviso={novoInterno}
        selecionar={colegaId => setJanela({ colegaId, minimizada: false })}
        alternar={() => setJanela(atual => atual && { ...atual, minimizada: !atual.minimizada })}
        fechar={() => { setJanela(null); setNovoInterno(null); }} />}
      {atendimento && <div ref={areaAvisos}>
        <button ref={botaoAvisos} type="button" aria-label="Avisos do Atendimento" title={aviso}
          aria-expanded={painelAberto} aria-controls={painelAberto ? painelId : undefined}
          onClick={() => setPainelAberto(aberto => !aberto)}
          className={`relative grid size-9 place-items-center rounded-md hover:bg-surface-muted aria-expanded:bg-surface-muted ${pendentes ? 'text-success-ink' : 'text-secondary'}`}>
          <Icone size={19} aria-hidden="true" />
          {pendentes > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-chat-action px-1 text-center text-[10px] leading-4 font-semibold text-white">
            {pendentes > 99 ? '99+' : pendentes}
          </span>}
        </button>
        {painelAberto && <section id={painelId} aria-label="Mensagens não lidas" className="absolute top-full right-2 z-50 mt-1 w-[min(24rem,calc(100vw-1rem))] rounded-xl border border-line bg-surface text-foreground shadow-xl sm:right-4">
          <h2 className="border-b border-line px-3 py-2 text-sm font-semibold">Mensagens não lidas</h2>
          {erroConversas && <p role="status" className="px-3 py-2 text-xs text-muted">Não foi possível atualizar os avisos.</p>}
          {!conversas && !erroConversas && <p role="status" className="px-3 py-3 text-sm text-muted">Carregando mensagens…</p>}
          {conversas?.length === 0 && !erroConversas && <p className="px-3 py-3 text-sm text-muted">Nenhuma mensagem não lida.</p>}
          {!!conversas?.length && <ul className="max-h-[min(55dvh,25rem)] divide-y divide-line overflow-y-auto overscroll-contain">
            {conversas.map(item => {
              const href = linkConversa(item.clienteId);
              return <li key={item.clienteId}>
                <Link href={href} prefetch={false} onNavigate={evento => {
                  evento.preventDefault();
                  setPainelAberto(false);
                  window.location.assign(href);
                }} className="block rounded-md px-3 py-2.5 hover:bg-surface-muted focus-visible:outline-offset-[-2px]">
                  <span className="block truncate text-sm font-semibold">{item.nomeCliente || 'Contato do WhatsApp'}</span>
                  <span className="mt-0.5 line-clamp-2 break-words text-xs text-muted">{item.previa || 'Enviou uma mensagem.'}</span>
                </Link>
              </li>;
            })}
          </ul>}
        </section>}
      </div>}
      {ativos && permissao === 'default' && (
        <button type="button" onClick={() => void permitirAvisos()} title="Permitir avisos no Windows"
          aria-label="Permitir avisos no Windows" className="grid size-9 place-items-center rounded-md text-warning-ink hover:bg-surface-muted">
          <Monitor size={17} aria-hidden="true" />
        </button>
      )}
      <span role="status" className="sr-only">{pendentes > 0 ? aviso : ''}</span>
      <label title={ativos ? 'Silenciar avisos de mensagens' : 'Ativar avisos de mensagens'}
        className="relative grid h-9 w-8 shrink-0 cursor-pointer place-items-center">
        <input type="checkbox" role="switch" aria-label={atendimento ? 'Avisos do Atendimento e do chat interno' : 'Avisos do chat interno'} checked={ativos === true} disabled={ativos === null}
          className="peer sr-only" onChange={event => {
            const habilitados = event.target.checked;
            historicoRef.current = null;
            window.localStorage.setItem(chave, habilitados ? '1' : '0');
            setAtivos(habilitados);
            setTotal(0);
            setTotalInternas(0);
            if (!habilitados) setNovoInterno(null);
            if (habilitados) void permitirAvisos();
          }} />
        <span aria-hidden="true" className="relative h-4 w-7 rounded-full bg-surface-muted ring-1 ring-line peer-checked:bg-chat-action peer-focus-visible:ring-2 peer-focus-visible:ring-warning-ink">
          <span className={`absolute left-0.5 top-0.5 size-3 rounded-full ${ativos ? 'translate-x-3 bg-white' : 'bg-muted'}`} />
        </span>
      </label>
    </div>
  );
}
