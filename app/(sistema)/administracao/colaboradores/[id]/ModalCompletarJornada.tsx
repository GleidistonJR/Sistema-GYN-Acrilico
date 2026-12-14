'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { completarJornada } from '../actions';

export default function ModalCompletarJornada({ colaboradorId, dia, registrados, fechar }: {
  colaboradorId: number; dia: string; registrados: string[]; fechar: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (salvando) return;
    const horarios = new FormData(evento.currentTarget).getAll('hora').map(String);
    setSalvando(true);
    setErro('');
    try {
      const resultado = await completarJornada(colaboradorId, dia, horarios);
      if (resultado.sucesso) fechar();
      else setErro(resultado.erro ?? 'Não foi possível salvar as marcações.');
    } catch {
      setErro('Não foi possível salvar as marcações.');
    } finally {
      setSalvando(false);
    }
  }

  return <dialog ref={modal} aria-labelledby="titulo-completar-jornada"
    onCancel={evento => { evento.preventDefault(); if (!salvando) fechar(); }}
    className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/60">
    <form onSubmit={salvar} className="space-y-4 p-5">
      <header>
        <h2 id="titulo-completar-jornada" className="text-lg font-bold">Completar jornada</h2>
        <p className="text-sm text-muted">{dia.split('-').reverse().join('/')}</p>
      </header>
      <p className="text-sm text-muted">Informe os horários reais das batidas faltantes.</p>
      {registrados.length > 0 && <p className="text-sm">Já registrados <strong>{registrados.join(' · ')}</strong></p>}
      <div className="grid grid-cols-2 gap-3">
        {Array.from({ length: 4 - registrados.length }, (_, indice) => <label key={indice} className="grid gap-1 text-sm">
          {registrados.length ? `Marcação faltante ${indice + 1}` : ['Entrada', 'Saída para intervalo', 'Retorno', 'Saída'][indice]}
          <input type="time" name="hora" required disabled={salvando} className="min-w-0 rounded border border-line bg-surface-soft p-2" />
        </label>)}
      </div>
      {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
      <footer className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={fechar} disabled={salvando} className="rounded-lg border border-line px-3 py-2 text-sm">Cancelar</button>
        <button type="submit" disabled={salvando} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {salvando ? 'Salvando…' : 'Salvar marcações'}
        </button>
      </footer>
    </form>
  </dialog>;
}
