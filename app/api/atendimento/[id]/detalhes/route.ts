import { listarOperadoresAtendimento } from '@/lib/atendimento/operadores';
import { prisma } from '@/lib/prisma';
import { acessoConversa, mesmaOrigem, privado } from '@/lib/whatsapp/acesso';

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

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!mesmaOrigem(request)) return Response.json({ erro: 'Origem inválida.' }, { status: 403, headers: privado });
  const { id } = await params;
  if (!await acessoConversa(id)) return Response.json({ erro: 'Conversa indisponível.' }, { status: 403, headers: privado });
  const dados = await request.json().catch(() => null);
  if (typeof dados?.respostasAutomaticasAtivas !== 'boolean') return Response.json({ erro: 'Configuração inválida.' }, { status: 400, headers: privado });
  const ativas = dados.respostasAutomaticasAtivas;
  const cliente = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Cliente" WHERE id = ${id} FOR UPDATE`;
    await tx.cliente.updateMany({ where: { id, respostasAutomaticasAtivas: { not: ativas } }, data: {
      respostasAutomaticasAtivas: ativas, respostasAutomaticasAlteradasEm: new Date(), versaoMensagens: { increment: 1 },
    } });
    if (!ativas) await tx.mensagemWhatsApp.updateMany({ where: { clienteId: id, direcao: 'SAIDA', regraAutomaticaId: { not: null }, status: 'PENDENTE' },
      data: { status: 'FALHOU', erro: 'Resposta automática cancelada ao desativar a automação do cliente.' } });
    return tx.cliente.findUniqueOrThrow({ where: { id }, select: { respostasAutomaticasAtivas: true, versaoMensagens: true } });
  });
  return Response.json({ respostasAutomaticasAtivas: cliente.respostasAutomaticasAtivas, versaoMensagens: cliente.versaoMensagens.toString() }, { headers: privado });
}
