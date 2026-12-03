import { permite, PERFIS_ATENDIMENTO } from '@/lib/permissoes';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { obterUsuarioSessao } from '@/lib/sessao';
import { mesmaOrigem, privado } from '@/lib/whatsapp/acesso';

export async function POST(request: Request) {
  if (!mesmaOrigem(request)) return new Response(null, { status: 403 });
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_ATENDIMENTO, usuario.role)) return new Response(null, { status: 401 });
  const body = await request.text();
  if (body.length > 6000) return new Response(null, { status: 400 });
  let ids: unknown;
  let falhas: unknown;
  try { ({ ids, falhas } = JSON.parse(body)); } catch { return new Response(null, { status: 400 }); }
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 || ids.some(id => typeof id !== 'string' || id.length > 100)) return new Response(null, { status: 400 });
  const falharam = Array.isArray(falhas) ? ids.filter(id => falhas.includes(id)) as string[] : [];
  // No WhatsApp network call here. The worker consumes only expired/requested entries.
  const fotos = await prisma.$transaction(async tx => {
    const changed = await tx.$executeRaw(Prisma.sql`
      INSERT INTO "FotoContato" ("clienteId") SELECT c.id FROM "Cliente" c
      WHERE c.id IN (${Prisma.join(ids as string[])}) AND (c."conversaExcluidaEm" IS NULL OR c."ultimaMensagemEm" IS NOT NULL)
      ON CONFLICT ("clienteId") DO UPDATE SET pendente = TRUE
      WHERE NOT "FotoContato".pendente AND (
        "FotoContato"."consultadaEm" < NOW() - INTERVAL '24 hours'
        ${falharam.length ? Prisma.sql`OR (
          "FotoContato"."clienteId" IN (${Prisma.join(falharam)}) AND "FotoContato".url IS NOT NULL
          AND "FotoContato"."consultadaEm" < NOW() - INTERVAL '1 hour'
        )` : Prisma.empty}
      )
    `);
    if (changed) await tx.$queryRaw`SELECT pg_notify('whatsapp_fotos', '')::text`;
    return tx.$queryRaw<Array<{ id: string; url: string | null; pendente: boolean }>>(Prisma.sql`
      SELECT c.id, f.url, COALESCE(f.pendente, FALSE) AS pendente FROM "Cliente" c
      LEFT JOIN "FotoContato" f ON f."clienteId" = c.id
      WHERE c.id IN (${Prisma.join(ids as string[])})
    `);
  });
  return Response.json({ fotos }, { headers: privado });
}
