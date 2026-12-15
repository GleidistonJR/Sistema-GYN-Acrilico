'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export default function CartaoQuadroModal({ codigo, cartao, fechar }: ({ codigo: string; cartao?: never } | { codigo?: never; cartao: string })
  & { fechar: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);
  return <dialog ref={modal} aria-labelledby="titulo-cartao-quadro" onCancel={event => { event.preventDefault(); fechar(); }}
    className="m-auto w-[calc(100%-1rem)] max-w-6xl overflow-hidden rounded-2xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/65">
    <header className="flex items-center justify-between border-b border-line px-4 py-2">
      <h2 id="titulo-cartao-quadro" className="font-semibold">Cartão do quadro</h2>
      <button type="button" aria-label="Fechar cartão" onClick={fechar} className="rounded-lg p-2 hover:bg-surface-muted"><X size={18} /></button>
    </header>
    <iframe title="Editor do cartão" className="block h-[83dvh] w-full"
      src={cartao ? `/quadro/cartao/${encodeURIComponent(cartao)}?modal=1` : `/quadro/origem/${encodeURIComponent(codigo!)}`} />
  </dialog>;
}
