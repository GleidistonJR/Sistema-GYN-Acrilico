'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { CalendarDays, Plus, Trash2, X } from 'lucide-react';
import { dataEntregaQuadro } from '@/lib/quadro';
import { vencimentoEmDias } from '../orcamentos/ModalGerarVenda';
import { conferirTotalFinanceiroBling, criarParcelamentoInterno } from './acoesFinanceiro';

type Parcela = { id: string; centavos: number; vencimento: string };
type Linha = { chave: number; valor: string; vencimento: string; dias: string };
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const campo = 'min-h-10 w-full min-w-0 rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm';
const botao = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-surface-muted disabled:opacity-50';
const textoValor = (centavos: number) => (centavos / 100).toFixed(2).replace('.', ',');
const lerValor = (texto: string) => /^\d{1,8}(?:[,.]\d{1,2})?$/.test(texto.trim()) ? Math.round(Number(texto.replace(',', '.')) * 100) : 0;

function Formulario({ cartao, total, anteriores, fechar, pendenteRef }: {
  cartao: string; total: number; anteriores: Parcela[]; fechar: () => void; pendenteRef: React.RefObject<boolean>;
}) {
  const hoje = dataEntregaQuadro.format(new Date());
  const [linhas, setLinhas] = useState<Linha[]>(() => anteriores.length > 0
    ? anteriores.map((p, chave) => ({ chave, valor: textoValor(p.centavos), vencimento: p.vencimento, dias: '' }))
    : total === 1 ? [{ chave: 0, valor: textoValor(total), vencimento: hoje, dias: '' }]
      : [{ chave: 0, valor: textoValor(Math.ceil(total / 2)), vencimento: hoje, dias: '' },
      { chave: 1, valor: '', vencimento: '', dias: '' }]);
  const sequencia = useRef(linhas.length);
  const [estado, salvar, pendente] = useActionState(async (_: { erro: string }, form: FormData) => {
    pendenteRef.current = true;
    try {
      const resultado = await criarParcelamentoInterno(cartao, form);
      if (!resultado.erro) fechar();
      return resultado;
    } catch {
      return { erro: 'Não foi possível salvar as parcelas.' };
    } finally { pendenteRef.current = false; }
  }, { erro: '' });
  const fixas = linhas.slice(0, -1);
  const restante = total - fixas.reduce((soma, linha) => soma + lerValor(linha.valor), 0);
  const valoresValidos = restante > 0 && fixas.every(linha => lerValor(linha.valor) > 0);
  const ajustar = (chave: number, dados: Partial<Linha>) => setLinhas(atuais => atuais.map(linha => linha.chave === chave ? { ...linha, ...dados } : linha));

  function adicionar() {
    const chave = sequencia.current++;
    setLinhas(atuais => [...atuais.slice(0, -1),
      { ...atuais[atuais.length - 1], valor: textoValor(Math.ceil(restante / 2)) },
      { chave, valor: '', vencimento: '', dias: '' }]);
  }

  return <form action={salvar}>
    <fieldset disabled={pendente} className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-soft px-3 py-2 text-sm">
        <span>Total do pedido <strong>{moeda.format(total / 100)}</strong></span>
        <span>{linhas.length} {linhas.length === 1 ? 'parcela' : 'parcelas'}</span>
      </div>
      <p className="text-sm text-muted">A última parcela completa o total automaticamente. Quando todas as parcelas internas forem pagas, o sistema quitará as contas correspondentes no Bling.</p>
      {linhas.map((linha, indice) => {
        const ultima = indice === linhas.length - 1;
        return <div key={linha.chave} className="grid grid-cols-2 items-end gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1fr_1.25fr_1fr]">
          <div className="col-span-full flex items-center justify-between gap-2">
            <strong className="text-sm">{linhas.length === 1 ? 'Pagamento único' : indice === 0 ? 'Entrada' : `Parcela ${indice + 1}`}</strong>
            {linhas.length > 1 && <button type="button" aria-label={`Remover parcela ${indice + 1}`} title="Remover parcela"
              className="rounded-md p-1 text-danger-ink hover:bg-danger-soft" onClick={() => setLinhas(atuais => atuais.filter(p => p.chave !== linha.chave))}><Trash2 size={16} aria-hidden="true" /></button>}
          </div>
          <label className="grid min-w-0 gap-1 text-xs">{ultima ? 'Saldo automático (R$)' : 'Valor (R$)'}
            <input required name="valor" inputMode="decimal" className={campo} readOnly={ultima}
              value={ultima ? restante > 0 ? textoValor(restante) : '' : linha.valor}
              onChange={evento => ajustar(linha.chave, { valor: evento.currentTarget.value })} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">Vencimento
            <input required type="date" name="vencimento" max="9999-12-31" value={linha.vencimento} className={campo}
              onChange={evento => ajustar(linha.chave, { vencimento: evento.currentTarget.value, dias: '' })} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">Dias corridos
            <input type="number" min="0" step="1" placeholder="Ex. 7" value={linha.dias} className={campo} onChange={evento => {
              const dias = evento.currentTarget.value;
              ajustar(linha.chave, { dias, vencimento: vencimentoEmDias(dias, hoje) });
            }} />
          </label>
        </div>;
      })}
      <input type="hidden" name="parcelasAtuais" value={anteriores.map(p => p.id).join(',')} />
      <button type="button" className={botao} disabled={!valoresValidos || restante < 2 || linhas.length >= 24} onClick={adicionar}>
        <Plus size={16} aria-hidden="true" /> Adicionar parcela
      </button>
      {!valoresValidos && <p role="status" className="text-sm text-warning-ink">Preencha valores positivos e deixe saldo para a última parcela.</p>}
      {estado.erro && <p role="alert" className="text-sm text-danger-ink">{estado.erro}</p>}
    </fieldset>
    <footer className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-line bg-surface p-4">
      <button type="button" disabled={pendente} className={botao} onClick={fechar}>Cancelar</button>
      <button type="submit" disabled={pendente || !valoresValidos} className={`${botao} bg-info-soft text-info-ink`}>{pendente ? 'Salvando…' : 'Salvar'}</button>
    </footer>
  </form>;
}

export default function ParcelamentoInternoModal({ cartao, anteriores, fechar }: {
  cartao: string; anteriores: Parcela[]; fechar: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const pendente = useRef(false);
  const [consulta, setConsulta] = useState<Awaited<ReturnType<typeof conferirTotalFinanceiroBling>>>();
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);
  useEffect(() => {
    let ativo = true;
    conferirTotalFinanceiroBling(cartao).then(dados => { if (ativo) setConsulta(dados); },
      () => { if (ativo) setConsulta({ erro: 'Não foi possível consultar o total do pedido.' }); });
    return () => { ativo = false; };
  }, [cartao, tentativa]);
  const cancelar = () => { if (!pendente.current) fechar(); };

  return <dialog ref={modal} aria-labelledby="titulo-parcelamento-interno" onCancel={evento => { evento.preventDefault(); cancelar(); }}
    className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/60">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-surface p-4">
      <h2 id="titulo-parcelamento-interno" className="flex items-center gap-2 text-lg font-bold"><CalendarDays size={19} aria-hidden="true" /> Parcelamento interno</h2>
      <button type="button" aria-label="Fechar" className={botao} onClick={cancelar}><X size={18} aria-hidden="true" /></button>
    </header>
    {!consulta && <p role="status" className="p-4 text-sm text-muted">Consultando o total no Bling…</p>}
    {consulta?.total !== undefined && consulta.total > 0 && <Formulario cartao={cartao} total={consulta.total} anteriores={anteriores} fechar={fechar} pendenteRef={pendente} />}
    {consulta && (consulta.total === undefined || consulta.total <= 0) && <div className="space-y-2 p-4 text-sm">
      <p role="alert" className="text-danger-ink">{consulta.erro ?? 'O pedido precisa ter um total positivo.'}</p>
      <button type="button" className={botao} onClick={() => { setConsulta(undefined); setTentativa(n => n + 1); }}>Tentar novamente</button>
    </div>}
  </dialog>;
}
