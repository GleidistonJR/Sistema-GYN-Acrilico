import 'server-only';
import { prisma } from '@/lib/prisma';
import { telefonePedido, telefonesDoCartao } from '@/lib/integracoes/pedidosCliente.mjs';
import { variantesTelefone } from '@/lib/whatsapp/conteudo.mjs';
import { chaveCartaoLocal } from '@/lib/chaveCartao';

const ativo = { OR: [{ conversaExcluidaEm: null }, { ultimaMensagemEm: { not: null } }] };
const dados = { id: true, nome: true, telefone: true } as const;

export async function contatosDoCartao(cartao: { id: string; descricao: string; atalhoTrello: string | null }) {
  const pedido = await prisma.pedidoCliente.findUnique({ where: { cartao: cartao.atalhoTrello ?? chaveCartaoLocal(cartao.id) },
    select: { telefone: true, vinculos: { where: { cliente: ativo }, select: { cliente: { select: dados } } } } });
  const cadastrado = telefonePedido(pedido?.telefone);
  const numeros = cadastrado ? [cadastrado] : telefonesDoCartao(cartao.descricao);
  const variantes = numeros.flatMap(numero => variantesTelefone(numero));
  const contatos = variantes.length ? await prisma.cliente.findMany({
    where: { AND: [ativo, { OR: [
      { telefone: { in: variantes.flatMap(valor => [valor, valor.slice(1), valor.slice(3), '+' + valor.slice(3)]) } },
      { identidades: { some: { jid: { in: variantes.map(valor => valor.slice(1) + '@c.us') } } } },
    ] }] },
    select: dados, orderBy: [{ ultimaMensagemEm: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
  }) : [];
  return [...new Map([...(pedido?.vinculos.map(vinculo => vinculo.cliente) ?? []), ...contatos]
    .map(cliente => [cliente.id, cliente])).values()];
}
