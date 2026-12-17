'use client';

import { useFormStatus } from 'react-dom';
import { Check, LoaderCircle, Trash2, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { dataEntregaQuadro } from '@/lib/quadro';
import BuscaOpcoesQuadro from './BuscaOpcoesQuadro';

export function DesmarcarConclusaoQuadro() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-label="Desmarcar conclusão" title="Desmarcar conclusão"
    className="absolute right-0 top-0 grid size-6 place-items-center rounded-md hover:bg-surface-muted disabled:opacity-50">
    <X size={13} aria-hidden="true" />
  </button>;
}

export function SelecionarEntregaQuadro({ atual, campo }: { atual: string; campo: string }) {
  const { pending } = useFormStatus();
  const entrada = useRef<HTMLInputElement>(null);
  const [erroPrazo, setErroPrazo] = useState('');

  function salvar(valor: string) {
    if (!entrada.current || pending || valor === atual) return;
    entrada.current.value = valor;
    entrada.current.form?.requestSubmit();
  }

  function aplicarPrazo(valor: string) {
    const texto = valor.trim();
    if (!texto) return;
    const dias = Number(texto);
    const hoje = Date.parse(dataEntregaQuadro.format(new Date()) + 'T00:00:00Z');
    const dia = hoje + dias * 86_400_000;
    if (!/^\d+$/.test(texto) || !Number.isSafeInteger(dias) || dia > Date.UTC(9999, 11, 31)) {
      setErroPrazo('Informe uma quantidade válida de dias corridos.');
      return;
    }
    setErroPrazo('');
    salvar(new Date(dia).toISOString().slice(0, 10));
  }

  return <fieldset disabled={pending} aria-busy={pending} className="min-w-0 space-y-2">
    <input type="hidden" name="entrega" defaultValue={atual} ref={entrada} />
    <div className="flex flex-wrap items-end gap-2 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <input type="date" aria-label="Data de entrega" max="9999-12-31" className={`${campo} flex-[2_1_9rem]`}
        defaultValue={atual} onChange={evento => {
          if (evento.currentTarget.validity.valid) salvar(evento.currentTarget.value);
        }} />
      <label className="grid min-w-0 flex-[1_1_6rem] gap-1 text-xs text-muted">Dias corridos
        <input inputMode="numeric" placeholder="Ex. 5" className={campo}
          onChange={() => setErroPrazo('')} onBlur={evento => aplicarPrazo(evento.currentTarget.value)}
          onKeyDown={evento => {
            if (evento.key !== 'Enter') return;
            evento.preventDefault();
            aplicarPrazo(evento.currentTarget.value);
          }} />
      </label>
    </div>
    {pending && <p role="status" className="text-xs text-muted">Salvando data…</p>}
    {erroPrazo && <p role="alert" className="text-xs text-danger-ink">{erroPrazo}</p>}
  </fieldset>;
}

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

export function CriarEspelhoQuadro({ opcoes }: { opcoes: { id: string; nome: string }[] }) {
  const { pending } = useFormStatus();
  const [aberto, setAberto] = useState(false);
  const destino = useRef<HTMLInputElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const painel = useId();

  return <div className="space-y-2">
    <input ref={destino} type="hidden" name="coluna" />
    <button ref={botao} type="button" disabled={pending} aria-expanded={aberto} aria-controls={aberto ? painel : undefined}
      onClick={() => setAberto(atual => !atual)}
      className="min-h-9 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-secondary hover:bg-surface-muted disabled:opacity-60">
      {pending ? 'Criando espelho…' : 'Criar espelho'}
    </button>
    {aberto && <div id={painel}>
      <BuscaOpcoesQuadro rotulo="Coluna do novo espelho" autoFocus>
        {corresponde => {
          const resultados = opcoes.filter(coluna => corresponde(coluna.nome));
          return resultados.length ? resultados.map(coluna => <button key={coluna.id} type="button"
            className="block w-full rounded-md px-2 py-2 text-left text-sm hover:bg-surface-muted"
            onClick={() => {
              if (!destino.current) return;
              destino.current.value = coluna.id;
              destino.current.form?.requestSubmit();
              setAberto(false);
              botao.current?.focus();
            }}>{coluna.nome}</button>) : <p className="px-2 py-1 text-sm text-muted">Nenhuma coluna encontrada.</p>;
        }}
      </BuscaOpcoesQuadro>
    </div>}
  </div>;
}
