import { bling, tokenBling } from '@/lib/integracoes/bling';
import { numeroPedido } from '@/lib/integracoes/pedidosCliente.mjs';
import { PERFIS_QUADRO, permite } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { idQuadro } from '@/lib/quadro';
import { obterUsuarioSessao } from '@/lib/sessao';
import { privado } from '@/lib/whatsapp/acesso';

function mensagem(texto: string, status: number) {
  return new Response(texto, { status, headers: { ...privado, 'Content-Type': 'text/plain; charset=utf-8' } });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const usuario = await obterUsuarioSessao();
  if (!permite(PERFIS_QUADRO, usuario?.role)) return mensagem('Acesso não autorizado.', 403);

  const { id } = await params;
  if (!idQuadro(id)) return mensagem('Cartão indisponível.', 404);
  try {
    const cartao = await prisma.quadroCartao.findUnique({ where: { id }, select: { titulo: true } });
    if (!cartao) return mensagem('Cartão indisponível.', 404);
    const numero = numeroPedido(cartao.titulo.split(/[-–—]/, 1)[0]);
    if (!numero) return mensagem('O título do cartão precisa começar com o número do pedido.', 404);

    const envio = await prisma.envioVenda.findFirst({
      where: { quadroCartaoId: id, etapa: 'CONCLUIDO', blingNumero: BigInt(numero), blingId: { gt: 0 } },
      orderBy: { criadoEm: 'desc' }, select: { blingId: true },
    });
    let idBling = envio?.blingId?.toString();
    if (!idBling) {
      const consulta = new URLSearchParams({ numero, limite: '2' });
      const pedidos = await bling<{ id: number; numero: number }[]>(await tokenBling(), '/pedidos/vendas?' + consulta);
      const ids = [...new Set(pedidos.filter(pedido => numeroPedido(String(pedido.numero)) === numero
        && Number.isSafeInteger(pedido.id) && pedido.id > 0).map(pedido => pedido.id))];
      if (!ids.length) return mensagem(`O pedido ${numero} não foi encontrado no Bling.`, 404);
      if (ids.length > 1) return mensagem(`O Bling retornou mais de um pedido com o número ${numero}.`, 409);
      idBling = String(ids[0]);
    }
    return new Response(null, { status: 302, headers: { ...privado, Location: `https://www.bling.com.br/vendas.php#edit/${idBling}` } });
  } catch {
    return mensagem('Não foi possível consultar o Bling agora. Tente novamente.', 502);
  }
}
