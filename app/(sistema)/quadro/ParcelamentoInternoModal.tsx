'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { CalendarDays, Plus, Trash2, X } from 'lucide-react';
import { dataEntregaQuadro } from '@/lib/quadro';
import { vencimentoEmDias } from '../orcamentos/ModalGerarVenda';
import { criarParcelamentoInterno } from './acoesFinanceiro';

type Parcela = { id: string; centavos: number; vencimento: string; baixa: string | null };
type Linha = { chave: number; id: string; valor: string; vencimento: string; dias: string; paga: boolean };
const campo = 'min-h-10 w-full min-w-0 rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm';
const botao = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-surface-muted disabled:opacity-50';
const textoValor = (centavos: number) => (centavos / 100).toFixed(2).replace('.', ',');
const lerValor = (texto: string) => /^\d{1,8}(?:[,.]\d{1,2})?$/.test(texto.trim()) ? Math.round(Number(texto.replace(',', '.')) * 100) : 0;

function Formulario({ cartao, anteriores, fechar, pendenteRef }: {
  cartao: string; anteriores: Parcela[]; fechar: () => void; pendenteRef: React.RefObject<boolean>;
}) {
  const hoje = dataEntregaQuadro.format(new Date());
  const [revisao] = useState(() => JSON.stringify(anteriores.map(p => [p.id, p.centavos, p.vencimento, p.baixa])));
  const [valorTotal, setValorTotal] = useState(() => anteriores.length ? textoValor(anteriores.reduce((soma, p) => soma + p.centavos, 0)) : '');
  const total = lerValor(valorTotal);
  const [linhas, setLinhas] = useState<Linha[]>(() => anteriores.length > 0
    ? anteriores.map((p, chave) => ({ chave, id: p.id, valor: textoValor(p.centavos), vencimento: p.vencimento, dias: '', paga: Boolean(p.baixa) }))
    : [{ chave: 0, id: '', valor: '', vencimento: hoje, dias: '', paga: false }]);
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
  const ultimaLinha = linhas[linhas.length - 1];
  const valoresValidos = restante > 0 && restante <= 2147483647 && fixas.every(linha => lerValor(linha.valor) > 0 && lerValor(linha.valor) <= 2147483647)
    && (!ultimaLinha.paga || restante === lerValor(ultimaLinha.valor));
  const ajustar = (chave: number, dados: Partial<Linha>) => setLinhas(atuais => atuais.map(linha => linha.chave === chave ? { ...linha, ...dados } : linha));

  function adicionar() {
    const chave = sequencia.current++;
    setLinhas(atuais => [...atuais.slice(0, -1),
      { ...ultimaLinha, valor: ultimaLinha.paga ? ultimaLinha.valor : textoValor(Math.ceil(restante / 2)) },
      { chave, id: '', valor: '', vencimento: '', dias: '', paga: false }]);
  }

  return <form action={salvar}>
    <fieldset disabled={pendente} className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-soft px-3 py-2 text-sm">
        <label className="grid gap-1 text-xs">Total interno (R$)
          <input required inputMode="decimal" value={valorTotal} onChange={evento => setValorTotal(evento.currentTarget.value)} className={campo} />
        </label>
        <span>{linhas.length} {linhas.length === 1 ? 'parcela' : 'parcelas'}</span>
      </div>
      <p className="text-sm text-muted">A última parcela completa o total interno automaticamente. As alterações e baixas serão registradas apenas no cartão.</p>
      {linhas.map((linha, indice) => {
        const ultima = indice === linhas.length - 1;
        return <div key={linha.chave} className="grid grid-cols-2 items-end gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1fr_1.25fr_1fr]">
          <div className="col-span-full flex items-center justify-between gap-2">
            <strong className="text-sm">{linhas.length === 1 ? 'Pagamento único' : indice === 0 ? 'Entrada' : `Parcela ${indice + 1}`}</strong>
            {linha.paga && <span className="text-xs text-success-ink">Pago</span>}
            {linhas.length > 1 && !linha.paga && <button type="button" aria-label={`Remover parcela ${indice + 1}`} title="Remover parcela"
              className="rounded-md p-1 text-danger-ink hover:bg-danger-soft" onClick={() => setLinhas(atuais => atuais.filter(p => p.chave !== linha.chave))}><Trash2 size={16} aria-hidden="true" /></button>}
          </div>
          <input type="hidden" name="parcelaId" value={linha.id} />
          <label className="grid min-w-0 gap-1 text-xs">{ultima && !linha.paga ? 'Saldo automático (R$)' : 'Valor (R$)'}
            <input required name="valor" inputMode="decimal" className={campo} readOnly={ultima || linha.paga}
              value={ultima && !linha.paga ? restante > 0 ? textoValor(restante) : '' : linha.valor}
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
      <input type="hidden" name="parcelasAtuais" value={revisao} />
      <button type="button" className={botao} disabled={linhas.length >= 24 || (!ultimaLinha.paga && (!valoresValidos || restante < 2)) || (ultimaLinha.paga && restante <= lerValor(ultimaLinha.valor))} onClick={adicionar}>
        <Plus size={16} aria-hidden="true" /> Adicionar parcela
      </button>
      {!valoresValidos && <p role="status" className="text-sm text-warning-ink">{ultimaLinha.paga ? 'Ajuste o total ou adicione uma parcela para preservar o pagamento registrado.' : 'Preencha valores positivos e deixe saldo para a última parcela.'}</p>}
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
  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);
  const cancelar = () => { if (!pendente.current) fechar(); };

  return <dialog ref={modal} aria-labelledby="titulo-parcelamento-interno" onCancel={evento => { evento.preventDefault(); cancelar(); }}
    className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/60">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-surface p-4">
      <h2 id="titulo-parcelamento-interno" className="flex items-center gap-2 text-lg font-bold"><CalendarDays size={19} aria-hidden="true" /> Parcelamento interno</h2>
      <button type="button" aria-label="Fechar" className={botao} onClick={cancelar}><X size={18} aria-hidden="true" /></button>
    </header>
    <Formulario cartao={cartao} anteriores={anteriores} fechar={fechar} pendenteRef={pendente} />
  </dialog>;
}
