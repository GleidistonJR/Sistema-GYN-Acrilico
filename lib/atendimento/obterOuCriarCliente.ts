import 'server-only';
import { Prisma } from '@prisma/client';
import { variantesTelefone } from '@/lib/whatsapp/conteudo.mjs';

export async function obterOuCriarCliente(tx: Prisma.TransactionClient, nome: string, telefone: string, usuarioId: string) {
  const variantes = variantesTelefone(telefone);
  const telefones = variantes.flatMap(valor => [valor, valor.slice(1), valor.slice(3), '+' + valor.slice(3)]);
  const jids = variantes.map(valor => valor.slice(1) + '@c.us');
  const chave = variantes.reduce((menor, valor) => valor.length < menor.length ? valor : menor, telefone);

  // Serializa cadastros simultâneos, inclusive para variantes com ou sem o nono dígito.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${chave}, 217))`;
  const [existente] = await tx.$queryRaw<Array<{ id: string; conversaExcluidaEm: Date | null; ultimaMensagemEm: Date | null }>>`
    WITH candidatos AS (
      SELECT id, 2 AS prioridade FROM "Cliente" WHERE telefone IN (${Prisma.join(telefones)})
      UNION ALL
      SELECT "clienteId", CASE WHEN jid = ${jids[0]} THEN 0 ELSE 1 END
      FROM "IdentidadeWhatsApp" WHERE jid IN (${Prisma.join(jids)})
    ), correspondencias AS (
      SELECT id, MIN(prioridade) AS prioridade FROM candidatos GROUP BY id
    )
    SELECT c.id, c."conversaExcluidaEm", c."ultimaMensagemEm"
    FROM correspondencias JOIN "Cliente" c USING (id)
    ORDER BY correspondencias.prioridade, c."ultimaMensagemEm" DESC NULLS LAST,
      (c.telefone = ${telefone}) DESC NULLS LAST, c."createdAt", c.id
    LIMIT 1`;
  if (existente) {
    if (existente.conversaExcluidaEm && !existente.ultimaMensagemEm) {
      await tx.cliente.updateMany({
        where: { id: existente.id, ultimaMensagemEm: null, conversaExcluidaEm: existente.conversaExcluidaEm },
        data: { ultimaMensagemEm: new Date() },
      });
    }
    return { id: existente.id, criado: false };
  }
  const cliente = await tx.cliente.create({
    data: { nome, telefone, responsavelId: usuarioId, atribuicoes: { create: { atorId: usuarioId, novoId: usuarioId } } },
    select: { id: true },
  });
  return { id: cliente.id, criado: true };
}
