'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, CalendarDays, Check, MessageSquare, Paperclip } from 'lucide-react';
import type { CartaoResumido, PaginaColuna } from '@/lib/cartoesQuadro';
import { corEtiquetaQuadro, rotuloEntregaQuadro, situacaoDataEntregaQuadro } from '@/lib/quadro';
import AvatarResponsavel from './AvatarResponsavel';
import { CartaoNoQuadro, eventoEtiquetaQuadro } from './InteracoesQuadro';

const estiloEntrega = {
  hoje: { classe: 'bg-warning-soft text-warning-ink', rotulo: 'Entrega hoje' },
  atrasada: { classe: 'bg-danger-soft text-danger-ink', rotulo: 'Entrega atrasada' },
  programada: { classe: 'bg-info-soft text-info-ink', rotulo: 'Data de entrega' },
  concluida: { classe: 'bg-success-soft text-success-ink', rotulo: 'Concluído' },
};

export default function CartoesColuna({ coluna, nome, inicial, hoje }: { coluna: string; nome: string; inicial: PaginaColuna; hoje: string }) {
  const [extras, setExtras] = useState<CartaoResumido[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(false);
  const emCurso = useRef<AbortController>(null);
  const rodape = useRef<HTMLButtonElement>(null);
  const [inicio, setInicio] = useState(inicial.cartoes.length);
  const restam = inicio < inicial.total;

  const carregar = useCallback(async () => {
    if (emCurso.current || !restam) return;
    const controle = new AbortController();
    emCurso.current = controle;
    setErro(false);
    setCarregando(true);
    try {
      const resposta = await fetch('/api/quadro/coluna?' + new URLSearchParams({ id: coluna, inicio: String(inicio) }), { signal: controle.signal });
      if (!resposta.ok) throw new Error('Coluna indisponível.');
      const pagina: PaginaColuna = await resposta.json();
      if (controle.signal.aborted) return;
      setExtras(anteriores => [...anteriores, ...pagina.cartoes]);
      setInicio(pagina.cartoes.length ? inicio + pagina.cartoes.length : inicial.total);
    } catch {
      if (!controle.signal.aborted) setErro(true);
    } finally {
      if (emCurso.current === controle) emCurso.current = null;
      if (!controle.signal.aborted) setCarregando(false);
    }
  }, [coluna, inicial.total, inicio, restam]);

  useEffect(() => () => {
    emCurso.current?.abort();
    emCurso.current = null;
  }, []);

  useEffect(() => {
    function aplicar(evento: Event) {
      const { cartao, etiqueta } = (evento as CustomEvent<{
        cartao: string; etiqueta: CartaoResumido['etiquetas'][number] & { marcada: boolean };
      }>).detail;
      setExtras(atuais => atuais.map(item => {
        if (item.id !== cartao) return item;
        const etiquetas = item.etiquetas.filter(atual => atual.id !== etiqueta.id);
        if (etiqueta.marcada) etiquetas.push(etiqueta);
        etiquetas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
        return { ...item, etiquetas };
      }));
    }
    window.addEventListener(eventoEtiquetaQuadro, aplicar);
    return () => window.removeEventListener(eventoEtiquetaQuadro, aplicar);
  }, []);

  useEffect(() => {
    if (!restam || carregando || erro || !rodape.current) return;
    const observador = new IntersectionObserver(registros => {
      if (registros.some(registro => registro.isIntersecting)) void carregar();
    });
    observador.observe(rodape.current);
    return () => observador.disconnect();
  }, [carregar, carregando, erro, restam]);

  if (!inicial.cartoes.length) return <p className="px-1 py-2 text-sm text-muted">Nenhum cartão.</p>;
  const cartoes = [...new Map([...extras, ...inicial.cartoes].map(cartao => [cartao.id, cartao])).values()];
  const iniciais = new Set(inicial.cartoes.map(cartao => cartao.id));
  const ordenados = [...inicial.cartoes, ...cartoes.filter(cartao => !iniciais.has(cartao.id))];
  return <ul data-lista-cartoes={coluna} aria-label={`Cartões em ${nome}`} tabIndex={0} className="min-h-0 space-y-2 overflow-y-auto overscroll-y-contain">
    {ordenados.map(cartao => {
      const { responsaveis } = cartao;
      const entrega = cartao.entregaEm ? new Date(cartao.entregaEm) : null;
      const estilo = cartao.concluido ? estiloEntrega.concluida : entrega ? estiloEntrega[situacaoDataEntregaQuadro(entrega, hoje)] : null;
      return (
        <li key={cartao.id}>
              <CartaoNoQuadro id={cartao.id} titulo={cartao.titulo} coluna={coluna} espelho={cartao.espelho} arquivado={false}>
                <p className="break-words text-sm font-semibold">{cartao.titulo}</p>
                {(responsaveis.length > 0 || estilo) && <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  {estilo && <span title={estilo.rotulo} className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${estilo.classe}`}>
                    {cartao.concluido ? <Check size={13} aria-hidden="true" /> : <CalendarDays size={13} aria-hidden="true" />}
                    {entrega ? <>
                      <span className="sr-only">{estilo.rotulo} </span>
                      <time dateTime={cartao.entregaEm ?? undefined}>{rotuloEntregaQuadro.format(entrega)}</time>
                    </> : estilo.rotulo}
                  </span>}
                  {responsaveis.length > 0 && <span role="group" aria-label="Responsáveis" className="inline-flex flex-wrap items-center gap-1.5">
                    {responsaveis.map(pessoa => <AvatarResponsavel key={pessoa.id} pessoa={pessoa} />)}
                  </span>}
                </div>}
                {!!cartao.etiquetas.length && <ul aria-label="Etiquetas" className="mt-2 flex flex-wrap gap-1">
                  {cartao.etiquetas.map(etiqueta => {
                    const cor = corEtiquetaQuadro(etiqueta.cor);
                    return <li key={etiqueta.id} style={cor.estilo} className={`rounded px-1.5 py-0.5 text-xs ${cor.classe}`}>{etiqueta.nome}</li>;
                  })}
                </ul>}
                {cartao.espelho && <p className="mt-1 flex items-center gap-1 text-xs text-info-ink">
                  <ArrowLeftRight size={13} aria-hidden="true" /> Original em {cartao.coluna.nome}
                </p>}
                {(cartao._count.comentarios > 0 || cartao._count.anexos > 0) && <div className="mt-2 flex gap-3 text-xs text-muted">
                  {cartao._count.comentarios > 0 && <span className="flex items-center gap-1"><MessageSquare size={13} aria-hidden="true" />{cartao._count.comentarios} comentários</span>}
                  {cartao._count.anexos > 0 && <span className="flex items-center gap-1"><Paperclip size={13} aria-hidden="true" />{cartao._count.anexos} anexos</span>}
                </div>}
              </CartaoNoQuadro>
        </li>
      );
    })}
    {restam && <li>
      <button ref={rodape} type="button" onClick={() => void carregar()} disabled={carregando}
        className="w-full rounded-md px-2 py-2 text-sm text-info-ink hover:bg-surface-soft disabled:opacity-60">
        {carregando ? 'Carregando…' : erro ? 'Tentar carregar mais cartões' : 'Carregar mais cartões'}
      </button>
    </li>}
  </ul>;
}
