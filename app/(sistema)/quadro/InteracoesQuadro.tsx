'use client';

import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, useState, type DragEvent, type PointerEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import CartaoQuadroModal from '../atendimento/conversas/[id]/CartaoQuadroModal';
import { atualizarQuadro } from './actions';
import { FormularioQuadro, SalvarQuadro } from './FormularioQuadro';

const AbrirCartao = createContext<(id: string) => void>(() => {});
export const useAbrirCartao = () => useContext(AbrirCartao);

type Arraste = { tipo: 'coluna'; id: string } | { tipo: 'cartao'; id: string; origem: string; espelho: boolean };

export default function InteracoesQuadro({ children }: { children: ReactNode }) {
  const [modal, setModal] = useState<string>();
  const router = useRouter();
  return <AbrirCartao.Provider value={setModal}>
    {children}
    {modal && <CartaoQuadroModal cartao={modal} fechar={() => { setModal(undefined); router.refresh(); }} />}
  </AbrirCartao.Provider>;
}

export function CartaoNoQuadro({ id, coluna, espelho, arquivado, children }: {
  id: string; coluna: string; espelho: boolean; arquivado: boolean; children: ReactNode;
}) {
  const abrir = useAbrirCartao();
  return <Link prefetch={false} href={`/quadro/cartao/${id}`} draggable={!arquivado}
    data-arrastar-cartao={arquivado ? undefined : id} data-coluna-origem={coluna} data-espelho={espelho || undefined}
    onClick={evento => {
      if (evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
      evento.preventDefault();
      abrir(id);
    }} className="block rounded-lg border border-line bg-surface px-3 py-3 hover:border-info-line">
    {children}
  </Link>;
}

export function CriarCartaoNoQuadro({ coluna, nome, campo }: { coluna: string; nome: string; campo: string }) {
  const abrir = useAbrirCartao();
  return <FormularioQuadro operacao="criar" className="mt-3 grid shrink-0 gap-2 border-t border-line pt-3"
    aoSalvar={id => { if (id) abrir(id); }}>
    <input type="hidden" name="coluna" value={coluna} />
    <input name="título" required maxLength={160} aria-label={`Título do cartão em ${nome}`} placeholder="Título do novo cartão" className={campo} />
    <SalvarQuadro>Criar cartão</SalvarQuadro>
  </FormularioQuadro>;
}

export function AreaQuadro({ children }: { children: ReactNode }) {
  const arraste = useRef<Arraste | null>(null);
  const marcado = useRef<HTMLElement | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const borda = useRef(0);
  const quadroAnimacao = useRef(0);
  const ocupado = useRef(false);
  const pan = useRef<{ id: number; x: number } | null>(null);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => () => cancelAnimationFrame(quadroAnimacao.current), []);

  function limpar() {
    if (marcado.current) delete marcado.current.dataset.soltar;
    marcado.current = null;
    arraste.current = null;
    borda.current = 0;
    cancelAnimationFrame(quadroAnimacao.current);
    quadroAnimacao.current = 0;
  }

  function rolarBorda() {
    if (!borda.current || !arraste.current || !area.current) { quadroAnimacao.current = 0; return; }
    area.current.scrollLeft += borda.current;
    quadroAnimacao.current = requestAnimationFrame(rolarBorda);
  }

  function iniciar(evento: DragEvent<HTMLDivElement>) {
    if (!(evento.target instanceof Element) || ocupado.current) { evento.preventDefault(); return; }
    const cartao = evento.target.closest<HTMLElement>('[data-arrastar-cartao]');
    const coluna = evento.target.closest<HTMLElement>('[data-arrastar-coluna]');
    if (cartao?.dataset.arrastarCartao && cartao.dataset.colunaOrigem) {
      arraste.current = { tipo: 'cartao', id: cartao.dataset.arrastarCartao, origem: cartao.dataset.colunaOrigem, espelho: cartao.dataset.espelho === 'true' };
    } else if (coluna?.dataset.arrastarColuna) {
      arraste.current = { tipo: 'coluna', id: coluna.dataset.arrastarColuna };
    } else return;
    evento.dataTransfer.effectAllowed = 'move';
    evento.dataTransfer.setData('text/plain', arraste.current.id);
  }

  function sobre(evento: DragEvent<HTMLDivElement>) {
    const movendo = arraste.current;
    if (!movendo || !(evento.target instanceof Element)) return;
    const alvo = evento.target.closest<HTMLElement>('[data-coluna-quadro]');
    const rect = evento.currentTarget.getBoundingClientRect();
    borda.current = evento.clientX < rect.left + 52 ? -13 : evento.clientX > rect.right - 52 ? 13 : 0;
    if (borda.current && !quadroAnimacao.current) quadroAnimacao.current = requestAnimationFrame(rolarBorda);
    if (marcado.current && marcado.current !== alvo) delete marcado.current.dataset.soltar;
    marcado.current = null;
    if (!alvo || alvo.dataset.colunaQuadro === (movendo.tipo === 'coluna' ? movendo.id : movendo.origem)) return;
    evento.preventDefault();
    evento.dataTransfer.dropEffect = 'move';
    const limites = alvo.getBoundingClientRect();
    alvo.dataset.soltar = movendo.tipo === 'cartao' ? 'cartao' : evento.clientX < limites.left + limites.width / 2 ? 'antes' : 'depois';
    marcado.current = alvo;
  }

  function ordem() {
    return Array.from(area.current?.querySelectorAll<HTMLElement>('[data-coluna-quadro]') ?? [], item => item.dataset.colunaQuadro!);
  }

  async function enviar(operacao: string, dados: Record<string, string>) {
    if (ocupado.current) return;
    ocupado.current = true;
    setErro('');
    setAviso('Salvando alteração…');
    const form = new FormData();
    form.set('operacao', operacao);
    for (const [chave, valor] of Object.entries(dados)) form.set(chave, valor);
    try {
      const resultado = await atualizarQuadro({}, form);
      if (resultado.erro) setErro(resultado.erro);
    } catch {
      setErro('Não foi possível confirmar a alteração. Confira o quadro e tente novamente.');
    } finally {
      ocupado.current = false;
      setAviso('');
    }
  }

  function soltar(evento: DragEvent<HTMLDivElement>) {
    const movendo = arraste.current;
    const alvo = evento.target instanceof Element ? evento.target.closest<HTMLElement>('[data-coluna-quadro]') : null;
    const destino = alvo?.dataset.colunaQuadro;
    const limites = alvo?.getBoundingClientRect();
    limpar();
    if (!movendo || !destino || destino === (movendo.tipo === 'coluna' ? movendo.id : movendo.origem)) return;
    evento.preventDefault();
    if (movendo.tipo === 'cartao') {
      void enviar(movendo.espelho ? 'moverEspelho' : 'mover', { cartao: movendo.id, coluna: destino, origem: movendo.origem });
    } else {
      const colunas = ordem().filter(id => id !== movendo.id);
      const antes = limites && evento.clientX < limites.left + limites.width / 2 ? destino : colunas[colunas.indexOf(destino) + 1];
      void enviar('reordenarColuna', { coluna: movendo.id, ...(antes ? { antes } : {}) });
    }
  }

  function iniciarPan(evento: PointerEvent<HTMLDivElement>) {
    if (evento.pointerType !== 'mouse' || evento.button !== 0 || evento.target !== evento.currentTarget
      || evento.nativeEvent.offsetY >= evento.currentTarget.clientHeight) return;
    evento.preventDefault();
    pan.current = { id: evento.pointerId, x: evento.clientX };
    evento.currentTarget.dataset.pan = 'true';
    evento.currentTarget.setPointerCapture(evento.pointerId);
  }

  function moverPan(evento: PointerEvent<HTMLDivElement>) {
    if (pan.current?.id !== evento.pointerId) return;
    evento.preventDefault();
    evento.currentTarget.scrollLeft -= evento.clientX - pan.current.x;
    pan.current.x = evento.clientX;
  }

  function encerrarPan(evento: PointerEvent<HTMLDivElement>) {
    if (pan.current?.id !== evento.pointerId) return;
    pan.current = null;
    delete evento.currentTarget.dataset.pan;
  }

  return <>
    {erro && <p role="alert" className="mt-2 shrink-0 text-sm text-danger-ink">{erro}</p>}
    {aviso && <p role="status" className="sr-only">{aviso}</p>}
    <div ref={area} aria-label="Colunas do quadro" tabIndex={0}
      className="mt-3 flex min-h-0 flex-1 cursor-grab items-start overflow-x-auto pb-2 data-[pan=true]:cursor-grabbing data-[pan=true]:select-none [&>section]:cursor-auto"
      onDragStart={iniciar} onDragOver={sobre} onDrop={soltar} onDragEnd={limpar}
      onDragLeave={evento => {
        if (evento.relatedTarget instanceof Node && evento.currentTarget.contains(evento.relatedTarget)) return;
        if (marcado.current) delete marcado.current.dataset.soltar;
        marcado.current = null;
        borda.current = 0;
      }}
      onPointerDown={iniciarPan} onPointerMove={moverPan}
      onPointerUp={encerrarPan} onPointerCancel={encerrarPan} onLostPointerCapture={encerrarPan}
      onKeyDown={evento => {
        const alvo = evento.target instanceof HTMLElement ? evento.target.dataset.arrastarColuna : undefined;
        if (!alvo || (evento.key !== 'ArrowLeft' && evento.key !== 'ArrowRight')) return;
        const colunas = ordem();
        const posicao = colunas.indexOf(alvo);
        const antes = evento.key === 'ArrowLeft' ? colunas[posicao - 1] : colunas[posicao + 2];
        if (posicao < 0 || (evento.key === 'ArrowLeft' ? posicao === 0 : posicao === colunas.length - 1)) return;
        evento.preventDefault();
        void enviar('reordenarColuna', { coluna: alvo, ...(antes ? { antes } : {}) });
      }}>
      {children}
    </div>
  </>;
}
