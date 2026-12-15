'use client';

import { GripVertical } from 'lucide-react';
import { useRef, useState, useTransition, type PointerEvent, type ReactNode } from 'react';
import { atualizarQuadro } from './actions';

type Linha = { id: string; titulo: string; conteudo: ReactNode };
type Posicao = { referencia: string; lado: 'antes' | 'depois' };

export default function OrdemChecklist({ cartao, linhas, somenteLeitura }: { cartao: string; linhas: Linha[]; somenteLeitura: boolean }) {
  const lista = useRef<HTMLUListElement>(null);
  const gesto = useRef<{ id: string; ponteiro: number; y: number } | null>(null);
  const [destino, setDestino] = useState<Posicao | null>(null);
  const [erro, setErro] = useState('');
  const [salvando, iniciar] = useTransition();

  function alvo(evento: PointerEvent<HTMLButtonElement>, item: string): Posicao | null {
    const linha = document.elementFromPoint(evento.clientX, evento.clientY)?.closest<HTMLElement>('[data-item-checklist]');
    const referencia = linha?.dataset.itemChecklist;
    if (!linha || !referencia || referencia === item || linha.parentElement !== lista.current) return null;
    const caixa = linha.getBoundingClientRect();
    return { referencia, lado: evento.clientY < caixa.top + caixa.height / 2 ? 'antes' : 'depois' };
  }

  function cancelar() {
    gesto.current = null;
    setDestino(null);
  }

  function mover(item: string, posicao: Posicao) {
    if (salvando) return;
    setErro('');
    const dados = new FormData();
    for (const [nome, valor] of Object.entries({ operacao: 'ordenarChecklist', cartao, item, ...posicao })) dados.set(nome, valor);
    iniciar(async () => {
      try {
        const resultado = await atualizarQuadro({}, dados);
        if (resultado.erro) setErro(resultado.erro);
      } catch {
        setErro('Não foi possível reordenar o checklist. Tente novamente.');
      }
    });
  }

  return <>
    <ul ref={lista} aria-label="Itens do checklist" aria-busy={salvando} className="divide-y divide-line">
      {linhas.map((linha, indice) => <li key={linha.id} data-item-checklist={linha.id}
        className={`flex items-center gap-2 py-2 ${destino?.referencia !== linha.id ? '' : destino.lado === 'antes'
          ? 'shadow-[inset_0_2px_var(--info-ink)]' : 'shadow-[inset_0_-2px_var(--info-ink)]'}`}>
        {!somenteLeitura && linhas.length > 1 && <button type="button" aria-label={`Reordenar ${linha.titulo}`}
          title="Arraste ou use as setas para reordenar" aria-disabled={salvando}
          style={{ touchAction: 'none' }}
          className="grid size-8 shrink-0 cursor-grab select-none place-items-center rounded text-muted hover:bg-surface-muted active:cursor-grabbing"
          onPointerDown={evento => {
            if (salvando || !evento.isPrimary || evento.button !== 0) return;
            gesto.current = { id: linha.id, ponteiro: evento.pointerId, y: evento.clientY };
            evento.currentTarget.setPointerCapture(evento.pointerId);
          }} onPointerMove={evento => {
            const atual = gesto.current;
            if (atual?.ponteiro === evento.pointerId && Math.abs(evento.clientY - atual.y) >= 5) setDestino(alvo(evento, atual.id));
          }} onPointerUp={evento => {
            const atual = gesto.current;
            if (atual?.ponteiro !== evento.pointerId) return;
            const posicao = Math.abs(evento.clientY - atual.y) >= 5 ? alvo(evento, atual.id) : null;
            cancelar();
            if (posicao) mover(atual.id, posicao);
          }} onPointerCancel={cancelar} onLostPointerCapture={cancelar}
          onKeyDown={evento => {
            if (evento.key === 'Escape') cancelar();
            if (evento.key !== 'ArrowUp' && evento.key !== 'ArrowDown') return;
            evento.preventDefault();
            const subindo = evento.key === 'ArrowUp';
            const vizinho = linhas[indice + (subindo ? -1 : 1)];
            if (vizinho) mover(linha.id, { referencia: vizinho.id, lado: subindo ? 'antes' : 'depois' });
          }}><GripVertical size={16} aria-hidden="true" /></button>}
        <div className="flex min-w-0 flex-1 items-center gap-2">{linha.conteudo}</div>
      </li>)}
    </ul>
    {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
  </>;
}
