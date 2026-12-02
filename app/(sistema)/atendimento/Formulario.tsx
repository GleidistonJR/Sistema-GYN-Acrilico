'use client';

import { useActionState, useEffect, type ReactNode } from 'react';
import { alterarAtendimento } from './actions';

export default function Formulario({ acao, clienteId, children, botao, aoSalvar, aoCancelar }: {
  acao: string; clienteId?: string; children?: ReactNode; botao: string;
  aoSalvar?: (resultado: Awaited<ReturnType<typeof alterarAtendimento>>) => void;
  aoCancelar?: () => void;
}) {
  const [estado, action, pendente] = useActionState(alterarAtendimento, { sucesso: false, mensagem: '' });
  useEffect(() => {
    if (!estado.sucesso) return;
    if (aoSalvar) aoSalvar(estado);
    else window.dispatchEvent(new Event('atendimento:atualizar'));
  }, [estado, aoSalvar]);
  return <form action={action} className="space-y-3">
    <input type="hidden" name="acao" value={acao} />
    {clienteId && <input type="hidden" name="clienteId" value={clienteId} />}
    <fieldset disabled={pendente} className="space-y-3 disabled:opacity-60">
      {children}
      <div className="flex flex-wrap gap-2">
        <button className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover" type="submit">{pendente ? 'Salvando…' : botao}</button>
        {aoCancelar && <button type="button" onClick={aoCancelar} className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-surface-muted">Cancelar</button>}
      </div>
    </fieldset>
    {estado.mensagem && <p role="status" className={`text-sm ${estado.sucesso ? 'text-success-ink' : 'text-danger-ink'}`}>{estado.mensagem}</p>}
  </form>;
}
