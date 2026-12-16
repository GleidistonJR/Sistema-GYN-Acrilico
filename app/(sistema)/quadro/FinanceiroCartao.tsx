'use client';

import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { Banknote, Check, Clock3, Paperclip, Pencil, Plus, Trash2 } from 'lucide-react';
import { alterarFinanceiroQuadro, editarParcelasQuadro } from './acoesFinanceiro';
import AnexosCartao from './AnexosCartao';
import EnviarAnexo from './EnviarAnexo';
import { SalvarQuadro } from './FormularioQuadro';

type Parcela = { id: string; vencimento: string; centavos: number; baixa: string | null; pagoEm: Date | null };
type Anexo = { id: string; nome: string; mime: string; urlExterna: string | null; parcelaId: string | null; arquivoLocal: boolean };
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dataPagamento = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });
const iconeParcela = 'grid size-8 shrink-0 place-items-center';

function Excluir({ rotulo }: { rotulo: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-label={rotulo} title={rotulo}
    className={`${iconeParcela} rounded-lg text-danger-ink hover:bg-danger-soft disabled:opacity-50`}>
    <Trash2 size={17} aria-hidden="true" />
  </button>;
}

function Formulario({ cartao, operacao, parcela, children, edicao, aoSalvar }: {
  cartao: string; operacao: string; parcela?: string; children: ReactNode; edicao?: boolean; aoSalvar?: () => void;
}) {
  const [estado, enviar] = useActionState(async (_: { erro: string }, dados: FormData) => {
    dados.set('operacao', operacao);
    if (parcela) dados.set('parcela', parcela);
    const resultado = await (edicao ? editarParcelasQuadro : alterarFinanceiroQuadro)(cartao, dados);
    if (!resultado.erro) aoSalvar?.();
    return resultado;
  }, { erro: '' });
  return <form action={enviar} className="flex flex-wrap items-center gap-2" onSubmit={evento => {
    if (operacao === 'removerPagamento' && !window.confirm('Remover o pagamento desta parcela? Ela voltará a ficar em aberto.')) evento.preventDefault();
    if (operacao === 'excluir' && !window.confirm('Excluir esta parcela? O total do cartão será recalculado.')) evento.preventDefault();
  }}>
    {children}
    {estado.erro && <p role="alert" className="w-full text-sm text-danger-ink">{estado.erro}</p>}
  </form>;
}

function CamposParcela({ parcela }: { parcela?: Parcela }) {
  const campo = 'w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm';
  return <>
    {parcela && <input type="hidden" name="centavosAnteriores" value={parcela.centavos} />}
    <label className="min-w-24 flex-1 text-xs text-muted">Valor (R$)
      <input name="valor" inputMode="decimal" required autoFocus className={campo}
        defaultValue={parcela ? (parcela.centavos / 100).toFixed(2).replace('.', ',') : ''} placeholder="0,00" />
    </label>
    {!parcela && <label className="min-w-32 flex-1 text-xs text-muted">Vencimento
      <input name="vencimento" type="date" required className={campo} />
    </label>}
  </>;
}

export default function FinanceiroCartao({ cartao, parcelas, anexos, somenteLeitura, administrador, numeroBling, parcelasEditadas }: {
  cartao: string; parcelas: Parcela[]; anexos: Anexo[]; somenteLeitura: boolean; administrador: boolean; numeroBling: string | null;
  parcelasEditadas: boolean;
}) {
  const [comprovantesAbertos, setComprovantesAbertos] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const painelComprovantes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (comprovantesAbertos && !somenteLeitura) {
      painelComprovantes.current?.querySelector<HTMLElement>('[data-colar-comprovante]')?.focus();
    }
  }, [comprovantesAbertos, somenteLeitura]);
  const total = parcelas.reduce((soma, parcela) => soma + parcela.centavos, 0);
  const pago = parcelas.reduce((soma, parcela) => soma + (parcela.baixa ? parcela.centavos : 0), 0);
  const disponiveis = anexos.filter(anexo => !anexo.parcelaId && anexo.arquivoLocal);
  return <section className="min-w-0 space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5">
    <header className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-bold"><Banknote size={18} aria-hidden="true" /> Financeiro</h2>
      {!somenteLeitura && <button type="button" title="Adicionar parcela" aria-label="Adicionar parcela"
        aria-expanded={editando === 'nova'} onClick={() => setEditando(editando === 'nova' ? null : 'nova')}
        className={`${iconeParcela} rounded-lg text-info-ink hover:bg-surface-muted`}><Plus size={18} aria-hidden="true" /></button>}
    </header>
    {!somenteLeitura && editando === 'nova' && <Formulario cartao={cartao} operacao="adicionar" edicao aoSalvar={() => setEditando(null)}>
      <CamposParcela />
      <SalvarQuadro>Adicionar</SalvarQuadro>
    </Formulario>}
    {parcelas.length ? <>
      <dl className="grid grid-cols-3 divide-x divide-line rounded-lg bg-surface-soft py-3 text-sm [&>div]:min-w-0 [&>div]:px-2 [&>div]:sm:px-3">
        <div><dt className="text-muted">Total</dt><dd className="font-semibold">{moeda.format(total / 100)}</dd></div>
        <div className="text-center"><dt className="text-muted">Pago</dt><dd className="font-semibold text-success-ink">{moeda.format(pago / 100)}</dd></div>
        <div className="text-right"><dt className="text-muted">Em aberto</dt><dd className="font-semibold">{moeda.format((total - pago) / 100)}</dd></div>
      </dl>
      <ol className="divide-y divide-line">
        {parcelas.map((parcela, indice) => {
          const comprovantes = anexos.filter(anexo => anexo.parcelaId === parcela.id);
          const statusPago = parcela.pagoEm ? `Pago em ${dataPagamento.format(parcela.pagoEm)}` : 'Pago pela etiqueta';
          const aberto = comprovantesAbertos === parcela.id;
          const painelId = `comprovantes-${parcela.id}`;
          const rotuloComprovantes = somenteLeitura ? 'Ver comprovantes' : 'Anexar comprovante';
          return <li key={parcela.id} className="space-y-1 py-2">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
              <div className="min-w-0">
                <p className="font-semibold">Parcela {indice + 1} · {moeda.format(parcela.centavos / 100)}</p>
                <p className="text-xs text-muted">Vence em <time dateTime={parcela.vencimento}>{parcela.vencimento.split('-').reverse().join('/')}</time></p>
              </div>
              <div className="ml-auto flex min-w-0 items-center">
                {parcela.baixa ? <span title={statusPago} className={`${iconeParcela} text-success-ink`}>
                  <Check size={20} strokeWidth={3} aria-hidden="true" />
                  <span className="sr-only">{statusPago}</span>
                </span>
                : <span title="Em aberto" className={`${iconeParcela} text-warning-ink`}>
                  <Clock3 size={19} aria-hidden="true" />
                  <span className="sr-only">Em aberto</span>
                </span>}
                {(!somenteLeitura || comprovantes.length > 0) && <button type="button" title={rotuloComprovantes}
                  aria-label={rotuloComprovantes} aria-expanded={aberto} aria-controls={aberto ? painelId : undefined}
                  onClick={() => setComprovantesAbertos(aberto ? null : parcela.id)}
                  className={`${iconeParcela} relative rounded-lg text-info-ink hover:bg-surface-muted ${aberto ? 'bg-info-soft' : ''}`}>
                  <Paperclip size={17} aria-hidden="true" />
                  {!!comprovantes.length && <span aria-label={`${comprovantes.length} comprovante(s)`}
                    className="absolute right-0.5 top-0 rounded-sm bg-surface px-0.5 text-[10px] leading-3">{comprovantes.length}</span>}
                </button>}
                {parcela.baixa && !somenteLeitura && administrador && <Formulario cartao={cartao} operacao="removerPagamento" parcela={parcela.id}>
                  <Excluir rotulo="Remover pagamento" />
                </Formulario>}
                {!somenteLeitura && <button type="button" aria-label={`Editar parcela ${indice + 1}`} title="Editar parcela"
                  aria-expanded={editando === parcela.id} onClick={() => setEditando(editando === parcela.id ? null : parcela.id)}
                  className={`${iconeParcela} rounded-lg text-info-ink hover:bg-surface-muted`}><Pencil size={16} aria-hidden="true" /></button>}
                {!parcela.baixa && !somenteLeitura && comprovantes.some(anexo => anexo.arquivoLocal) && <Formulario cartao={cartao} operacao="baixar" parcela={parcela.id}>
                  <SalvarQuadro>Marcar como paga</SalvarQuadro>
                </Formulario>}
              </div>
            </div>
            {!somenteLeitura && editando === parcela.id && <div className="space-y-2 rounded-lg bg-surface-soft p-2">
              <Formulario cartao={cartao} operacao="editar" parcela={parcela.id} edicao aoSalvar={() => setEditando(null)}>
                <CamposParcela parcela={parcela} />
                <SalvarQuadro>Salvar</SalvarQuadro>
              </Formulario>
              {!parcela.baixa && !comprovantes.length && <Formulario cartao={cartao} operacao="excluir" parcela={parcela.id} edicao aoSalvar={() => setEditando(null)}>
                <Excluir rotulo="Excluir parcela" />
              </Formulario>}
            </div>}
            {aberto && <div id={painelId} ref={painelComprovantes} className="space-y-2 rounded-lg bg-surface-soft p-2">
              {!!comprovantes.length && <AnexosCartao anexos={comprovantes} podeExcluir={administrador && !somenteLeitura} />}
              {!somenteLeitura && <>
                <EnviarAnexo cartao={cartao} parcela={parcela.id} />
                {!!disponiveis.length && <Formulario cartao={cartao} operacao="vincular" parcela={parcela.id}>
                  <select name="anexo" required defaultValue="" aria-label="Anexo existente para vincular"
                    className="min-w-0 max-w-full rounded-lg border border-line bg-surface-soft px-2 py-2 text-sm">
                    <option value="" disabled>Escolher anexo existente</option>
                    {disponiveis.map(anexo => <option key={anexo.id} value={anexo.id}>{anexo.nome}</option>)}
                  </select>
                  <SalvarQuadro>Vincular</SalvarQuadro>
                </Formulario>}
              </>}
            </div>}
          </li>;
        })}
      </ol>
    </> : <>
      <p className="text-sm text-muted">Sem parcelas no cartão.</p>
      {numeroBling && !parcelasEditadas && <Formulario cartao={cartao} operacao="importar">
        <SalvarQuadro>Buscar parcelas no Bling</SalvarQuadro>
      </Formulario>}
    </>}
  </section>;
}
