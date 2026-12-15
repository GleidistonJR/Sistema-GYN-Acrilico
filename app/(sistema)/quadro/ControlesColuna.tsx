'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import { PanelLeftClose, PanelLeftOpen, Plus, X } from 'lucide-react';
import { atualizarQuadro } from './actions';
import { FormularioQuadro, SalvarQuadro } from './FormularioQuadro';

export function ColunaRecolhivel({ id, nome, quantidade, arquivo, children }: {
  id: string; nome: string; quantidade: number; arquivo: boolean; children: ReactNode;
}) {
  const [recolhida, setRecolhida] = useState(false);
  const rotulo = `${recolhida ? 'Expandir' : 'Minimizar'} coluna ${nome}`;
  const Icone = recolhida ? PanelLeftOpen : PanelLeftClose;
  return <section className={`flex max-h-full shrink-0 flex-col rounded-2xl border border-line bg-surface-muted ${arquivo ? 'mr-3' : ''} ${recolhida ? 'w-12' : 'w-[min(19rem,83vw)]'}`}>
    <header className={`flex shrink-0 gap-2 ${recolhida ? 'flex-col items-center px-1 py-2' : 'items-center justify-between px-3 py-2'}`}>
      <button type="button" aria-label={rotulo} title={rotulo} aria-expanded={!recolhida} aria-controls={`conteudo-${id}`}
        onClick={() => setRecolhida(atual => !atual)}
        className={`grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-surface hover:text-foreground ${recolhida ? '' : 'order-last'}`}>
        <Icone size={17} aria-hidden="true" />
      </button>
      {recolhida ? <h2 title={nome} className="max-h-52 overflow-hidden text-sm font-semibold [writing-mode:vertical-rl]">{nome}</h2>
        : arquivo ? <h2 className="min-w-0 flex-1 break-words font-bold">{nome}</h2> : <NomeColuna id={id} nome={nome} />}
      <span className="text-xs text-muted">{quantidade}</span>
    </header>
    <div id={`conteudo-${id}`} className={recolhida ? 'hidden' : 'flex min-h-0 flex-col px-3 pb-3'}>
      {children}
    </div>
  </section>;
}

export function InserirColuna({ antes, vazio }: { antes?: string; vazio?: boolean }) {
  const [aberto, abrir] = useState(false);
  if (aberto) return <div className="w-56 shrink-0 rounded-xl border border-line bg-surface p-3">
    <div className="mb-2 flex items-center justify-between gap-2">
      <span className="text-sm font-semibold">Nova coluna</span>
      <button type="button" aria-label="Cancelar nova coluna" onClick={() => abrir(false)}><X size={16} /></button>
    </div>
    <FormularioQuadro operacao="coluna" className="grid gap-2" aoSalvar={() => abrir(false)}>
      {antes && <input type="hidden" name="antes" value={antes} />}
      <input name="nome" autoFocus required maxLength={80} aria-label="Nome da nova coluna"
        className="min-w-0 rounded-lg border border-line bg-surface-soft px-2 py-1.5 text-sm" />
      <SalvarQuadro>Adicionar coluna</SalvarQuadro>
    </FormularioQuadro>
  </div>;
  return <div className={`group flex shrink-0 self-stretch justify-center pt-3 ${vazio ? 'w-auto' : 'w-9'}`}>
    <button type="button" aria-label="Inserir coluna" onClick={() => abrir(true)}
      className={`grid h-8 w-8 place-items-center rounded-full border border-line bg-surface text-info-ink hover:border-info-line focus-visible:opacity-100 ${vazio ? '' : 'opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100'}`}>
      <Plus size={16} aria-hidden="true" />
    </button>
  </div>;
}

export function NomeColuna({ id, nome }: { id: string; nome: string }) {
  const [edicao, setEdicao] = useState<string>();
  const [erro, setErro] = useState('');
  const [ocupado, transicao] = useTransition();
  const cancelado = useRef(false);
  function abrir() {
    cancelado.current = false;
    setErro('');
    setEdicao(nome);
  }
  function salvar(valor: string) {
    setEdicao(undefined);
    if (cancelado.current || !valor.trim() || valor.trim() === nome) return;
    const form = new FormData();
    form.set('operacao', 'coluna');
    form.set('coluna', id);
    form.set('nome', valor);
    transicao(async () => {
      const resultado = await atualizarQuadro({}, form);
      setErro(resultado.erro ?? '');
    });
  }
  return <div className="min-w-0 flex-1">
    <h2 className="break-words font-bold">
      {edicao === undefined ? <button type="button" title="Dê dois cliques para renomear"
        className="cursor-text text-left" disabled={ocupado} onDoubleClick={abrir}
        onClick={evento => { if (evento.detail === 0 || matchMedia('(pointer: coarse)').matches) abrir(); }}>{nome}</button>
        : <input aria-label="Renomear coluna" autoFocus maxLength={80} value={edicao}
          onChange={evento => setEdicao(evento.target.value)} onBlur={evento => salvar(evento.currentTarget.value)}
          onKeyDown={evento => {
            if (evento.key === 'Enter' || evento.key === 'Escape') {
              evento.preventDefault();
              cancelado.current = evento.key === 'Escape';
              evento.currentTarget.blur();
            }
          }}
          className="w-full rounded border border-info-line bg-surface px-1.5 py-0.5 text-sm" />}
    </h2>
    {erro && <p role="alert" className="mt-1 text-xs text-danger-ink">{erro}</p>}
  </div>;
}
