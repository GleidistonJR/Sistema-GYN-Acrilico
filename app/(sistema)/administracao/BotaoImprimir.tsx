'use client';

import { Printer } from "lucide-react";
import { useEffect } from 'react';

function ajustarFolhas() {
  for (const folha of document.querySelectorAll<HTMLElement>('.folha-ponto')) {
    folha.classList.add('medindo-folha-ponto');
    const altura = folha.getBoundingClientRect().height;
    folha.classList.remove('medindo-folha-ponto');
    // Reserve space for print rounding across table rows and borders.
    folha.style.setProperty('--escala-ponto', String(Math.min(1, (266 * 96 / 25.4) / altura)));
  }
}

export default function BotaoImprimir({ rotulo = 'Imprimir Relatório', desabilitado = false }: { rotulo?: string; desabilitado?: boolean }) {
  useEffect(() => {
    window.addEventListener('beforeprint', ajustarFolhas);
    return () => window.removeEventListener('beforeprint', ajustarFolhas);
  }, []);
  return (
    <button type="button" disabled={desabilitado}
      onClick={() => { ajustarFolhas(); window.print(); }}
      className="flex items-center gap-2 bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm px-4 py-2 rounded-lg shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Printer size={16} aria-hidden="true" /> {rotulo}
    </button>
  );
}
