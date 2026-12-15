'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useAbrirCartao } from './InteracoesQuadro';

type Cartao = { id: string; titulo: string; arquivadoEm: string | null; coluna: { nome: string; arquivada: boolean } };

export default function BuscaQuadro() {
  const lista = useId();
  const input = useRef<HTMLInputElement>(null);
  const abrirCartao = useAbrirCartao();
  const [texto, setTexto] = useState('');
  const [aberta, setAberta] = useState(false);
  const [indice, setIndice] = useState(-1);
  const [resultado, setResultado] = useState<{ termo: string; cartoes: Cartao[]; erro?: boolean }>();
  const termo = texto.trim();
  const mostrar = aberta && termo.length >= 2;
  const atual = resultado?.termo === termo ? resultado : undefined;

  useEffect(() => {
    if (!mostrar) return;
    const controle = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const resposta = await fetch('/api/quadro/busca?' + new URLSearchParams({ q: termo }), { signal: controle.signal });
        if (!resposta.ok) throw new Error();
        const dados = await resposta.json();
        if (!controle.signal.aborted) setResultado({ termo, cartoes: dados.cartoes });
      } catch {
        if (!controle.signal.aborted) setResultado({ termo, cartoes: [], erro: true });
      }
    }, 180);
    return () => { controle.abort(); window.clearTimeout(timer); };
  }, [mostrar, termo]);

  function selecionar(id: string) {
    setAberta(false);
    setIndice(-1);
    abrirCartao(id);
  }

  return <div className="relative z-20 min-w-0 w-64 max-w-full sm:w-80" onBlur={evento => {
    if (!evento.currentTarget.contains(evento.relatedTarget)) setAberta(false);
  }}>
    <div className="relative">
      <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
      <input ref={input} role="combobox" aria-label="Buscar cartões" aria-autocomplete="list" aria-expanded={mostrar} aria-controls={lista}
        aria-activedescendant={mostrar && atual?.cartoes[indice] ? `${lista}-${indice}` : undefined}
        placeholder="Buscar cartões" value={texto} maxLength={160} className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-8 text-sm"
        onChange={evento => { setTexto(evento.target.value); setIndice(-1); setAberta(true); }}
        onFocus={() => setAberta(true)}
        onKeyDown={evento => {
          if (evento.key === 'Escape') { setAberta(false); return; }
          const cartoes = atual?.cartoes ?? [];
          if (!mostrar || !cartoes.length) return;
          if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
            evento.preventDefault();
            const proximo = evento.key === 'ArrowDown' ? Math.min(indice + 1, cartoes.length - 1) : Math.max(indice - 1, 0);
            setIndice(proximo);
            document.getElementById(`${lista}-${proximo}`)?.scrollIntoView({ block: 'nearest' });
          } else if (evento.key === 'Enter') {
            evento.preventDefault();
            selecionar(cartoes[Math.max(indice, 0)].id);
          }
        }} />
      {texto && <button type="button" aria-label="Limpar busca" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-foreground"
        onClick={() => { setTexto(''); setIndice(-1); input.current?.focus(); }}>
        <X size={15} />
      </button>}
    </div>
    {mostrar && <div className="absolute inset-x-0 top-full mt-1 overflow-hidden rounded-xl border border-line bg-surface shadow-xl">
      <ul id={lista} role="listbox" aria-label="Resultados dos cartões" className="max-h-[45dvh] overflow-y-auto">
        {atual?.cartoes.map((cartao, posicao) => <li key={cartao.id} id={`${lista}-${posicao}`} role="option" aria-selected={indice === posicao}
          onMouseDown={evento => evento.preventDefault()} onClick={() => selecionar(cartao.id)}
          className={`cursor-pointer px-3 py-2 hover:bg-surface-muted ${indice === posicao ? 'bg-surface-muted' : ''}`}>
          <p className="break-words text-sm font-semibold">{cartao.titulo}</p>
          <p className="text-xs text-muted">{cartao.coluna.nome}{cartao.arquivadoEm || cartao.coluna.arquivada ? ' · Arquivado' : ''}</p>
        </li>)}
      </ul>
      {(!atual || !atual.cartoes.length) && <p role="status" className="px-3 py-2 text-sm text-muted">
        {!atual ? 'Buscando…' : atual.erro ? 'Não foi possível buscar cartões.' : 'Nenhum cartão encontrado.'}
      </p>}
    </div>}
  </div>;
}
