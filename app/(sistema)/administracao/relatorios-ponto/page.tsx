import type { Metadata } from 'next';
import Link from 'next/link';
import { exigirUsuario } from '@/lib/autorizacao';
import { prisma } from '@/lib/prisma';
import { calcularResumoPonto, montarLinhasPonto, periodoRelatorioPonto } from '@/lib/relatorioPonto';
import EspelhoPonto from '../EspelhoPonto';
import SelecionarRelatorios from './SelecionarRelatorios';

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

  const relatorios = colaboradores.map(colaborador => {
    const { id, nome, cargo, pontos } = colaborador;
    const { linhasParaImpressao, diasUteisIniciais } = montarLinhasPonto(pontos, periodo);
    return { id, nome, cargo, folha: <EspelhoPonto colaborador={colaborador} mes={mesInicialValue}
      resumo={calcularResumoPonto(linhasParaImpressao, diasUteisIniciais, hoje)} /> };
  });

  return <>
    <section className="mx-auto w-full max-w-4xl space-y-5 px-5 pt-5 sm:px-8 sm:pt-8 print:hidden">
      <Link href="/administracao" className="text-sm font-medium text-primary-ink hover:underline">Voltar à Administração</Link>
      <div>
        <h1 className="text-2xl font-bold">Impressão de pontos em massa</h1>
        <p className="mt-1 text-sm text-muted">Imprima ou salve em PDF uma folha A4 por colaborador.</p>
      </div>
    </section>
    <SelecionarRelatorios key={mesInicialValue} relatorios={relatorios} filtro={
        <form method="GET" className="flex flex-wrap items-center gap-2">
          <label htmlFor="mes-relatorios" className="text-sm font-medium">Período</label>
          <input id="mes-relatorios" type="month" name="mes" required key={mesInicialValue} defaultValue={mesInicialValue}
            className="rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm" />
          <button type="submit" className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold">Buscar</button>
        </form>
    } />
  </>;
}
