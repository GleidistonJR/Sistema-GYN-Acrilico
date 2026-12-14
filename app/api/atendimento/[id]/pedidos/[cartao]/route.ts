import { prisma } from '@/lib/prisma';
import { pedidosDoCliente } from '@/lib/integracoes/pedidosCliente.mjs';
import { editorPedido } from '@/lib/integracoes/editorPedido';
import { acessoConversa } from '@/lib/whatsapp/acesso';

type Contexto = { params: Promise<{ id: string; cartao: string }> };

async function pedidoDaConversa({ params }: Contexto) {
  const { id, cartao } = await params;
  if (!/^[a-z\d]{1,100}$/i.test(cartao)) return null;
  const acesso = await acessoConversa(id);
  return acesso && prisma.pedidoCliente.findFirst({
    where: { cartao, ...pedidosDoCliente(acesso.cliente) }, select: { cartao: true },
  });
}

export const { GET, PATCH, POST } = editorPedido(pedidoDaConversa);
