'use client';

import { useRef, type MouseEvent, type PointerEvent } from 'react';

export function useCliqueForaModal<T extends HTMLElement>(fechar: (elemento: T) => void) {
  const inicio = useRef<{ x: number; y: number } | null>(null);

  return {
    onPointerDown(evento: PointerEvent<T>) {
      inicio.current = evento.isPrimary && evento.button === 0 && evento.target === evento.currentTarget
        ? { x: evento.clientX, y: evento.clientY } : null;
    },
    onPointerCancel() {
      inicio.current = null;
    },
    onClick(evento: MouseEvent<T>) {
      const ponto = inicio.current;
      inicio.current = null;
      if (ponto && evento.target === evento.currentTarget
        && Math.hypot(evento.clientX - ponto.x, evento.clientY - ponto.y) <= 8) fechar(evento.currentTarget);
    },
  };
}
