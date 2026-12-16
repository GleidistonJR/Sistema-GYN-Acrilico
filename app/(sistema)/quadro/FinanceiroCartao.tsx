'use client';

import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { Banknote, Check, Clock3, CloudUpload, Paperclip, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { alterarFinanceiroQuadro, conferirTotalFinanceiroBling, editarParcelasQuadro, reparcelarNoBling, sincronizarPedidoQuadro } from './acoesFinanceiro';
import AnexosCartao from './AnexosCartao';
import EnviarAnexo from './EnviarAnexo';
import { SalvarQuadro } from './FormularioQuadro';

type Parcela = { id: string; vencimento: string; centavos: number; baixa: string | null; pagoEm: Date | null;
  contaReceberBling: string | null; formaBling: string | null };
type Anexo = { id: string; nome: string; mime: string; urlExterna: string | null; parcelaId: string | null; arquivoLocal: boolean };
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dataPagamento = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });
const iconeParcela = 'grid size-8 shrink-0 place-items-center';
type AjusteInicial = { total: number; vencimento: string; formas: { id: number; descricao: string }[] };

function SincronizarBling({ cartao, abrirAjuste }: { cartao: string; abrirAjuste: (ajuste: AjusteInicial) => void }) {
  const [estado, sincronizar, pendente] = useActionState<{ erro?: string; mensagem?: string }>(async () => {
    const resultado = await sincronizarPedidoQuadro(cartao);
    if (resultado.ajuste) abrirAjuste(resultado.ajuste);
    return resultado;
  }, {});
  return <form action={sincronizar} className="space-y-1">
    <button type="submit" disabled={pendente} className="inline-flex items-center gap-1.5 text-sm font-semibold text-info-ink hover:underline disabled:opacity-50">
      <RefreshCw size={14} aria-hidden="true" className={pendente ? 'animate-spin' : undefined} />
      {pendente ? 'Sincronizando…' : 'Sincronizar com Bling'}
    </button>
    {estado.erro && <p role="alert" className="text-xs text-danger-ink">{estado.erro}</p>}
    {estado.mensagem && <p role="status" className="text-xs text-success-ink">{estado.mensagem}</p>}
  </form>;
}

function ReajustarParcelas({ cartao, parcelas, fechar, ajuste }: {
  cartao: string; parcelas: Parcela[]; fechar: () => void; ajuste?: AjusteInicial;
}) {
  const formas = ajuste?.formas.map(f => ({ id: String(f.id), descricao: f.descricao }))
    ?? [...new Set(parcelas.flatMap(p => p.formaBling ?? []))].map(id => ({ id, descricao: `Forma #${id}` }));
  const [linhas, setLinhas] = useState(() => ajuste ? [{
    id: 'primeira', vencimento: ajuste.vencimento, valor: (ajuste.total / 100).toFixed(2).replace('.', ','),
    forma: formas.length === 1 ? formas[0].id : '',
  }] : parcelas.map(p => ({
    id: p.id, vencimento: p.vencimento, valor: (p.centavos / 100).toFixed(2).replace('.', ','), forma: p.formaBling ?? '',
  })));
  const [estado, salvar, pendente] = useActionState(async (_: { erro: string }, dados: FormData) => {
    const resultado = await reparcelarNoBling(cartao, dados);
    if (!resultado.erro) fechar();
    return resultado;
  }, { erro: '' });
  const campo = 'min-w-0 rounded-lg border border-line bg-surface px-2 py-1.5 text-sm';
  return <form action={salvar} className="space-y-2 rounded-lg border border-line p-2">
    <input type="hidden" name="revisao" value={JSON.stringify(parcelas.map(p => [p.id, p.centavos, p.vencimento, p.formaBling]))} />
    {ajuste && <input type="hidden" name="inicial" value="1" />}
    {linhas.map((linha, i) => <div key={linha.id} className="flex flex-wrap items-center gap-1.5">
      <input className={`${campo} w-24`} aria-label={`Valor da parcela ${i + 1}`} name="valor" inputMode="decimal" required value={linha.valor}
        onChange={evento => setLinhas(linhas.map(l => l.id === linha.id ? { ...l, valor: evento.target.value } : l))} />
      <input className={campo} aria-label={`Vencimento da parcela ${i + 1}`} name="vencimento" type="date" required value={linha.vencimento}
        onChange={evento => setLinhas(linhas.map(l => l.id === linha.id ? { ...l, vencimento: evento.target.value } : l))} />
      {formas.length === 1 ? <input type="hidden" name="forma" value={formas[0].id} />
        : <select className={campo} aria-label={`Forma da parcela ${i + 1}`} name="forma" required value={linha.forma}
          onChange={evento => setLinhas(linhas.map(l => l.id === linha.id ? { ...l, forma: evento.target.value } : l))}>
          <option value="" disabled>Forma no Bling</option>
          {formas.map(forma => <option key={forma.id} value={forma.id}>{forma.descricao}</option>)}
        </select>}
      <button type="button" title="Excluir do plano" aria-label={`Excluir parcela ${i + 1} do plano`}
        disabled={linhas.length === 1 || pendente} onClick={() => setLinhas(linhas.filter(l => l.id !== linha.id))}
        className={`${iconeParcela} text-danger-ink disabled:opacity-40`}><Trash2 size={16} aria-hidden="true" /></button>
    </div>)}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={linhas.length >= 50 || pendente || !formas.length}
        onClick={() => setLinhas([...linhas, { id: crypto.randomUUID(), vencimento: linhas.at(-1)?.vencimento ?? '', valor: '', forma: formas.length === 1 ? formas[0].id : '' }])}
        className="text-sm font-semibold text-info-ink disabled:opacity-50">Adicionar parcela</button>
      <SalvarQuadro>Salvar no Bling</SalvarQuadro>
      <button type="button" disabled={pendente} onClick={fechar} className="text-sm text-muted">Cancelar</button>
    </div>
    {estado.erro && <p role="alert" className="text-sm text-danger-ink">{estado.erro}</p>}
  </form>;
}

function ModalParcelasBling({ cartao, parcelas, ajuste, fechar }: {
  cartao: string; parcelas: Parcela[]; ajuste: AjusteInicial; fechar: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const elemento = dialogo.current;
    if (elemento && !elemento.open) elemento.showModal();
    return () => elemento?.close();
  }, []);
  return <dialog ref={dialogo} aria-label="Ajustar parcelas do Bling" onCancel={evento => { evento.preventDefault(); fechar(); }}
    className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl border border-line bg-surface p-4 text-foreground backdrop:bg-black/50">
    <h3 className="font-semibold">Ajustar parcelas do Bling</h3>
    <p className="mb-3 text-sm text-muted">Total da venda: {moeda.format(ajuste.total / 100)}</p>
    <ReajustarParcelas cartao={cartao} parcelas={parcelas} fechar={fechar} ajuste={ajuste} />
  </dialog>;
}

function BaixarPagamento() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending}
    className="min-h-9 rounded-lg border border-success-ink/40 bg-success-soft px-3 py-1.5 text-sm font-semibold text-success-ink hover:border-success-ink disabled:opacity-60">
    {pending ? 'Baixando…' : 'Baixar pagamento'}
  </button>;
}

function ConferirTotalBling({ cartao, total }: { cartao: string; total: number }) {
  const [estado, conferir, pendente] = useActionState<{ total?: number; erro?: string }>(
    () => conferirTotalFinanceiroBling(cartao), {});
  const totalBling = estado.total;
  const diferenca = totalBling === undefined ? 0 : total - totalBling;
  return <form action={conferir} className="space-y-1">
    <button type="submit" disabled={pendente} className="text-xs font-semibold text-info-ink hover:underline disabled:opacity-50">
      {pendente ? 'Conferindo…' : 'Conferir total no Bling'}
    </button>
    {estado.erro && <p role="alert" className="text-xs text-danger-ink">{estado.erro}</p>}
    {totalBling !== undefined && <p role="status" className={`text-xs ${diferenca ? 'text-warning-ink' : 'text-success-ink'}`}>
      {diferenca === 0 ? 'As parcelas fecham com o total do pedido no Bling.'
        : `Pedido no Bling: ${moeda.format(totalBling / 100)}. ${diferenca > 0 ? 'As parcelas excedem o pedido em' : 'Faltam'} ${moeda.format(Math.abs(diferenca) / 100)}${diferenca > 0 ? '.' : ' nas parcelas.'}`}
    </p>}
    {!!diferenca && <a className="block text-xs text-info-ink hover:underline" href={`/api/quadro/cartao/${cartao}/bling`}
      target="_blank" rel="noopener noreferrer">Abrir pedido para ajustar itens e preços</a>}
  </form>;
}

function Excluir({ rotulo }: { rotulo: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-label={rotulo} title={rotulo}
    className={`${iconeParcela} rounded-lg text-danger-ink hover:bg-danger-soft disabled:opacity-50`}>
    <Trash2 size={17} aria-hidden="true" />
  </button>;
}

function EnviarRecebimento() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-label="Sincronizar recebimento no Bling" title="Sincronizar recebimento no Bling"
    className={`${iconeParcela} rounded-lg text-info-ink hover:bg-surface-muted disabled:opacity-50`}>
    <CloudUpload size={17} aria-hidden="true" />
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
    if (operacao === 'removerPagamento' && !window.confirm('Estornar o recebimento desta parcela? Se a conta já tiver sido removida no Bling, a baixa será removida do cartão após a conferência.')) evento.preventDefault();
    if (operacao === 'excluir' && !window.confirm('Excluir esta parcela? O total do cartão será recalculado.')) evento.preventDefault();
    if (operacao === 'enviarRecebimento' && !window.confirm('Confirmar o envio desta baixa para Contas a Receber no Bling?')) evento.preventDefault();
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

export default function FinanceiroCartao({ cartao, parcelas, anexos, somenteLeitura, administrador, numeroBling, integrarRecebimentos }: {
  cartao: string; parcelas: Parcela[]; anexos: Anexo[]; somenteLeitura: boolean; administrador: boolean; numeroBling: string | null;
  integrarRecebimentos: boolean;
}) {
  const [comprovantesAbertos, setComprovantesAbertos] = useState<string | null>(null);
  const [ajusteInicial, setAjusteInicial] = useState<AjusteInicial | null>(null);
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
  const planoIntegrado = integrarRecebimentos && Boolean(numeroBling);
  return <section className="min-w-0 space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5">
    <header className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-bold"><Banknote size={18} aria-hidden="true" /> Financeiro</h2>
      {!somenteLeitura && planoIntegrado && !!parcelas.length && <button type="button"
        onClick={() => setEditando(editando === 'plano' ? null : 'plano')} className="text-sm font-semibold text-info-ink">Reajustar parcelas</button>}
      {!somenteLeitura && !planoIntegrado && <button type="button" title="Adicionar parcela" aria-label="Adicionar parcela"
        aria-expanded={editando === 'nova'} onClick={() => setEditando(editando === 'nova' ? null : 'nova')}
        className={`${iconeParcela} rounded-lg text-info-ink hover:bg-surface-muted`}><Plus size={18} aria-hidden="true" /></button>}
    </header>
    {!somenteLeitura && numeroBling && <SincronizarBling key={numeroBling} cartao={cartao} abrirAjuste={setAjusteInicial} />}
    {!somenteLeitura && ajusteInicial && <ModalParcelasBling cartao={cartao} parcelas={parcelas} ajuste={ajusteInicial} fechar={() => setAjusteInicial(null)} />}
    {!somenteLeitura && editando === 'plano' && <ReajustarParcelas cartao={cartao} parcelas={parcelas} fechar={() => setEditando(null)} />}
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
      {numeroBling && <ConferirTotalBling key={total} cartao={cartao} total={total} />}
      <ol className="divide-y divide-line">
        {parcelas.map((parcela, indice) => {
          const comprovantes = anexos.filter(anexo => anexo.parcelaId === parcela.id);
          const statusPago = parcela.contaReceberBling ? 'Pago e confirmado no Bling'
            : parcela.pagoEm ? `Pago em ${dataPagamento.format(parcela.pagoEm)}` : 'Pago pela etiqueta';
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
                  <Excluir rotulo={parcela.contaReceberBling ? 'Estornar recebimento' : 'Remover pagamento'} />
                </Formulario>}
                {integrarRecebimentos && !somenteLeitura && parcela.baixa === 'manual' && !parcela.contaReceberBling
                  && comprovantes.some(anexo => anexo.arquivoLocal) && <Formulario cartao={cartao} operacao="enviarRecebimento" parcela={parcela.id}>
                  <EnviarRecebimento />
                </Formulario>}
                {!somenteLeitura && !planoIntegrado && <button type="button" aria-label={`Editar parcela ${indice + 1}`} title="Editar parcela"
                  aria-expanded={editando === parcela.id} onClick={() => setEditando(editando === parcela.id ? null : parcela.id)}
                  className={`${iconeParcela} rounded-lg text-info-ink hover:bg-surface-muted`}><Pencil size={16} aria-hidden="true" /></button>}
                {!parcela.baixa && !somenteLeitura && comprovantes.some(anexo => anexo.arquivoLocal) && <Formulario cartao={cartao} operacao="baixar" parcela={parcela.id}>
                  <BaixarPagamento />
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
              {!!comprovantes.length && <AnexosCartao anexos={comprovantes} podeExcluir={!somenteLeitura} />}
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
      {!numeroBling && !somenteLeitura && <p className="text-xs text-muted">Para vincular uma venda do Bling, comece o título com o número do pedido.</p>}
    </>}
  </section>;
}
