import { prisma } from '@/lib/prisma';
import { acessoConversa, mesmaOrigem, privado } from '@/lib/whatsapp/acesso';
import { numeroPedido, pedidosDoCliente, telefonePedido } from '@/lib/integracoes/pedidosCliente.mjs';
import { buscarPedidosNoTrello, importarPedidoParaVinculo, situacaoPedidosTrello } from '@/lib/integracoes/trello';
import { ErroPlataforma } from '@/lib/integracoes/bling';
import { quadroTrelloAtivo } from '@/lib/integracoes/quadroTrello';
import { quadroLocalAtivo } from '@/lib/modoQuadro';
import { dadosPedidosQuadro } from '@/lib/atendimento/pedidosQuadro';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const acesso = await acessoConversa(id);
  if (!acesso) return Response.json({ erro: 'Conversa indisponível.' }, { status: 403, headers: privado });
  const query = new URL(request.url).searchParams;
  if (query.has('buscar')) {
    const termo = query.get('buscar')?.trim() ?? '';
    const numero = numeroPedido(termo);
    const telefone = telefonePedido(termo);
    if (termo.length > 160 || (!numero && !telefone && termo.length < 2)) return Response.json({
      erro: 'Informe o título do cartão, o número do pedido ou o telefone antigo com DDD.',
    }, { status: 400, headers: privado });
    const titulo = termo.replace(/[\\%_]/g, '\\$&');
    const vinculo = pedidosDoCliente(acesso.cliente);
    const [locais, remotos] = await Promise.all([
      prisma.pedidoCliente.findMany({
        where: {
          excluidoEm: null,
          OR: [
            ...(numero ? [{ numero }] : []),
            ...(telefone ? [{ telefone }] : []),
            ...(!numero && !telefone ? [{ titulo: { contains: titulo, mode: 'insensitive' as const } }] : []),
          ],
          NOT: vinculo,
        },
        select: { cartao: true, titulo: true, criadoEm: true },
        orderBy: [{ criadoEm: 'desc' }, { cartao: 'desc' }],
        take: 31,
      }),
      telefone || quadroLocalAtivo() ? [] : buscarPedidosNoTrello(termo, numero).catch(() => null),
    ]);
    if (!remotos && !locais.length) return Response.json({
      erro: 'Não foi possível consultar o Trello agora. Tente novamente.',
    }, { status: 502, headers: privado });
    const vinculados = remotos?.length ? await prisma.pedidoCliente.findMany({
      where: { cartao: { in: remotos.map(pedido => pedido.cartao) }, OR: [vinculo, { excluidoEm: { not: null } }] },
      select: { cartao: true },
    }) : [];
    const ocultos = new Set(vinculados.map(pedido => pedido.cartao));
    const pedidos = [...new Map([...(remotos ?? []), ...locais].map(pedido => [pedido.cartao, pedido])).values()]
      .filter(pedido => !ocultos.has(pedido.cartao))
      .sort((a, b) => b.criadoEm.getTime() - a.criadoEm.getTime() || b.cartao.localeCompare(a.cartao));
    return Response.json({ pedidos: pedidos.slice(0, 30), mais: pedidos.length > 30 }, { headers: privado });
  }
  const offset = Number(query.get('offset') ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return Response.json({ erro: 'Página inválida.' }, { status: 400, headers: privado });
  const registros = await prisma.pedidoCliente.findMany({
    where: { ...pedidosDoCliente(acesso.cliente), excluidoEm: null },
    orderBy: [{ criadoEm: 'desc' }, { cartao: 'desc' }],
    select: { cartao: true, titulo: true, numero: true, resumo: true, criadoEm: true,
      vinculos: { orderBy: { cliente: { nome: 'asc' } }, select: { cliente: { select: { id: true, nome: true } } } } },
    skip: offset,
    take: 31,
  });
  if (quadroLocalAtivo()) {
    const pedidos = registros.slice(0, 30);
    const dados = await dadosPedidosQuadro(pedidos.map(pedido => pedido.cartao));
    if (query.get('situacao') === '1') {
      return Response.json({ situacoes: Object.fromEntries([...dados].map(([chave, item]) => [chave, item.situacao])) }, { headers: privado });
    }
    return Response.json({
      pedidos: pedidos.map(pedido => ({ ...pedido, quadroCartaoId: dados.get(pedido.cartao)?.id,
        titulo: dados.get(pedido.cartao)?.titulo ?? pedido.titulo })),
      mais: registros.length > 30, editorQuadro: true, quadroLocal: true,
    }, { headers: privado });
  }
  if (query.get('situacao') === '1') {
    try {
      const cartoes = registros.slice(0, 30).filter(pedido => !pedido.cartao.startsWith('blingVenda'));
      return Response.json({ situacoes: cartoes.length ? await situacaoPedidosTrello(cartoes) : {} }, { headers: privado });
    } catch {
      return Response.json({ erro: 'Colunas do Trello indisponíveis no momento.' }, { status: 502, headers: privado });
    }
  }
  return Response.json({ pedidos: registros.slice(0, 30), mais: registros.length > 30, editorQuadro: quadroTrelloAtivo() }, { headers: privado });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const json = (dados: object, status = 200) => Response.json(dados, { status, headers: privado });
  if (!mesmaOrigem(request)) return json({ erro: 'Acesso não autorizado.' }, 403);
  const { id } = await params;
  const acesso = await acessoConversa(id);
  if (!acesso) return json({ erro: 'Conversa indisponível.' }, 403);
  const dados = await request.json().catch(() => null);
  const cartao = dados?.cartao;
  if (typeof cartao !== 'string' || !/^[a-z\d]{1,100}$/i.test(cartao)) return json({ erro: 'Pedido inválido.' }, 400);
  const pedido = await prisma.pedidoCliente.findUnique({ where: { cartao }, select: { telefone: true, contatosGerenciados: true, excluidoEm: true } });
  if (pedido?.excluidoEm) return json({ erro: 'Pedido indisponível.' }, 404);
  if (!pedido) {
    if (quadroLocalAtivo()) return json({ erro: 'Pedido indisponível.' }, 404);
    let importado;
    try {
      importado = await importarPedidoParaVinculo(cartao);
    } catch (erro) {
      if (erro instanceof ErroPlataforma && erro.status === 404) return json({ erro: 'Pedido indisponível.' }, 404);
      return json({ erro: 'Não foi possível consultar o Trello agora. Tente novamente.' }, 502);
    }
    if (!importado) return json({ erro: 'Pedido indisponível.' }, 404);
    await prisma.$transaction(async tx => {
      await tx.pedidoCliente.createMany({ data: [importado], skipDuplicates: true });
      const registrado = await tx.pedidoCliente.findUniqueOrThrow({ where: { cartao }, select: { telefone: true, contatosGerenciados: true } });
      if (registrado.contatosGerenciados || telefonePedido(acesso.cliente.telefone) !== registrado.telefone) {
        await tx.pedidoClienteVinculo.createMany({ data: [{ cartao, clienteId: id }], skipDuplicates: true });
      }
    });
  } else if (pedido.contatosGerenciados || telefonePedido(acesso.cliente.telefone) !== pedido.telefone) {
    await prisma.pedidoClienteVinculo.createMany({ data: [{ cartao, clienteId: id }], skipDuplicates: true });
  }
  return json({ ok: true });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const json = (dados: object, status = 200) => Response.json(dados, { status, headers: privado });
  if (!mesmaOrigem(request)) return json({ erro: 'Acesso não autorizado.' }, 403);
  const { id } = await params;
  const acesso = await acessoConversa(id);
  if (!acesso) return json({ erro: 'Conversa indisponível.' }, 403);
  const dados = await request.json().catch(() => null);
  const { cartao, clienteId, remover } = dados ?? {};
  if (typeof cartao !== 'string' || !/^[a-z\d]{1,100}$/i.test(cartao)
    || typeof clienteId !== 'string' || !clienteId || clienteId.length > 100) return json({ erro: 'Vínculo inválido.' }, 400);
  const pedido = await prisma.pedidoCliente.findFirst({
    where: { cartao, excluidoEm: null, ...pedidosDoCliente(acesso.cliente) }, select: { telefone: true, contatosGerenciados: true },
  });
  if (!pedido) return json({ erro: 'Pedido indisponível nesta conversa.' }, 404);
  if (remover === true) {
    await prisma.pedidoClienteVinculo.deleteMany({ where: { cartao, clienteId } });
  } else {
    const destino = await acessoConversa(clienteId);
    if (!destino) return json({ erro: 'Contato indisponível.' }, 404);
    if (!pedido.contatosGerenciados && telefonePedido(destino.cliente.telefone) === pedido.telefone) return json({ erro: 'Este contato já está vinculado pelo telefone da venda.' }, 409);
    await prisma.pedidoClienteVinculo.createMany({ data: [{ cartao, clienteId }], skipDuplicates: true });
  }
  return json({ ok: true });
}
