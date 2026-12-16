'use client';

import { useActionState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { Banknote, Check, Trash2 } from 'lucide-react';
import { alterarFinanceiroQuadro } from './acoesFinanceiro';
import AnexosCartao from './AnexosCartao';
import EnviarAnexo from './EnviarAnexo';
import { SalvarQuadro } from './FormularioQuadro';

type Parcela = { id: string; vencimento: string; centavos: number; baixa: string | null; pagoEm: Date | null };
type Anexo = { id: string; nome: string; mime: string; urlExterna: string | null; parcelaId: string | null; arquivoLocal: boolean };
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dataPagamento = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });

function RemoverPagamento() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-label="Remover pagamento" title="Remover pagamento"
    className="grid size-9 shrink-0 place-items-center rounded-lg text-danger-ink hover:bg-danger-soft disabled:opacity-50">
    <Trash2 size={17} aria-hidden="true" />
  </button>;
}

function Formulario({ cartao, operacao, parcela, children }: {
  cartao: string; operacao: string; parcela?: string; children: ReactNode;
}) {
  const [estado, enviar] = useActionState(async (_: { erro: string }, dados: FormData) => {
    dados.set('operacao', operacao);
    if (parcela) dados.set('parcela', parcela);
    return alterarFinanceiroQuadro(cartao, dados);
  }, { erro: '' });
  return <form action={enviar} className="flex flex-wrap items-center gap-2" onSubmit={evento => {
    if (operacao === 'removerPagamento' && !window.confirm('Remover o pagamento desta parcela? Ela voltará a ficar em aberto.')) evento.preventDefault();
  }}>
    {children}
    {estado.erro && <p role="alert" className="w-full text-sm text-danger-ink">{estado.erro}</p>}
  </form>;
}

export default function FinanceiroCartao({ cartao, parcelas, anexos, somenteLeitura, administrador, numeroBling }: {
  cartao: string; parcelas: Parcela[]; anexos: Anexo[]; somenteLeitura: boolean; administrador: boolean; numeroBling: string | null;
}) {
  const total = parcelas.reduce((soma, parcela) => soma + parcela.centavos, 0);
  const pago = parcelas.reduce((soma, parcela) => soma + (parcela.baixa ? parcela.centavos : 0), 0);
  const disponiveis = anexos.filter(anexo => !anexo.parcelaId && anexo.arquivoLocal);
  return <section className="min-w-0 space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5">
    <h2 className="flex items-center gap-2 font-bold"><Banknote size={18} aria-hidden="true" /> Financeiro</h2>
    {parcelas.length ? <>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 rounded-lg bg-surface-soft p-3 text-sm">
        <div><dt className="text-muted">Total</dt><dd className="font-semibold">{moeda.format(total / 100)}</dd></div>
        <div><dt className="text-muted">Pago</dt><dd className="font-semibold text-success-ink">{moeda.format(pago / 100)}</dd></div>
        <div><dt className="text-muted">Em aberto</dt><dd className="font-semibold">{moeda.format((total - pago) / 100)}</dd></div>
      </dl>
      <ol className="divide-y divide-line">
        {parcelas.map((parcela, indice) => {
          const comprovantes = anexos.filter(anexo => anexo.parcelaId === parcela.id);
          const statusPago = parcela.pagoEm ? `Pago em ${dataPagamento.format(parcela.pagoEm)}` : 'Pago pela etiqueta';
          return <li key={parcela.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
              <div>
                <p className="font-semibold">Parcela {indice + 1} · {moeda.format(parcela.centavos / 100)}</p>
                <p className="text-muted">Vencimento em <time dateTime={parcela.vencimento}>{parcela.vencimento.split('-').reverse().join('/')}</time></p>
              </div>
              {parcela.baixa ? <div className="flex min-w-0 items-center gap-1">
                <span title={statusPago} className="grid size-9 shrink-0 place-items-center text-success-ink">
                  <Check size={20} strokeWidth={3} aria-hidden="true" />
                  <span className="sr-only">{statusPago}</span>
                </span>
                {!somenteLeitura && administrador && <Formulario cartao={cartao} operacao="removerPagamento" parcela={parcela.id}>
                  <RemoverPagamento />
                </Formulario>}
              </div> : !somenteLeitura && comprovantes.some(anexo => anexo.arquivoLocal) ? <Formulario cartao={cartao} operacao="baixar" parcela={parcela.id}>
                <SalvarQuadro>Marcar como paga</SalvarQuadro>
              </Formulario> : <span className="text-muted">Em aberto</span>}
            </div>
            {!!comprovantes.length && <AnexosCartao anexos={comprovantes} podeExcluir={administrador && !somenteLeitura} />}
            {!somenteLeitura && <details className="text-sm" onToggle={evento => {
              const painel = evento.currentTarget;
              if (painel.open) painel.querySelector<HTMLElement>('[data-colar-comprovante]')?.focus();
            }}>
              <summary className="cursor-pointer font-semibold text-info-ink">Anexar comprovante</summary>
              <div className="mt-2 space-y-2">
                <EnviarAnexo cartao={cartao} parcela={parcela.id} />
                {!!disponiveis.length && <Formulario cartao={cartao} operacao="vincular" parcela={parcela.id}>
                  <select name="anexo" required defaultValue="" aria-label="Anexo existente para vincular"
                    className="min-w-0 max-w-full rounded-lg border border-line bg-surface-soft px-2 py-2 text-sm">
                    <option value="" disabled>Escolher anexo existente</option>
                    {disponiveis.map(anexo => <option key={anexo.id} value={anexo.id}>{anexo.nome}</option>)}
                  </select>
                  <SalvarQuadro>Vincular</SalvarQuadro>
                </Formulario>}
              </div>
            </details>}
          </li>;
        })}
      </ol>
    </> : <>
      <p className="text-sm text-muted">Sem parcelas no cartão.</p>
      {numeroBling && <Formulario cartao={cartao} operacao="importar">
        <SalvarQuadro>Buscar parcelas no Bling</SalvarQuadro>
      </Formulario>}
    </>}
  </section>;
}
