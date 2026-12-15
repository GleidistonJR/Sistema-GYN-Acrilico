'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';

const normalizar = (valor: string) => valor.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();

export default function BuscaOpcoesQuadro({ rotulo, resumo, desativado, autoFocus, children }: {
  rotulo: string; resumo?: string; desativado?: boolean; autoFocus?: boolean;
  children: (corresponde: (nome: string) => boolean, fechar: () => void) => ReactNode;
}) {
  const [aberta, setAberta] = useState(false);
  const [busca, setBusca] = useState('');
  const painel = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const id = useId();
  function fechar() {
    setAberta(false);
    setBusca('');
  }
  useEffect(() => {
    if (!aberta) return;
    function fecharFora(evento: PointerEvent) {
      if (evento.target instanceof Node && !painel.current?.contains(evento.target)) fechar();
    }
    document.addEventListener('pointerdown', fecharFora);
    return () => document.removeEventListener('pointerdown', fecharFora);
  }, [aberta]);
  const mostrar = aberta && !desativado;
  const termo = normalizar(busca);
  return <div ref={painel} className="rounded-lg border border-line"
    onBlur={evento => {
      if (evento.relatedTarget && !evento.currentTarget.contains(evento.relatedTarget)) fechar();
    }}
    onKeyDown={evento => {
      if (evento.key !== 'Escape' || !mostrar) return;
      evento.preventDefault();
      evento.stopPropagation();
      entrada.current?.focus();
      fechar();
    }}>
    <div className="relative">
      <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input ref={entrada} type="search" autoFocus={autoFocus} aria-label={rotulo} aria-controls={mostrar ? id : undefined}
        disabled={desativado} value={mostrar ? busca : resumo ?? ''} placeholder={rotulo}
        onFocus={() => setAberta(true)} onClick={() => setAberta(true)}
        onChange={evento => { setBusca(evento.target.value); setAberta(true); }}
        onKeyDown={evento => { if (evento.key === 'Enter') evento.preventDefault(); }}
        className="w-full rounded-lg bg-surface-soft py-2 pl-9 pr-3 text-sm" />
    </div>
    {mostrar && <div id={id} className="max-h-52 space-y-1 overflow-auto border-t border-line p-1.5">
      {children(nome => normalizar(nome).includes(termo), fechar)}
    </div>}
  </div>;
}
