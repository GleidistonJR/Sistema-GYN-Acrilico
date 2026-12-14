import { editorPedido } from '@/lib/integracoes/editorPedido';
import { permite, PERFIS_COMERCIAIS } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { obterUsuarioSessao } from '@/lib/sessao';

async function pedidoDaVenda({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) return null;
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_COMERCIAIS, usuario.role)) return null;
  const venda = await prisma.envioVenda.findFirst({
    where: { id, usuarioId: usuario.id, etapa: 'CONCLUIDO' },
    select: { trelloUrl: true },
  });
  const cartao = venda?.trelloUrl?.match(/^https:\/\/trello\.com\/c\/([a-z\d]+)(?:\/|$)/i)?.[1];
  return cartao ? prisma.pedidoCliente.findUnique({ where: { cartao }, select: { cartao: true } }) : null;
}

export const { GET, PATCH, POST } = editorPedido(pedidoDaVenda);
