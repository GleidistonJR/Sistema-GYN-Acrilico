import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { listarVendedoresQuadro, responsaveisSistemaQuadro, responsaveisVisiveisQuadro } from '@/lib/vendedoresQuadro';
import type { ResponsavelQuadro } from '@/lib/quadro';

const quantidadePagina = 20;
const resumo = {
  id: true, titulo: true, entregaEm: true, concluido: true, responsaveisSistema: true, responsavelIds: true, responsaveisTrello: true,
  coluna: { select: { nome: true } },
  etiquetas: { select: { id: true, nome: true, cor: true }, orderBy: { nome: 'asc' } },
  _count: { select: { comentarios: { where: { atividade: false } }, anexos: true } },
} as const;

export type CartaoResumido = {
  id: string; titulo: string; entregaEm: string | null; coluna: { nome: string }; espelho: boolean;
  etiquetas: { id: string; nome: string; cor: string }[];
  responsaveis: ResponsavelQuadro[];
  concluido: boolean;
  _count: { comentarios: number; anexos: number };
};
export type PaginaColuna = { cartoes: CartaoResumido[]; total: number };

function rankingCartoesQuadro(usuarioId: string, coluna?: string) {
  const filtroColuna = coluna ? Prisma.sql`AND lista.id = ${coluna}::uuid` : Prisma.empty;
  return Prisma.sql`
    WITH exibicoes AS (
      SELECT id AS cartao, "colunaId" AS coluna, FALSE AS espelho FROM "QuadroCartao"
      UNION ALL
      SELECT "cartaoId", "colunaId", TRUE FROM "QuadroEspelho"
    ), ordenados AS (
      SELECT x.*, count(*) OVER (PARTITION BY x.coluna)::int AS total,
        row_number() OVER (PARTITION BY x.coluna ORDER BY
          (u."quadroOrdenacaoColunas" -> x.coluna::text ->> x.cartao::text)::int ASC NULLS LAST,
          CASE WHEN o.ordem = 'antigos' THEN c."criadoEm" END ASC,
          CASE WHEN o.ordem = 'nome' THEN lower(translate(c.titulo,
            'ÁÀÃÂÄÉÈÊËÍÌÎÏÓÒÕÔÖÚÙÛÜÇáàãâäéèêëíìîïóòõôöúùûüç',
            'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc')) END ASC,
          CASE WHEN o.ordem = 'entrega' THEN c."entregaEm" END ASC NULLS LAST,
          CASE WHEN o.ordem = 'entregaAntiga' THEN c."entregaEm" END DESC NULLS LAST,
          c."criadoEm" DESC, c.id) AS posicao
      FROM exibicoes x
      JOIN "QuadroCartao" c ON c.id = x.cartao
      JOIN "QuadroColuna" lista ON lista.id = x.coluna
      JOIN "QuadroColuna" original ON original.id = c."colunaId"
      JOIN "User" u ON u.id = ${usuarioId}
      CROSS JOIN LATERAL (SELECT u."quadroOrdenacaoColunas" ->> x.coluna::text AS ordem) o
      WHERE c."arquivadoEm" IS NULL AND c."excluidoEm" IS NULL AND NOT lista.arquivada AND NOT original.arquivada ${filtroColuna}
    )
  `;
}

export async function idsOrdenadosDaColuna(tx: Prisma.TransactionClient, usuarioId: string, coluna: string) {
  const linhas = await tx.$queryRaw<{ cartao: string }[]>`
    ${rankingCartoesQuadro(usuarioId, coluna)}
    SELECT cartao FROM ordenados ORDER BY posicao
  `;
  return linhas.map(linha => linha.cartao);
}

export async function listarCartoesQuadro(usuarioId: string, coluna?: string, inicio = 0) {
  const linhas = await prisma.$queryRaw<{ cartao: string; coluna: string; espelho: boolean; total: number }[]>`
    ${rankingCartoesQuadro(usuarioId, coluna)}
    SELECT cartao, coluna, espelho, total FROM ordenados WHERE posicao > ${inicio} AND posicao <= ${inicio + quantidadePagina}
    ORDER BY coluna, posicao
  `;
  const cartoes = await prisma.quadroCartao.findMany({
    where: { id: { in: [...new Set(linhas.map(linha => linha.cartao))] } }, select: resumo,
  });
  const [pessoas, equipe] = await Promise.all([
    responsaveisSistemaQuadro([...new Set(cartoes.flatMap(cartao => cartao.responsaveisSistema))]),
    cartoes.some(cartao => cartao.responsaveisTrello.length) ? listarVendedoresQuadro() : [],
  ]);
  const porId = new Map(cartoes.map(cartao => [cartao.id, cartao]));
  const paginas = new Map<string, PaginaColuna>();
  for (const linha of linhas) {
    const pagina = paginas.get(linha.coluna) ?? { cartoes: [], total: linha.total };
    paginas.set(linha.coluna, pagina);
    const cartao = porId.get(linha.cartao);
    if (!cartao) continue;
    pagina.cartoes.push({
      id: cartao.id, titulo: cartao.titulo, coluna: cartao.coluna, espelho: linha.espelho,
      entregaEm: cartao.entregaEm?.toISOString() ?? null, concluido: cartao.concluido, etiquetas: cartao.etiquetas, _count: cartao._count,
      responsaveis: responsaveisVisiveisQuadro(cartao, pessoas, equipe),
    });
  }
  return paginas;
}
