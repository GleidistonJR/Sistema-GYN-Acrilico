'use client';

import { useActionState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { atualizarQuadro } from './actions';

export function FormularioQuadro({ operacao, cartao, children, className, aoSalvar }: {
  operacao: string; cartao?: string; children: ReactNode; className?: string; aoSalvar?: (cartaoCriado?: string) => void;
}) {
  const [estado, enviar] = useActionState(async (anterior: { erro?: string }, form: FormData) => {
    const resultado = await atualizarQuadro(anterior, form);
    if (!resultado.erro) aoSalvar?.(resultado.cartaoCriado);
    return resultado;
  }, {});
  return <form action={enviar} className={className}>
    <input type="hidden" name="operacao" value={operacao} />
    {cartao && <input type="hidden" name="cartao" value={cartao} />}
    {children}
    {estado.erro && <p role="alert" className="mt-1 text-xs text-danger-ink">{estado.erro}</p>}
  </form>;
}

export function SalvarQuadro({ children, destaque = false }: { children: ReactNode; destaque?: boolean }) {
  const { pending } = useFormStatus();
  return <button disabled={pending} type="submit" className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold disabled:opacity-60 ${destaque
    ? 'border-primary bg-primary text-white hover:bg-primary-hover'
    : 'border-line bg-surface text-secondary hover:bg-surface-muted'}`}>
    {pending ? 'Salvando…' : children}
  </button>;
}
