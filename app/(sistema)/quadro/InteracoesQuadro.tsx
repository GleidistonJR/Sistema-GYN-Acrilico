'use client';

import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, useState, type DragEvent, type PointerEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, X } from 'lucide-react';
import CartaoQuadroModal from '../atendimento/conversas/[id]/CartaoQuadroModal';
import { atualizarQuadro } from './actions';
import { FormularioQuadro, SalvarQuadro } from './FormularioQuadro';
import MenuCartaoQuadro, { type AlvoMenuCartao } from './MenuCartaoQuadro';

const AbrirCartao = createContext<(id: string) => void>(() => {});
const AbrirMenuCartao = createContext<(alvo: AlvoMenuCartao) => void>(() => {});
export const eventoEtiquetaQuadro = 'gyn:etiqueta-menu-quadro';
export const useAbrirCartao = () => useContext(AbrirCartao);

type Arraste = { tipo: 'coluna'; id: string } | { tipo: 'cartao'; id: string; origem: string; espelho: boolean };

export default function InteracoesQuadro({ children }: { children: ReactNode }) {
  const [modal, setModal] = useState<string>();
  const [menu, setMenu] = useState<AlvoMenuCartao>();
  const router = useRouter();
  return <AbrirCartao.Provider value={setModal}>
    <AbrirMenuCartao.Provider value={setMenu}>{children}</AbrirMenuCartao.Provider>
    {menu && <MenuCartaoQuadro key={`${menu.id}:${menu.coluna}:${menu.x}:${menu.y}`} alvo={menu}
      abrir={() => { setMenu(undefined); setModal(menu.id); }}
      fechar={() => setMenu(atual => atual === menu ? undefined : atual)}
      mudouEtiqueta={etiqueta => window.dispatchEvent(new CustomEvent(eventoEtiquetaQuadro, { detail: { cartao: menu.id, etiqueta } }))} />}
    {modal && <CartaoQuadroModal cartao={modal} fechar={() => { setModal(undefined); router.refresh(); }} />}
  </AbrirCartao.Provider>;
}

export function CartaoNoQuadro({ id, titulo, coluna, espelho, arquivado, children }: {
  id: string; titulo: string; coluna: string; espelho: boolean; arquivado: boolean; children: ReactNode;
}) {
  const abrir = useAbrirCartao();
  const abrirMenu = useContext(AbrirMenuCartao);
  return <Link prefetch={false} href={`/quadro/cartao/${id}`} draggable={!arquivado}
    data-arrastar-cartao={arquivado ? undefined : id} data-coluna-origem={coluna} data-espelho={espelho || undefined}
    onContextMenu={evento => {
      if (arquivado) return;
      evento.preventDefault();
      abrirMenu({ id, titulo, coluna, espelho, x: evento.clientX, y: evento.clientY, gatilho: evento.currentTarget });
    }}
    onKeyDown={evento => {
      if (arquivado || (evento.key !== 'ContextMenu' && !(evento.shiftKey && evento.key === 'F10'))) return;
      evento.preventDefault();
      const caixa = evento.currentTarget.getBoundingClientRect();
      abrirMenu({ id, titulo, coluna, espelho, x: caixa.left, y: caixa.top, gatilho: evento.currentTarget });
    }}
    onClick={evento => {
      if (evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
      evento.preventDefault();
      abrir(id);
    }} className={`block rounded-lg border border-[var(--quadro-cartao-borda,var(--line))] bg-[var(--quadro-cartao,var(--surface))] px-3 py-3 shadow-[var(--quadro-cartao-sombra,0_0_#0000)] hover:border-info-line data-[soltar=acima]:shadow-[inset_0_3px_var(--color-info-ink)] data-[soltar=abaixo]:shadow-[inset_0_-3px_var(--color-info-ink)] ${arquivado ? '' : 'cursor-grab select-none active:cursor-grabbing'}`}>
    {children}
  </Link>;
}

export function CriarCartaoNoQuadro({ coluna, nome, campo }: { coluna: string; nome: string; campo: string }) {
  const abrir = useAbrirCartao();
  const [editando, setEditando] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const idFormulario = `criar-${coluna}`;
  return <div className="group/criar relative mt-1 shrink-0" onKeyDown={evento => {
    if (evento.key === 'Escape' && editando) {
      evento.preventDefault();
      setEditando(false);
      botao.current?.focus();
    }
  }}>
  <button ref={botao} type="button" aria-expanded={editando} aria-controls={editando ? idFormulario : undefined}
    aria-label={editando ? `Cancelar criação em ${nome}` : `Criar cartão em ${nome}`}
    onClick={() => setEditando(!editando)}
    className={`flex min-h-8 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-muted transition-opacity hover:bg-surface focus-visible:opacity-100 ${editando
      ? 'ml-auto' : 'w-full [@media(hover:hover)]:opacity-0 group-hover/criar:opacity-100'}`}>
    {editando ? <X size={15} aria-hidden="true" /> : <><Plus size={15} aria-hidden="true" /> Criar cartão</>}
  </button>
  {editando && <div id={idFormulario}>
  <FormularioQuadro operacao="criar" className="grid gap-2"
    aoSalvar={id => { if (id) { setEditando(false); abrir(id); } }}>
    <input type="hidden" name="coluna" value={coluna} />
    <input autoFocus name="título" required maxLength={160} aria-label={`Título do cartão em ${nome}`} placeholder="Título do novo cartão" className={campo} />
    <SalvarQuadro>Criar cartão</SalvarQuadro>
  </FormularioQuadro></div>}
  </div>;
}

export function AreaQuadro({ children }: { children: ReactNode }) {
  const arraste = useRef<Arraste | null>(null);
  const marcado = useRef<HTMLElement | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const borda = useRef(0);
  const rolagemVertical = useRef<{ lista: HTMLElement; passo: number } | null>(null);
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
    rolagemVertical.current = null;
    cancelAnimationFrame(quadroAnimacao.current);
    quadroAnimacao.current = 0;
  }

  function rolarBorda() {
    const vertical = rolagemVertical.current;
    if ((!borda.current && !vertical) || !arraste.current || !area.current) { quadroAnimacao.current = 0; return; }
    area.current.scrollLeft += borda.current;
    if (vertical) vertical.lista.scrollTop += vertical.passo;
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
    const lista = movendo.tipo === 'cartao' ? evento.target.closest<HTMLElement>('[data-lista-cartoes]') : null;
    const limitesLista = lista?.getBoundingClientRect();
    const passo = limitesLista && lista && lista.scrollHeight > lista.clientHeight
      ? evento.clientY < limitesLista.top + 22 ? -9 : evento.clientY > limitesLista.bottom - 22 ? 9 : 0 : 0;
    rolagemVertical.current = lista && passo ? { lista, passo } : null;
    if ((borda.current || passo) && !quadroAnimacao.current) quadroAnimacao.current = requestAnimationFrame(rolarBorda);
    if (marcado.current) delete marcado.current.dataset.soltar;
    marcado.current = null;
    if (!alvo || (movendo.tipo === 'coluna' && alvo.dataset.colunaQuadro === movendo.id)) return;
    if (movendo.tipo === 'cartao' && alvo.dataset.colunaQuadro === movendo.origem) {
      const referencia = evento.target.closest<HTMLElement>('[data-arrastar-cartao]');
      if (!referencia || referencia.dataset.arrastarCartao === movendo.id) return;
      const limites = referencia.getBoundingClientRect();
      evento.preventDefault();
      evento.dataTransfer.dropEffect = 'move';
      referencia.dataset.soltar = evento.clientY < limites.top + limites.height / 2 ? 'acima' : 'abaixo';
      marcado.current = referencia;
      return;
    }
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
    const referencia = evento.target instanceof Element ? evento.target.closest<HTMLElement>('[data-arrastar-cartao]') : null;
    const limitesCartao = referencia?.getBoundingClientRect();
    limpar();
    if (!movendo || !destino || (movendo.tipo === 'coluna' && destino === movendo.id)) return;
    evento.preventDefault();
    if (movendo.tipo === 'cartao') {
      if (destino === movendo.origem) {
        const vizinho = referencia?.dataset.arrastarCartao;
        if (vizinho && vizinho !== movendo.id && limitesCartao) {
          void enviar('reordenarCartao', { cartao: movendo.id, coluna: destino, referencia: vizinho,
            lado: evento.clientY < limitesCartao.top + limitesCartao.height / 2 ? 'antes' : 'depois' });
        }
        return;
      }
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
        rolagemVertical.current = null;
      }}
      onPointerDown={iniciarPan} onPointerMove={moverPan}
      onPointerUp={encerrarPan} onPointerCancel={encerrarPan} onLostPointerCapture={encerrarPan}
      onKeyDown={evento => {
        if (!(evento.target instanceof HTMLElement)) return;
        const { arrastarCartao, colunaOrigem } = evento.target.dataset;
        if (arrastarCartao && colunaOrigem && evento.altKey && (evento.key === 'ArrowUp' || evento.key === 'ArrowDown')) {
          const subindo = evento.key === 'ArrowUp';
          const item = evento.target.closest('li');
          const vizinho = (subindo ? item?.previousElementSibling : item?.nextElementSibling)
            ?.querySelector<HTMLElement>('[data-arrastar-cartao]')?.dataset.arrastarCartao;
          if (!vizinho) return;
          evento.preventDefault();
          void enviar('reordenarCartao', { cartao: arrastarCartao, coluna: colunaOrigem, referencia: vizinho, lado: subindo ? 'antes' : 'depois' });
          return;
        }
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
