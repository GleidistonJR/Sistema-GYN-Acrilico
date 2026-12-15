import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { telefonePedido, telefonesDoCartao } from '@/lib/integracoes/pedidosCliente.mjs';
import { variantesTelefone } from '@/lib/whatsapp/conteudo.mjs';
import { chaveCartaoLocal } from '@/lib/chaveCartao';

export const contatoAtivo = { OR: [{ conversaExcluidaEm: null }, { ultimaMensagemEm: { not: null } }] };
export const dadosContato = { id: true, nome: true, telefone: true } as const;

export async function contatosDoCartao(cartao: { id: string; descricao: string; atalhoTrello: string | null }, db: Prisma.TransactionClient = prisma) {
  const pedido = await db.pedidoCliente.findUnique({ where: { cartao: cartao.atalhoTrello ?? chaveCartaoLocal(cartao.id) },
    select: { telefone: true, contatosGerenciados: true, vinculos: { where: { cliente: contatoAtivo }, select: { cliente: { select: dadosContato } } } } });
  const vinculados = pedido?.vinculos.map(vinculo => vinculo.cliente) ?? [];
  if (pedido?.contatosGerenciados) return vinculados;
  const cadastrado = telefonePedido(pedido?.telefone);
  const numeros = [...new Set([...(cadastrado ? [cadastrado] : []), ...telefonesDoCartao(cartao.descricao)])];
  const variantes = numeros.flatMap(numero => variantesTelefone(numero));
  const contatos = variantes.length ? await db.cliente.findMany({
    where: { AND: [contatoAtivo, { OR: [
      { telefone: { in: variantes.flatMap(valor => [valor, valor.slice(1), valor.slice(3), '+' + valor.slice(3)]) } },
      { identidades: { some: { jid: { in: variantes.map(valor => valor.slice(1) + '@c.us') } } } },
    ] }] },
    select: dadosContato, orderBy: [{ ultimaMensagemEm: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
  }) : [];
  return [...new Map([...vinculados, ...contatos]
    .map(cliente => [cliente.id, cliente])).values()];
}
