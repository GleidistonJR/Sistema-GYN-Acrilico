'use client';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import { Check, Ellipsis, GripVertical, PanelLeftClose, PanelLeftOpen, Trash2, X } from 'lucide-react';
import { atualizarQuadro, lembrarColunaRecolhida, ordenarColunaQuadro } from './actions';
import { FormularioQuadro, SalvarQuadro } from './FormularioQuadro';
import { ordensColunaQuadro, type OrdemColunaQuadro } from '@/lib/quadro';

export function ColunaRecolhivel({ id, nome, ordem, quantidade, arquivo, administrador, recolhidaInicial, children }: {
  id: string; nome: string; ordem: OrdemColunaQuadro; quantidade: number; arquivo: boolean; administrador: boolean;
  recolhidaInicial: boolean; children: ReactNode;
}) {
  const [recolhida, setRecolhida] = useState(recolhidaInicial);
  const [ocupado, transicao] = useTransition();
  const [erro, setErro] = useState('');
  const rotulo = `${recolhida ? 'Expandir' : 'Minimizar'} coluna ${nome}`;
  const Icone = recolhida ? PanelLeftOpen : PanelLeftClose;
  return <section data-coluna-quadro={id} className={`flex max-h-full shrink-0 flex-col rounded-2xl border border-[var(--quadro-coluna-borda,var(--line))] bg-[var(--quadro-coluna,var(--surface-muted))] shadow-[var(--quadro-coluna-sombra,0_0_#0000)] data-[soltar=cartao]:border-info-ink data-[soltar=antes]:shadow-[-4px_0_var(--color-info-ink)] data-[soltar=depois]:shadow-[4px_0_var(--color-info-ink)] ${arquivo ? 'mr-3' : ''} ${recolhida ? 'w-12' : 'w-[min(19rem,83vw)]'}`}>
    <header className={`flex shrink-0 gap-2 ${recolhida ? 'flex-col items-center px-1 py-2' : 'items-center justify-between px-3 py-2'}`}>
      {administrador && !arquivo && !recolhida && <button type="button" draggable data-arrastar-coluna={id}
        aria-label={`Reordenar coluna ${nome}`} title="Arraste ou use as setas para reordenar"
        className="grid size-7 shrink-0 cursor-grab place-items-center rounded text-muted hover:bg-surface hover:text-foreground active:cursor-grabbing">
        <GripVertical size={16} aria-hidden="true" />
      </button>}
      <button type="button" aria-label={rotulo} title={rotulo} aria-expanded={!recolhida} aria-controls={`conteudo-${id}`}
        aria-disabled={ocupado} onClick={() => {
          if (ocupado) return;
          const proximo = !recolhida;
          setRecolhida(proximo);
          setErro('');
          transicao(async () => {
            try {
              const resultado = await lembrarColunaRecolhida(id, proximo);
              if (resultado.erro) setErro(resultado.erro);
            } catch { setErro('Não foi possível guardar a preferência da coluna.'); }
          });
        }}
        className={`grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-surface hover:text-foreground ${recolhida ? '' : 'order-last'}`}>
        <Icone size={17} aria-hidden="true" />
      </button>
      {recolhida ? <h2 title={nome} className="max-h-52 overflow-hidden text-sm font-semibold [writing-mode:vertical-rl]">{nome}</h2>
        : arquivo || !administrador ? <h2 className="min-w-0 flex-1 break-words font-bold">{nome}</h2> : <NomeColuna id={id} nome={nome} />}
      <span className="text-xs text-muted">{quantidade}</span>
      {!recolhida && <OrdenarColuna id={id} nome={nome} ordem={ordem} podeExcluir={administrador && !arquivo} />}
    </header>
    {erro && <p role="alert" className="px-1 pb-1 break-words text-xs text-danger-ink">{erro}</p>}
    <div id={`conteudo-${id}`} className={recolhida ? 'hidden' : 'flex min-h-0 flex-col px-3 pb-3'}>
      {children}
    </div>
  </section>;
}

function OrdenarColuna({ id, nome, ordem, podeExcluir }: { id: string; nome: string; ordem: OrdemColunaQuadro; podeExcluir: boolean }) {
  const menu = useRef<HTMLDivElement>(null);
  const gatilho = useRef<HTMLButtonElement>(null);
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState('');
  const menuId = `ordem-${id}`;
  const rotuloMenu = podeExcluir ? 'Opções da coluna' : 'Ordenar cartões';
  return <div className="order-last shrink-0">
    <button ref={gatilho} type="button" popoverTarget={menuId} aria-label={`${rotuloMenu}: ${nome}`} title={rotuloMenu}
      className="grid size-8 place-items-center rounded-md text-muted hover:bg-surface hover:text-foreground"
      onClick={evento => {
        if (!menu.current) return;
        const alvo = evento.currentTarget.getBoundingClientRect();
        const largura = Math.min(316, window.innerWidth - 16);
        const abaixo = window.innerHeight - alvo.bottom - 12;
        const acima = alvo.top - 12;
        const abrirAcima = abaixo < 230 && acima > abaixo;
        Object.assign(menu.current.style, {
          width: `${largura}px`,
          left: `${Math.max(8, Math.min(alvo.right - largura, window.innerWidth - largura - 8))}px`,
          top: abrirAcima ? 'auto' : `${alvo.bottom + 4}px`,
          bottom: abrirAcima ? `${window.innerHeight - alvo.top + 4}px` : 'auto',
          maxHeight: `${abrirAcima ? acima : abaixo}px`,
        });
      }}>
      <Ellipsis size={18} aria-hidden="true" />
    </button>
    <div ref={menu} id={menuId} popover="auto" aria-label={rotuloMenu}
      className="fixed inset-auto m-0 overflow-y-auto rounded-xl border border-line bg-surface p-2 text-foreground shadow-lg">
      <p className="px-2 pb-1 text-xs font-semibold text-muted">Ordenar cartões</p>
      {Object.entries(ordensColunaQuadro).filter(([valor]) => valor !== 'manual' || ordem === 'manual').map(([valor, rotulo]) => <button key={valor} type="button" aria-pressed={ordem === valor}
        disabled={pendente} className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-sm hover:bg-surface-muted aria-pressed:text-info-ink"
        onClick={() => {
          setErro('');
          iniciar(async () => {
            try {
              const resultado = ordem === valor ? {} : await ordenarColunaQuadro(id, valor);
              if (resultado.erro) {
                setErro(resultado.erro);
                return;
              }
              menu.current?.hidePopover();
              gatilho.current?.focus();
            } catch { setErro('Não foi possível guardar a ordem da coluna.'); }
          });
        }}>
        {rotulo}{ordem === valor && <Check size={15} className="shrink-0" aria-hidden="true" />}
      </button>)}
      {podeExcluir && <button type="button" disabled={pendente}
        className="mt-1 flex min-h-9 w-full items-center gap-2 border-t border-line px-2 text-left text-sm text-danger-ink hover:bg-danger-soft disabled:opacity-50"
        onClick={() => {
          if (!window.confirm(`Excluir a coluna “${nome}” do quadro?`)) return;
          setErro('');
          const form = new FormData();
          form.set('operacao', 'excluirColuna');
          form.set('coluna', id);
          iniciar(async () => {
            try {
              const resultado = await atualizarQuadro({}, form);
              if (resultado.erro) setErro(resultado.erro);
              else menu.current?.hidePopover();
            } catch { setErro('Não foi possível excluir a coluna.'); }
          });
        }}><Trash2 size={15} aria-hidden="true" /> Excluir coluna</button>}
      {erro && <p role="alert" className="px-2 text-xs text-danger-ink">{erro}</p>}
    </div>
  </div>;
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
  if (vazio) return <button type="button" onClick={() => abrir(true)}
    className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold text-info-ink">
    Nova coluna
  </button>;
  return <button type="button" aria-label="Inserir coluna" title="Dê dois cliques para inserir uma coluna"
    className="w-2.5 shrink-0 cursor-default self-stretch focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-info-ink"
    onDoubleClick={() => abrir(true)} onClick={evento => { if (evento.detail === 0) abrir(true); }} />;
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
