'use client';

import { useEffect, useRef, useState, useId, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { excluirCartaoQuadro } from './actions';

const acaoPedido = 'inline-flex items-center gap-1.5 rounded border border-current/25 px-2 py-1.5 text-xs font-semibold hover:underline disabled:opacity-50';

export function ConfirmarExclusao({ id, titulo, fechar, aoExcluir }: { id: string; titulo: string; fechar: () => void; aoExcluir: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const rotulo = useId();
  const emCurso = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);

  async function confirmar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (emCurso.current) return;
    const formulario = evento.currentTarget;
    const senha = new FormData(formulario).get('senha');
    formulario.reset();
    if (typeof senha !== 'string' || !senha) return;
    emCurso.current = true;
    setOcupado(true);
    setErro('');
    try {
      const resposta = await excluirCartaoQuadro(id, senha);
      if (resposta.erro) { setErro(resposta.erro); return; }
      aoExcluir();
    } catch {
      setErro('Não foi possível confirmar a exclusão.');
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  }

  return <dialog ref={modal} aria-labelledby={rotulo}
    onCancel={evento => { evento.preventDefault(); if (!emCurso.current) fechar(); }}
    className="m-auto w-[calc(100%-1.5rem)] max-w-sm rounded-xl border border-line bg-surface p-5 text-foreground shadow-xl backdrop:bg-black/60">
    <form onSubmit={confirmar} className="space-y-3">
      <h2 id={rotulo} className="font-bold">Confirmar exclusão</h2>
      <p className="wrap-anywhere text-sm text-muted">O cartão <strong>{titulo}</strong> será removido do quadro e do histórico dos contatos vinculados.</p>
      <label className="grid gap-1 text-sm">
        Sua senha
        <input autoFocus name="senha" type="password" autoComplete="current-password" required maxLength={256} disabled={ocupado}
          className="rounded-lg border border-line bg-surface-soft px-3 py-2" />
      </label>
      {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={fechar} disabled={ocupado} className={acaoPedido}>Cancelar</button>
        <button type="submit" disabled={ocupado} className={`${acaoPedido} bg-danger-soft text-danger-ink`}>
          {ocupado ? 'Confirmando…' : 'Excluir cartão'}
        </button>
      </div>
    </form>
  </dialog>;
}

export default function ExcluirCartao({ id, titulo, incorporado }: { id: string; titulo: string; incorporado: boolean }) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  return <>
    <button type="button" title="Excluir cartão" aria-label="Excluir cartão" onClick={() => setConfirmando(true)}
      className="grid size-9 shrink-0 place-items-center rounded-lg border border-line text-danger-ink hover:bg-danger-soft">
      <Trash2 size={17} aria-hidden="true" />
    </button>
    {confirmando && <ConfirmarExclusao id={id} titulo={titulo} fechar={() => setConfirmando(false)} aoExcluir={() => {
      if (incorporado && window.parent !== window) {
        window.parent.postMessage({ tipo: 'gyn:cartao-excluido' }, window.location.origin);
        return;
      }
      router.replace('/quadro');
    }} />}
  </>;
}
