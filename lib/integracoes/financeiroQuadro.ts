import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { etiquetaEntrada, etiquetaTotal, tipoEtiquetaFinanceira } from '@/lib/etiquetasFinanceiras';
import { bling, tokenBling } from './bling';
import { numeroPedido } from './pedidosCliente.mjs';

const etiquetasFinanceiras = [etiquetaEntrada, etiquetaTotal];
const campos = { chave: true, nome: true } as const;

export async function bloquearFinanceiro(tx: Prisma.TransactionClient, id: string) {
  const [cartao] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "QuadroCartao" WHERE id = ${id}::uuid AND "arquivadoEm" IS NULL FOR UPDATE`;
  if (!cartao) throw new Error('Cartão indisponível para edição.');
}

export async function aplicarEtiquetasDePagamento(tx: Prisma.TransactionClient, cartaoId: string) {
  const parcelas = await tx.quadroParcela.findMany({ where: { cartaoId }, orderBy: [{ vencimento: 'asc' }, { ordem: 'asc' }], select: { baixa: true } });
  const chaves = [
    ...(parcelas.length > 1 && parcelas[0].baixa ? [etiquetaEntrada] : []),
    ...(parcelas.length && parcelas.every(parcela => parcela.baixa) ? [etiquetaTotal] : []),
  ];
  const atuais = await tx.quadroEtiqueta.findMany({
    where: { cartoes: { some: { id: cartaoId } }, OR: [
      { chave: { in: etiquetasFinanceiras } }, { nome: { in: etiquetasFinanceiras, mode: 'insensitive' } },
    ] }, select: { id: true, ...campos },
  });
  const remover = atuais.filter(etiqueta => {
    const chave = tipoEtiquetaFinanceira(etiqueta) === 'entrada' ? etiquetaEntrada : etiquetaTotal;
    return !chaves.includes(chave);
  });
  if (remover.length) await tx.quadroCartao.update({
    where: { id: cartaoId }, data: { etiquetas: { disconnect: remover.map(({ id }) => ({ id })) } },
  });
  for (const chave of chaves) {
    if (atuais.some(etiqueta => tipoEtiquetaFinanceira(etiqueta) === (chave === etiquetaEntrada ? 'entrada' : 'total'))) continue;
    const etiqueta = await tx.quadroEtiqueta.upsert({
      where: { chave }, update: {}, create: { chave, nome: chave.toUpperCase(), cor: chave === etiquetaTotal ? 'green' : 'yellow' },
      select: { id: true },
    });
    await tx.quadroCartao.update({ where: { id: cartaoId }, data: { etiquetas: { connect: { id: etiqueta.id } } } });
  }
}

type ParcelaBling = { dataVencimento?: string; valor?: number; formaPagamento?: { id?: number } };

export async function importarParcelasQuadro(id: string, token?: string) {
  const cartao = await prisma.quadroCartao.findUnique({ where: { id },
    select: { titulo: true, parcelasEditadas: true, _count: { select: { parcelas: true } } } });
  if (!cartao) return false;
  if (cartao._count.parcelas) return true;
  if (cartao.parcelasEditadas) return false;
  const numero = numeroPedido(cartao.titulo.split(/[-–—]/, 1)[0]);
  if (!numero) {
    await prisma.quadroCartao.updateMany({ where: { id, titulo: cartao.titulo }, data: { financeiroConsultadoEm: new Date() } });
    return false;
  }
  const acesso = token ?? await tokenBling();
  const envio = await prisma.envioVenda.findFirst({
    where: { quadroCartaoId: id, etapa: 'CONCLUIDO', blingNumero: BigInt(numero), blingId: { gt: 0 } },
    orderBy: { criadoEm: 'desc' }, select: { blingId: true },
  });
  let idBling = envio?.blingId?.toString();
  if (!idBling) {
    const pedidos = await bling<{ id: number; numero: number }[]>(acesso, '/pedidos/vendas?' + new URLSearchParams({ numero, limite: '2' }));
    const ids = new Set(pedidos.filter(p => String(p.numero) === numero && Number.isSafeInteger(p.id) && p.id > 0).map(p => p.id));
    if (ids.size === 1) idBling = String([...ids][0]);
  }
  const dados = idBling ? await bling<{ numero: number; parcelas?: ParcelaBling[] }>(acesso, '/pedidos/vendas/' + idBling) : null;
  const parcelas = dados && String(dados.numero) === numero && Array.isArray(dados.parcelas) ? dados.parcelas : [];
  const registros = parcelas.map(parcela => ({
    vencimento: parcela.dataVencimento ?? '',
    centavos: typeof parcela.valor === 'number' ? Math.round(parcela.valor * 100) : NaN,
    formaBling: parcela.formaPagamento?.id ? String(parcela.formaPagamento.id) : null,
  }));
  if (registros.some(p => !/^\d{4}-\d{2}-\d{2}$/.test(p.vencimento)
    || !Number.isSafeInteger(p.centavos) || p.centavos <= 0 || p.centavos > 2147483647)) {
    throw new Error('O Bling retornou parcelas com dados inválidos.');
  }
  registros.sort((a, b) => a.vencimento.localeCompare(b.vencimento));

  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "QuadroCartao" WHERE id = ${id}::uuid FOR UPDATE`;
    const atual = await tx.quadroCartao.findUnique({ where: { id },
      select: { titulo: true, parcelasEditadas: true, etiquetas: { select: campos }, _count: { select: { parcelas: true } } } });
    if (!atual || numeroPedido(atual.titulo.split(/[-–—]/, 1)[0]) !== numero) return false;
    if (atual._count.parcelas) return true;
    if (atual.parcelasEditadas) return false;
    const tipos = atual.etiquetas.map(tipoEtiquetaFinanceira);
    if (registros.length) await tx.quadroParcela.createMany({
      data: registros.map((parcela, ordem) => ({
        ...parcela, cartaoId: id, ordem,
        baixa: tipos.includes('total') || (ordem === 0 && tipos.includes('entrada')) ? 'etiqueta' : null,
      })),
    });
    await tx.quadroCartao.update({ where: { id }, data: { financeiroConsultadoEm: new Date() } });
    return registros.length > 0;
  });
}

export async function importarLoteFinanceiroQuadro() {
  const cartoes = await prisma.quadroCartao.findMany({
    where: { parcelasEditadas: false, parcelas: { none: {} }, OR: [
      { financeiroConsultadoEm: null }, { financeiroConsultadoEm: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
    ], etiquetas: { some: { OR: [
      { chave: { in: etiquetasFinanceiras } }, { nome: { in: etiquetasFinanceiras, mode: 'insensitive' } },
    ] } } },
    orderBy: [{ financeiroConsultadoEm: { sort: 'asc', nulls: 'first' } }, { arquivadoEm: { sort: 'desc', nulls: 'first' } },
      { criadoEm: 'desc' }, { id: 'asc' }],
    take: 10, select: { id: true },
  });
  if (!cartoes.length) return 0;
  const token = await tokenBling();
  let importados = 0;
  for (const { id } of cartoes) {
    if (await importarParcelasQuadro(id, token)) importados++;
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
  return importados;
}
