import { Prisma } from '@prisma/client';
import { etiquetaTotal } from './etiquetasFinanceiras';
import { prisma } from './prisma';

const intervalo = 15 * 60_000;
const lote = 50;

export async function arquivarEntreguesQuitados() {
  return prisma.$transaction(async tx => {
    const candidatas = Prisma.sql`
      FROM "QuadroCartao" c JOIN "QuadroColuna" l ON l.id = c."colunaId"
      WHERE c."arquivadoEm" IS NULL AND c."excluidoEm" IS NULL AND NOT l.arquivada
        AND lower(btrim(l.nome)) IN ('entregue', 'entregues')
        AND c."entrouEmEntregueEm" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '7 days'
        AND EXISTS (
          SELECT 1 FROM "_QuadroCartaoToQuadroEtiqueta" r JOIN "QuadroEtiqueta" e ON e.id = r."B"
          WHERE r."A" = c.id AND (e.chave = ${etiquetaTotal} OR lower(btrim(e.nome)) = ${etiquetaTotal})
        )
        AND NOT EXISTS (SELECT 1 FROM "QuadroParcela" p WHERE p."cartaoId" = c.id AND p.baixa IS NULL)
        AND (c."contaBlingParcelamentoInterno" IS NULL OR c."quitacaoInternaSincronizadaEm" IS NOT NULL)
    `;
    const selecionadas = await tx.$queryRaw<{ id: string }[]>`
      SELECT c.id ${candidatas}
      ORDER BY c."entrouEmEntregueEm", c.id
      LIMIT ${lote}
      FOR UPDATE OF c SKIP LOCKED
    `;
    if (!selecionadas.length) return 0;
    const selecionadasSql = Prisma.join(selecionadas.map(({ id }) => Prisma.sql`${id}::uuid`));
    const ids = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "QuadroCartao" SET "arquivadoEm" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
      WHERE id IN (SELECT c.id ${candidatas} AND c.id IN (${selecionadasSql}))
      RETURNING id
    `;
    if (ids.length) await tx.quadroComentario.createMany({ data: ids.map(({ id }) => ({
      cartaoId: id, autorId: 'sistema', autor: 'Sistema', atividade: true,
      texto: 'Arquivou automaticamente o cartão quitado após sete dias em Entregue.',
    })) });
    return ids.length;
  }, { timeout: 15_000 });
}

export function iniciarArquivamentoQuadro() {
  let rodando = false;
  let primeiraExecucao = true;
  async function executar() {
    if (rodando) return;
    rodando = true;
    try {
      const total = await arquivarEntreguesQuitados();
      if (primeiraExecucao || total) console.info(`Quadro: ${total} cartões entregues e quitados arquivados.`);
      primeiraExecucao = false;
    } catch (erro) {
      console.error('Falha ao arquivar cartões entregues.', erro instanceof Error ? erro.name : 'Erro');
    } finally {
      rodando = false;
    }
  }
  setTimeout(() => void executar(), 30_000).unref();
  setInterval(() => void executar(), intervalo).unref();
}
