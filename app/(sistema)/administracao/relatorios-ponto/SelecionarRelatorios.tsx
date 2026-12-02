'use client';

import { Fragment, useState, type ReactNode } from 'react';
import BotaoImprimir from '../BotaoImprimir';

type Relatorio = { id: number; nome: string; cargo: string; folha: ReactNode };

export default function SelecionarRelatorios({ relatorios, filtro }: { relatorios: Relatorio[]; filtro: ReactNode }) {
  const [marcados, setMarcados] = useState<Set<number>>(() => new Set());
  const todos = relatorios.length > 0 && relatorios.every(({ id }) => marcados.has(id));
  const selecionados = relatorios.filter(({ id }) => marcados.has(id));

  return <>
    <section className="mx-auto w-full max-w-4xl space-y-5 p-5 sm:px-8 print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        {filtro}
        {relatorios.length > 0 && <BotaoImprimir rotulo="Imprimir selecionados" desabilitado={!selecionados.length} />}
      </div>
      {relatorios.length ? <>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <label className="flex cursor-pointer items-center gap-2 font-semibold">
            <input type="checkbox" checked={todos} onChange={event =>
              setMarcados(new Set(event.target.checked ? relatorios.map(({ id }) => id) : []))} />
            Selecionar todos
          </label>
          <span aria-live="polite" className="text-muted">{selecionados.length} de {relatorios.length} selecionados</span>
        </div>
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {relatorios.map(({ id, nome, cargo }) => <li key={id}>
            <label className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-2 text-sm hover:bg-surface-muted">
              <input type="checkbox" checked={marcados.has(id)} onChange={event => {
                const marcado = event.target.checked;
                setMarcados(atuais => {
                  const novos = new Set(atuais);
                  if (marcado) novos.add(id);
                  else novos.delete(id);
                  return novos;
                });
              }} />
              <span className="flex-1">{nome}</span><span className="text-muted">{cargo}</span>
            </label>
          </li>)}
        </ul>
      </> : <p className="text-sm text-muted">Nenhum colaborador para imprimir neste período.</p>}
    </section>
    {selecionados.map(({ id, folha }) => <Fragment key={id}>{folha}</Fragment>)}
  </>;
}
