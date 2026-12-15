'use client';

import { useFormStatus } from 'react-dom';
import { LoaderCircle, Trash2 } from 'lucide-react';

export function MarcarItemQuadro({ titulo, concluido, somenteLeitura = false }: {
  titulo: string; concluido: boolean; somenteLeitura?: boolean;
}) {
  const { pending, data } = useFormStatus();
  const marcada = pending && data ? data.get('concluido') === '1' : concluido;
  return <label className="flex min-w-0 flex-1 items-center gap-3 text-sm has-[:enabled]:cursor-pointer">
    <input type="checkbox" checked={marcada} disabled={pending || somenteLeitura}
      className="size-5 shrink-0 cursor-pointer accent-teal-500 disabled:cursor-default sm:size-6"
      onChange={evento => evento.currentTarget.form?.requestSubmit()} />
    <span className={`min-w-0 break-words ${marcada ? 'text-muted line-through' : ''}`}>{titulo}</span>
  </label>;
}

export function LixeiraQuadro({ rotulo }: { rotulo: string }) {
  const { pending } = useFormStatus();
  const Icone = pending ? LoaderCircle : Trash2;
  return <button type="submit" disabled={pending} aria-label={rotulo} title={rotulo}
    className="grid size-9 place-items-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger-ink disabled:opacity-60">
    <Icone size={16} aria-hidden="true" className={pending ? 'animate-spin' : undefined} />
  </button>;
}

export function SelecionarColunaQuadro({ atual, opcoes, className }: {
  atual: string; opcoes: { id: string; nome: string }[]; className: string;
}) {
  const { pending, data } = useFormStatus();
  const destino = data?.get('coluna');
  return <select name="coluna" aria-label="Coluna do cartão original" aria-busy={pending} disabled={pending}
    value={typeof destino === 'string' ? destino : atual} className={className}
    onChange={evento => evento.currentTarget.form?.requestSubmit()}>
    {opcoes.map(coluna => <option key={coluna.id} value={coluna.id}>{coluna.nome}</option>)}
  </select>;
}
