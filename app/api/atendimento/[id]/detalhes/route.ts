import { listarOperadoresAtendimento } from '@/lib/atendimento/operadores';
import { prisma } from '@/lib/prisma';
import { acessoConversa, privado } from '@/lib/whatsapp/acesso';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const acesso = await acessoConversa(id);
  if (!acesso) return new Response(null, { status: 403 });
  const cliente = { id, nome: acesso.cliente.nome, telefone: acesso.cliente.telefone, responsavelId: acesso.cliente.responsavelId };
  if (new URL(request.url).searchParams.has('resumo')) return Response.json({ cliente }, { headers: privado });
  const [etiquetas, selecionadas, operadores] = await Promise.all([
    prisma.etiqueta.findMany({ orderBy: { nome: 'asc' } }),
    prisma.clienteEtiqueta.findMany({ where: { clienteId: id }, select: { etiquetaId: true } }),
    listarOperadoresAtendimento(),
  ]);
  return Response.json({ cliente, etiquetas, selecionadas: selecionadas.map(e => e.etiquetaId), operadores }, { headers: privado });
}
