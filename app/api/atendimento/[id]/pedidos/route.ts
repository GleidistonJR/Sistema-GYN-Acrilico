import { prisma } from '@/lib/prisma';
import { acessoConversa, privado } from '@/lib/whatsapp/acesso';
import { telefonePedido } from '@/lib/integracoes/pedidosCliente.mjs';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const acesso = await acessoConversa(id);
  if (!acesso) return Response.json({ erro: 'Conversa indisponível.' }, { status: 403, headers: privado });
  const telefone = telefonePedido(acesso.cliente.telefone);
  if (!telefone) return Response.json({ pedidos: [], mais: false, semTelefone: true }, { headers: privado });
  const offset = Number(new URL(request.url).searchParams.get('offset') ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return Response.json({ erro: 'Página inválida.' }, { status: 400, headers: privado });
  const registros = await prisma.pedidoCliente.findMany({
    where: { telefone },
    orderBy: [{ criadoEm: 'desc' }, { cartao: 'desc' }],
    select: { cartao: true, titulo: true, resumo: true, criadoEm: true },
    skip: offset,
    take: 31,
  });
  return Response.json({ pedidos: registros.slice(0, 30), mais: registros.length > 30 }, { headers: privado });
}
