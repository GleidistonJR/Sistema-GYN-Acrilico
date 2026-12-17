'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { arquivosColados } from '@/lib/arquivosColados';
import { useCliqueForaModal } from '@/lib/useCliqueForaModal';

export default function CartaoQuadroModal({ codigo, cartao, fechar }: ({ codigo: string; cartao?: never } | { codigo?: never; cartao: string })
  & { fechar: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const quadro = useRef<HTMLIFrameElement>(null);
  const pronto = useRef(false);
  const esperando = useRef(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(false);
  const cliqueFora = useCliqueForaModal<HTMLDialogElement>(solicitarFechamento);
  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);

  useEffect(() => {
    function receber(evento: MessageEvent) {
      if (evento.origin !== window.location.origin || evento.source !== quadro.current?.contentWindow) return;
      if (evento.data?.tipo === 'gyn:cartao-excluido') { fechar(); return; }
      if (evento.data?.tipo === 'gyn:editor-cartao-pronto') pronto.current = true;
      if (evento.data?.tipo !== 'gyn:cartao-pode-fechar' || !esperando.current) return;
      esperando.current = false;
      setSalvando(false);
      if (evento.data.ok === true) fechar();
      else setErro(true);
    }
    window.addEventListener('message', receber);
    return () => window.removeEventListener('message', receber);
  }, [fechar]);

  function solicitarFechamento() {
    if (esperando.current) return;
    if (!pronto.current || !quadro.current?.contentWindow) { fechar(); return; }
    esperando.current = true;
    setErro(false);
    setSalvando(true);
    quadro.current.contentWindow.postMessage({ tipo: 'gyn:salvar-antes-fechar-cartao' }, window.location.origin);
  }

  return <dialog ref={modal} aria-labelledby="titulo-cartao-quadro" onCancel={event => { event.preventDefault(); solicitarFechamento(); }}
    {...cliqueFora}
    onPaste={evento => {
      if (!pronto.current || !quadro.current?.contentWindow) return;
      const arquivos = arquivosColados(evento.clipboardData);
      if (!arquivos.length) return;
      evento.preventDefault();
      quadro.current.contentWindow.postMessage({ tipo: 'gyn:colar-anexos', arquivos }, window.location.origin);
    }}
    className="m-auto w-[calc(100%-1rem)] max-w-6xl overflow-hidden rounded-2xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/65">
    <header className="flex items-center justify-between border-b border-line px-4 py-2">
      <h2 id="titulo-cartao-quadro" className="font-semibold">Cartão do quadro</h2>
      <div className="flex items-center gap-2">
        {salvando && <span role="status" className="text-xs text-muted">Salvando…</span>}
        {erro && <span role="alert" className="text-xs text-danger-ink">Confira os campos antes de fechar.</span>}
        <button type="button" aria-label="Fechar cartão" disabled={salvando} onClick={solicitarFechamento}
          className="rounded-lg p-2 hover:bg-surface-muted disabled:opacity-50"><X size={18} /></button>
      </div>
    </header>
    <iframe ref={quadro} title="Editor do cartão" className="block h-[83dvh] w-full"
      src={cartao ? `/quadro/cartao/${encodeURIComponent(cartao)}?modal=1` : `/quadro/origem/${encodeURIComponent(codigo!)}`} />
  </dialog>;
}
