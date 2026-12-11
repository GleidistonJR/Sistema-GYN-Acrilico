"use client";

import { GripVertical, ChevronDown, Layers, Pencil, Trash2, Plus, Copy, Check, Trash, FileDown, FileUp, ShoppingCart, Ungroup } from 'lucide-react';
import { ItemOrcamento } from './utils/constants';
import { formatarMoeda } from './utils/formatarMoeda';
import { useCallback, useEffect, useRef, useState } from 'react';
import { nomeItem } from './utils/nomeItem';
import { NumericFormat } from 'react-number-format';
import { linhasOrcamento, totalItens, type DestinoOrcamento, type GrupoOrcamento } from './utils/gruposOrcamento';

type Arrasto = { id: string; grupo: boolean; ponteiro: number; inicioX: number; inicioY: number; x: number; y: number; ativo: boolean };

function alvoDoArrasto(arrasto: Arrasto, lista: HTMLElement | null): DestinoOrcamento | null {
  const alvo = document.elementFromPoint(arrasto.x, arrasto.y)?.closest<HTMLElement>('[data-linha-orcamento]');
  const id = alvo?.dataset.linhaOrcamento;
  if (!alvo || !id || id === arrasto.id || !lista?.contains(alvo) || (arrasto.grupo && alvo.hasAttribute('data-peca-do-grupo'))) return null;
  const caixa = alvo.getBoundingClientRect();
  const altura = (arrasto.y - caixa.top) / caixa.height;
  const dentro = !arrasto.grupo && alvo.hasAttribute('data-grupo-orcamento') && altura >= 0.24 && altura <= 0.76;
  return { id, posicao: dentro ? 'dentro' : altura < 0.5 ? 'antes' : 'depois' };
}

interface ResumoOrcamentoProps {
  itens: ItemOrcamento[];
  grupos: GrupoOrcamento[];
  agrupar: (ids: string[], nome: string) => string;
  renomearGrupo: (id: string, nome: string) => void;
  desagrupar: (id: string) => void;
  alterarPreco: (id: string, preco: number) => void;
  quantidade: number;
  setQuantidade: (qtd: number) => void;
  calculoAtual: {
    valorTotalItem: number;
    valorMaterial: number;
    areaChapa: number;
    minutosCorte: number;
    segundosCorte: number;
  };
  handleAdicionarItem: () => void;
  calculoPendente: boolean;
  erroCalculo: boolean;
  handleRemoverItem: (id: string) => void;
  valorTotalOrcamento: number;
  handleCopiarOrcamento: () => void;
  copiado: boolean;
  abrirModal: (id: string) => void;
  itemEditandoId: string | null;
  cancelarEdicao: () => void;
  abrirPersonalizado: () => void;
  editarInformacoesPdf: () => void;
  salvarPdf: () => void;
  gerandoPdf: boolean;
  erroPdf: string;
  importarPdf: (arquivo: File) => void;
  importandoPdf: boolean;
  avisoPdf: string;
  moverItem: (id: string, destino: DestinoOrcamento) => void;
  abrirVenda: () => void;
  renomear: (id: string, nome: string) => void;
}

function TextoEditavel({ valor, rotulo, aoSalvar }: { valor: string; rotulo: string; aoSalvar: (valor: string) => void }) {
  const [rascunho, setRascunho] = useState<string | null>(null);
  if (rascunho !== null) return <input autoFocus aria-label={rotulo} maxLength={1000} value={rascunho}
    className="w-full rounded border border-line-strong bg-surface px-2 py-1 text-sm"
    onFocus={evento => evento.currentTarget.select()} onChange={evento => setRascunho(evento.target.value)}
    onBlur={() => {
      const novo = rascunho.trim();
      if (novo && novo !== valor) aoSalvar(novo);
      setRascunho(null);
    }} onKeyDown={evento => {
      if (evento.key === 'Enter') evento.currentTarget.blur();
      if (evento.key === 'Escape') { evento.stopPropagation(); setRascunho(null); }
    }} />;
  return <button type="button" title="Dê dois cliques para renomear" aria-label={`${rotulo}: ${valor}`}
    className="block touch-manipulation break-words text-left text-sm font-semibold hover:text-primary-ink [overflow-wrap:anywhere]"
    onDoubleClick={() => setRascunho(valor)} onClick={evento => { if (evento.detail === 0) setRascunho(valor); }}>{valor}</button>;
}

function PrecoEditavel({ valor, aoSalvar }: { valor: number; aoSalvar: (valor: number) => void }) {
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState<number>();
  const abrir = () => { setRascunho(valor); setEditando(true); };
  if (editando) return <NumericFormat autoFocus aria-label="Preço total da peça" value={rascunho}
    thousandSeparator="." decimalSeparator="," decimalScale={2} fixedDecimalScale allowNegative={false}
    prefix="R$ " inputMode="decimal" className="w-28 rounded border border-line-strong bg-surface px-2 py-1 text-right text-sm"
    onFocus={evento => evento.currentTarget.select()} onValueChange={dados => setRascunho(dados.floatValue)}
    onBlur={() => {
      if (rascunho !== undefined && rascunho !== valor && Number.isSafeInteger(Math.round(rascunho * 100))) aoSalvar(rascunho);
      setEditando(false);
    }} onKeyDown={evento => {
      if (evento.key === 'Enter') evento.currentTarget.blur();
      if (evento.key === 'Escape') { evento.stopPropagation(); setEditando(false); }
    }} />;
  return <button type="button" title="Dê dois cliques para editar o preço total" aria-label={`Preço total: R$ ${formatarMoeda(valor)}`}
    className="touch-manipulation text-right font-bold text-success-ink hover:underline"
    onDoubleClick={abrir} onClick={evento => { if (evento.detail === 0) abrir(); }}>R$ {formatarMoeda(valor)}</button>;
}

export default function ResumoOrcamento({
  itens, grupos, agrupar, renomearGrupo, desagrupar, alterarPreco, quantidade, setQuantidade, calculoAtual,
  handleAdicionarItem, handleRemoverItem, calculoPendente, erroCalculo,
  valorTotalOrcamento, handleCopiarOrcamento, copiado, abrirModal,
  itemEditandoId, cancelarEdicao, abrirPersonalizado, editarInformacoesPdf, salvarPdf, gerandoPdf, erroPdf, abrirVenda, renomear,
  importarPdf, importandoPdf, avisoPdf, moverItem,
}: ResumoOrcamentoProps) {
  const [marcados, setMarcados] = useState<string[]>([]);
  const [nomeGrupo, setNomeGrupo] = useState('');
  const [expandidos, setExpandidos] = useState<string[]>([]);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [destino, setDestino] = useState<DestinoOrcamento | null>(null);
  const arrasto = useRef<Arrasto | null>(null);
  const listaItens = useRef<HTMLDivElement>(null);
  const selecionados = itens.filter(item => !item.grupoId && marcados.includes(item.id));
  const linhas = linhasOrcamento(itens, grupos);
  const idsLinhas = linhas.map(linha => 'item' in linha ? linha.item.id : linha.grupo.id);

  const atualizarDestino = useCallback((proximo: DestinoOrcamento | null) => {
    setDestino(atual => atual?.id === proximo?.id && atual?.posicao === proximo?.posicao ? atual : proximo);
  }, []);

  useEffect(() => {
    if (!arrastando) return;
    let frame: number;
    function rolar() {
      const lista = listaItens.current;
      const gesto = arrasto.current;
      if (lista && gesto) {
        const caixa = lista.getBoundingClientRect();
        const perto = 32;
        const delta = gesto.y < caixa.top + perto && gesto.y >= caixa.top - perto ? -10
          : gesto.y > caixa.bottom - perto && gesto.y <= caixa.bottom + perto ? 10 : 0;
        if (delta && gesto.x >= caixa.left && gesto.x <= caixa.right) {
          const anterior = lista.scrollTop;
          lista.scrollTop += delta;
          if (lista.scrollTop !== anterior) atualizarDestino(alvoDoArrasto(gesto, lista));
        }
      }
      frame = requestAnimationFrame(rolar);
    }
    frame = requestAnimationFrame(rolar);
    return () => cancelAnimationFrame(frame);
  }, [arrastando, atualizarDestino]);

  function encerrarArrasto() {
    arrasto.current = null;
    setArrastando(null);
    setDestino(null);
  }

  function abrirGrupo(id: string) {
    setExpandidos(atuais => atuais.includes(id) ? atuais.filter(aberto => aberto !== id) : [...atuais, id]);
  }

  function alcaOrdem(id: string, nome: string, ordem: string[], grupo = false) {
    return <button type="button" aria-label={`Arrastar ${nome}`} title="Arraste ou use as teclas ↑ e ↓ para mover"
      style={{ touchAction: 'none' }}
      className="grid size-9 shrink-0 cursor-grab select-none place-items-center rounded text-muted hover:bg-surface-hover hover:text-success-ink active:cursor-grabbing"
      onPointerDown={evento => {
        if (!evento.isPrimary || evento.button !== 0) return;
        const { pointerId, clientX, clientY } = evento;
        arrasto.current = { id, grupo, ponteiro: pointerId, inicioX: clientX, inicioY: clientY, x: clientX, y: clientY, ativo: false };
        evento.currentTarget.setPointerCapture(pointerId);
      }} onPointerMove={evento => {
        const gesto = arrasto.current;
        if (!gesto || gesto.ponteiro !== evento.pointerId) return;
        gesto.x = evento.clientX;
        gesto.y = evento.clientY;
        if (!gesto.ativo && Math.hypot(gesto.x - gesto.inicioX, gesto.y - gesto.inicioY) < 5) return;
        if (!gesto.ativo) { gesto.ativo = true; setArrastando(id); }
        atualizarDestino(alvoDoArrasto(gesto, listaItens.current));
      }} onPointerUp={evento => {
        const gesto = arrasto.current;
        if (!gesto || gesto.ponteiro !== evento.pointerId) return;
        gesto.x = evento.clientX;
        gesto.y = evento.clientY;
        const alvo = gesto.ativo ? alvoDoArrasto(gesto, listaItens.current) : null;
        encerrarArrasto();
        if (alvo) moverItem(id, alvo);
      }} onPointerCancel={encerrarArrasto} onLostPointerCapture={encerrarArrasto}
      onKeyDown={evento => {
        if (evento.key === 'Escape' && arrasto.current) { encerrarArrasto(); return; }
        const passo = evento.key === 'ArrowUp' ? -1 : evento.key === 'ArrowDown' ? 1 : 0;
        if (!passo) return;
        evento.preventDefault();
        const vizinho = ordem[ordem.indexOf(id) + passo];
        if (vizinho) moverItem(id, { id: vizinho, posicao: passo < 0 ? 'antes' : 'depois' });
      }}><GripVertical size={17} aria-hidden="true" /></button>;
  }

  function destaque(id: string) {
    if (id === arrastando) return 'opacity-60';
    if (destino?.id !== id) return '';
    if (destino.posicao === 'dentro') return 'ring-2 ring-inset ring-success-ink';
    return destino.posicao === 'antes' ? 'shadow-[inset_0_2px_var(--success-ink)]' : 'shadow-[inset_0_-2px_var(--success-ink)]';
  }

  function renderizarItem(item: ItemOrcamento, ordem: string[], grupoId?: string) {
    const detalhe = item.descricaoMaterial ?? item.descricaoTexto.split('\n')[0].replace(/^-\s*/, '');
    return <div key={item.id} data-linha-orcamento={item.id} data-peca-do-grupo={grupoId}
      className={`flex flex-wrap items-center justify-between gap-2 py-3 ${destaque(item.id)}`}>
      <div className="flex min-w-0 flex-1 items-start gap-2">
        {alcaOrdem(item.id, nomeItem(item), ordem)}
        {!grupoId && <label className="-my-1 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-surface-muted">
          <input type="checkbox" aria-label={`Selecionar ${nomeItem(item)} para agrupar`}
          className="size-5 cursor-pointer accent-primary" checked={marcados.includes(item.id)} onChange={event => {
            const marcado = event.target.checked;
            setMarcados(atuais => marcado ? [...atuais, item.id] : atuais.filter(id => id !== item.id));
          }} /></label>}
        <div className="min-w-0">
          <TextoEditavel valor={nomeItem(item)} rotulo="Nome da peça" aoSalvar={nome => renomear(item.id, nome)} />
          {item.descricaoMaterial && item.tituloPersonalizado
            ? <p className="break-words text-xs text-muted">{detalhe}</p>
            : !item.tituloPersonalizado && item.quantidade > 1 && <p className="text-xs text-muted">{item.quantidade} unidades</p>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <PrecoEditavel valor={item.valorTotalItem} aoSalvar={valor => alterarPreco(item.id, valor)} />
        <button type="button" onClick={() => abrirModal(item.id)} aria-label="Editar e recalcular item" title="Editar e recalcular item"
          className="mobile-touch-target rounded-full bg-warning-soft p-2.5 text-warning-ink"><Pencil size={16} /></button>
        <button type="button" onClick={() => {
          setMarcados(atuais => atuais.filter(id => id !== item.id));
          handleRemoverItem(item.id);
        }} aria-label="Remover item" className="mobile-touch-target rounded-full bg-danger-soft p-2.5 text-danger-ink"><Trash2 size={16} /></button>
      </div>
    </div>;
  }
  return (
    <div className="min-w-0 lg:col-span-3 space-y-5">
      {/* Quantidade e Botão Adicionar */}
      <section className="bg-surface rounded-xl shadow-sm p-4 sm:p-5 space-y-4 border border-line">
        <div className="flex items-center justify-between">
          <label className="font-medium text-secondary">Quantidade deste item</label>
          <input
            type="number"
            min="1"
            value={quantidade}
            onChange={(e) => setQuantidade(Math.max(1, Number(e.target.value)))}
            className="w-20 p-2 border border-line-strong rounded-lg text-center font-bold text-primary-ink focus:border-amber-400 focus:ring-1 focus:ring-amber-400 outline-none"
          />
        </div>

        <div className="bg-surface-soft border-l-2 border-amber-400 p-3 rounded-r-lg text-sm text-secondary space-y-1">
          {quantidade === 1 ? (
            <p><span className="font-semibold text-primary-ink">Subtotal do item:</span> R$ {formatarMoeda(calculoAtual.valorTotalItem)}</p>
          ) : (
            <p>
              <span className="font-semibold text-primary-ink">Subtotal do item:</span> R$ {formatarMoeda(calculoAtual.valorTotalItem)}{" "}
              <span className="text-[11px] text-muted font-normal">
                (unitário: R$ {formatarMoeda(calculoAtual.valorMaterial)})
              </span>
            </p>
          )}
          <p className="text-[11px] text-muted">
            Área desenvolvida: {calculoAtual.areaChapa.toLocaleString('pt-BR', { maximumFractionDigits: 6 })} m² · Corte: {
              calculoAtual.minutosCorte > 0
                ? `${calculoAtual.minutosCorte} min e ${calculoAtual.segundosCorte} seg`
                : `${calculoAtual.segundosCorte} seg`
            }
          </p>
        </div>

        <button
          type="button"
          onClick={handleAdicionarItem}
          disabled={calculoPendente || erroCalculo}
          className="w-full py-3 flex items-center justify-center gap-2 bg-primary hover:bg-primary-hover text-white font-semibold rounded-lg transition-colors disabled:opacity-50 disabled:cursor-wait"
        >
          {itemEditandoId ? <Check size={18} /> : <Plus size={18} />}
          {itemEditandoId ? 'Salvar alterações do item' : 'Adicionar ao orçamento'}
        </button>
        {(calculoPendente || erroCalculo) && <p role="status" className="text-sm text-muted">{erroCalculo ? 'Não foi possível atualizar o cálculo. Verifique sua conexão e aguarde uma nova tentativa.' : 'Atualizando cálculo para as medidas informadas...'}</p>}
        {itemEditandoId && (
          <button type="button" onClick={cancelarEdicao} className="w-full text-sm text-secondary hover:underline">
            Cancelar edição
          </button>
        )}
      </section>

      {/* Listagem Consolidada */}
      <section className="bg-surface rounded-xl shadow-sm p-4 sm:p-6 border border-line space-y-4 min-h-112.5 flex flex-col justify-between">
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-line mb-4">
            <h2 className="text-xl font-bold text-primary-ink">Resumo do orçamento</h2>
            <div className="flex flex-wrap gap-2">
              <label className={`relative flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line-strong px-3 py-2 text-sm font-semibold text-secondary focus-within:ring-2 ${importandoPdf || gerandoPdf ? 'opacity-50' : 'hover:bg-surface-muted'}`}>
                <FileUp size={17} />{importandoPdf ? 'Importando…' : 'Importar orçamento'}
                <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={importandoPdf || gerandoPdf} aria-label="Importar orçamento em PDF"
                  onChange={evento => {
                    const arquivo = evento.target.files?.[0];
                    evento.target.value = '';
                    if (arquivo) importarPdf(arquivo);
                  }} />
              </label>
              <button type="button" onClick={abrirPersonalizado} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm font-semibold text-warning-ink hover:bg-warning-soft"><Plus size={17} />Item personalizado</button>
            </div>
          </div>
          {avisoPdf && <p role="status" className="mb-2 text-sm text-success-ink">{avisoPdf}</p>}
          {erroPdf && <p role="alert" className="mb-2 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{erroPdf}</p>}

          {itens.length === 0 ? (
            <div className="text-center py-12 text-subtle">
              <p className="text-base font-medium">Nenhum item adicionado ainda</p>
              <p className="text-sm">Configure o corte ou caixa ao lado e adicione à lista.</p>
            </div>
          ) : (
            <div className="space-y-2">
              <form className="flex flex-wrap items-end gap-2 border-b border-line pb-3" onSubmit={evento => {
                evento.preventDefault();
                if (selecionados.length < 2 || !nomeGrupo.trim()) return;
                const id = agrupar(selecionados.map(item => item.id), nomeGrupo.trim());
                setExpandidos(atuais => [...atuais, id]);
                setMarcados([]);
                setNomeGrupo('');
              }}>
                {selecionados.length >= 2 ? <>
                  <label className="grid min-w-36 flex-1 gap-1 text-xs">Nome do grupo
                    <input autoFocus required maxLength={1000} value={nomeGrupo} onChange={evento => setNomeGrupo(evento.target.value)}
                      className="rounded-lg border border-line-strong bg-surface-muted px-2 py-1.5 text-sm" />
                  </label>
                  <button type="submit" disabled={!nomeGrupo.trim()} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                    <Layers size={15} />Agrupar {selecionados.length} itens
                  </button>
                </> : <p className="text-xs text-muted">Arraste pela alça para ordenar ou solte sobre um grupo para incluir a peça. Marque duas ou mais peças para criar um grupo.</p>}
              </form>
              <div ref={listaItens} className="max-h-100 divide-y divide-line overflow-y-auto pr-1">
                {linhas.map(linha => {
                  if ('item' in linha) return renderizarItem(linha.item, idsLinhas);
                  const { grupo, itens: membros } = linha;
                  const aberto = expandidos.includes(grupo.id);
                  const idsMembros = membros.map(item => item.id);
                  return <div key={grupo.id} className="py-2">
                    <div data-grupo-orcamento data-linha-orcamento={grupo.id}
                      className={`flex flex-wrap items-center gap-2 rounded-lg bg-surface-muted px-2 py-1.5 ${destaque(grupo.id)}`}>
                      {alcaOrdem(grupo.id, grupo.nome, idsLinhas, true)}
                      <button type="button" aria-expanded={aberto} aria-controls={grupo.id} aria-label={`${aberto ? 'Recolher' : 'Expandir'} ${grupo.nome}`}
                        className="rounded p-1.5 hover:bg-surface" onClick={() => abrirGrupo(grupo.id)}><ChevronDown size={18} className={aberto ? 'rotate-180' : ''} /></button>
                      <div className="min-w-0 flex-1">
                        <TextoEditavel valor={grupo.nome} rotulo="Nome do grupo" aoSalvar={nome => renomearGrupo(grupo.id, nome)} />
                        <p className="text-xs text-muted">{membros.length} item(ns)</p>
                      </div>
                      <span className="font-bold text-success-ink">R$ {formatarMoeda(totalItens(membros))}</span>
                      <button type="button" aria-label="Desagrupar itens" title="Desagrupar itens" className="rounded p-1.5 text-muted hover:bg-surface"
                        onClick={() => desagrupar(grupo.id)}><Ungroup size={17} /></button>
                    </div>
                    <div id={grupo.id} hidden={!aberto} className="ml-2 divide-y divide-line border-l border-line pl-2">
                      {membros.map(item => renderizarItem(item, idsMembros, grupo.id))}
                    </div>
                  </div>;
                })}
              </div>
            </div>
          )}
        </div>

        <div className="pt-5 border-t border-line space-y-4">
          <div className="flex flex-wrap justify-between items-baseline gap-2">
            <span className="text-base font-medium text-muted">Valor final somado</span>
            <span className="text-3xl sm:text-4xl break-all font-black text-success-ink">R$ {formatarMoeda(valorTotalOrcamento)}</span>
          </div>

          <button
            onClick={handleCopiarOrcamento}
            disabled={itens.length === 0}
            className={`w-full py-3.5 text-base font-bold rounded-xl transition-colors flex items-center justify-center gap-2 ${
              itens.length === 0
                ? 'bg-surface-muted text-subtle cursor-not-allowed'
                : copiado
                  ? 'bg-warning-soft text-warning-ink'
                  : 'bg-primary text-white hover:bg-primary-hover'
            }`}
          >
            {copiado ? <Check size={20} /> : <Copy size={18} />}
            {copiado ? 'Copiado com sucesso' : 'Copiar orçamento consolidado'}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={editarInformacoesPdf} disabled={gerandoPdf || importandoPdf} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line-strong px-2 py-3 text-sm font-semibold text-secondary hover:bg-surface-soft disabled:opacity-50">
              <Pencil size={17} className="shrink-0" />Editar informações
            </button>
            <button type="button" onClick={salvarPdf} disabled={itens.length === 0 || gerandoPdf || importandoPdf} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-primary-ink px-2 py-3 text-sm font-bold text-primary-ink hover:bg-surface-soft disabled:cursor-not-allowed disabled:border-line disabled:text-subtle">
              <FileDown size={18} className="shrink-0" />{gerandoPdf ? 'Gerando PDF…' : 'Salvar orçamento em PDF'}
            </button>
          </div>
          <button type="button" onClick={abrirVenda} className="flex w-full min-h-12 items-center justify-center gap-2 rounded-xl bg-success-soft px-4 py-3 font-bold text-success-ink hover:bg-surface-hover">
            <ShoppingCart size={18} />{itens.length ? 'Gerar venda' : 'Consultar envios de venda'}
          </button>
        </div>
      </section>

      <div className="flex justify-end">
        <button
          onClick={() => window.location.reload()}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-danger-ink border border-danger-line rounded-full hover:bg-danger-soft transition-colors"
        >
          <Trash size={15} />
          Limpar tudo
        </button>
      </div>
    </div>
  );
}
