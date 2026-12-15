'use client';

import { useFormStatus } from 'react-dom';
import { Check, LoaderCircle, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import BuscaOpcoesQuadro from './BuscaOpcoesQuadro';

export function MarcarItemQuadro({ titulo, grupo, concluido, somenteLeitura = false }: {
  titulo: string; grupo?: string | null; concluido: boolean; somenteLeitura?: boolean;
}) {
  const { pending, data } = useFormStatus();
  const marcada = pending && data ? data.get('concluido') === '1' : concluido;
  return <label className="flex min-w-0 flex-1 items-center gap-3 text-sm has-[:enabled]:cursor-pointer">
    <input type="checkbox" checked={marcada} disabled={pending || somenteLeitura}
      className="size-5 shrink-0 cursor-pointer accent-teal-500 disabled:cursor-default sm:size-6"
      onChange={evento => evento.currentTarget.form?.requestSubmit()} />
    <span className="min-w-0 break-words">
      <span className={marcada ? 'text-muted line-through' : undefined}>{titulo}</span>
      {grupo && <span className="block text-xs text-muted">{grupo}</span>}
    </span>
  </label>;
}

export function LixeiraQuadro({ rotulo, confirmar }: { rotulo: string; confirmar?: string }) {
  const { pending } = useFormStatus();
  const Icone = pending ? LoaderCircle : Trash2;
  return <button type="submit" disabled={pending} aria-label={rotulo} title={rotulo}
    onClick={confirmar ? evento => { if (!window.confirm(confirmar)) evento.preventDefault(); } : undefined}
    className="grid size-9 place-items-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger-ink disabled:opacity-60">
    <Icone size={16} aria-hidden="true" className={pending ? 'animate-spin' : undefined} />
  </button>;
}

export function SelecionarColunaQuadro({ atual, opcoes }: {
  atual: string; opcoes: { id: string; nome: string }[];
}) {
  const { pending, data } = useFormStatus();
  const campo = useRef<HTMLInputElement>(null);
  const destino = data?.get('coluna');
  const selecionada = typeof destino === 'string' ? destino : atual;
  return <div aria-busy={pending}>
    <input ref={campo} type="hidden" name="coluna" defaultValue={atual} />
    <BuscaOpcoesQuadro rotulo="Pesquisar coluna do cartão"
      resumo={opcoes.find(coluna => coluna.id === selecionada)?.nome} desativado={pending}>
      {(corresponde, fechar) => {
        const resultados = opcoes.filter(coluna => corresponde(coluna.nome));
        return resultados.length ? resultados.map(coluna => <button key={coluna.id} type="button"
          aria-current={coluna.id === atual ? 'true' : undefined}
          className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-surface-muted"
          onClick={() => {
            const entrada = campo.current;
            if (entrada && coluna.id !== atual) {
              entrada.value = coluna.id;
              entrada.form?.requestSubmit();
            }
            fechar();
          }}>
          {coluna.nome}{coluna.id === atual && <Check size={15} className="text-info-ink" aria-hidden="true" />}
        </button>) : <p className="px-2 py-1 text-sm text-muted">Nenhuma coluna encontrada.</p>;
      }}
    </BuscaOpcoesQuadro>
  </div>;
}
