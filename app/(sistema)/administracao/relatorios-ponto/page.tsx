import type { Metadata } from 'next';
import Link from 'next/link';
import { exigirUsuario } from '@/lib/autorizacao';
import { prisma } from '@/lib/prisma';
import { calcularResumoPonto, montarLinhasPonto, periodoRelatorioPonto } from '@/lib/relatorioPonto';
import BotaoImprimir from '../BotaoImprimir';
import EspelhoPonto from '../EspelhoPonto';

export const metadata: Metadata = { title: 'Impressão de pontos em massa' };

export default async function RelatoriosPonto({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await exigirUsuario(['ADMIN']);
  const periodo = periodoRelatorioPonto((await searchParams).mes);
  const { inicioMes, fimMes, mesInicialValue, hoje } = periodo;
  const colaboradores = await prisma.colaborador.findMany({
    where: { OR: [{ inativadoEm: null }, { inativadoEm: { gte: inicioMes } }] },
    orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    select: {
      id: true, nome: true, cpf: true, cargo: true,
      pontos: {
        where: { dataHora: { gte: inicioMes, lte: fimMes } },
        orderBy: { dataHora: 'asc' },
        select: { dataHora: true, tipo: true },
      },
    },
  });

  return <>
    <section className="mx-auto w-full max-w-4xl space-y-5 p-5 sm:p-8 print:hidden">
      <Link href="/administracao" className="text-sm font-medium text-primary-ink hover:underline">Voltar à Administração</Link>
      <div>
        <h1 className="text-2xl font-bold">Impressão de pontos em massa</h1>
        <p className="mt-1 text-sm text-muted">Imprima ou salve em PDF uma folha A4 por colaborador.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <form method="GET" className="flex flex-wrap items-center gap-2">
          <label htmlFor="mes-relatorios" className="text-sm font-medium">Período</label>
          <input id="mes-relatorios" type="month" name="mes" required key={mesInicialValue} defaultValue={mesInicialValue}
            className="rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm" />
          <button type="submit" className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold">Buscar</button>
        </form>
        {colaboradores.length > 0 && <BotaoImprimir rotulo="Imprimir todos" />}
      </div>
      {colaboradores.length ? <>
        <p className="text-sm font-semibold">{colaboradores.length} colaborador(es)</p>
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {colaboradores.map(({ id, nome, cargo }) => <li key={id} className="flex flex-wrap justify-between gap-2 px-4 py-2 text-sm">
            <span>{nome}</span><span className="text-muted">{cargo}</span>
          </li>)}
        </ul>
      </> : <p className="text-sm text-muted">Nenhum colaborador para imprimir neste período.</p>}
    </section>
    {colaboradores.map(colaborador => {
      const { linhasParaImpressao, diasUteisIniciais } = montarLinhasPonto(colaborador.pontos, periodo);
      return <EspelhoPonto key={colaborador.id} colaborador={colaborador} mes={mesInicialValue}
        resumo={calcularResumoPonto(linhasParaImpressao, diasUteisIniciais, hoje)} />;
    })}
  </>;
}
