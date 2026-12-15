import 'server-only';
import { prisma } from '@/lib/prisma';
import { chaveCartaoLocal, idCartaoLocal } from '@/lib/chaveCartao';

const normalizar = (nome: string) => nome.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

export async function dadosPedidosQuadro(chaves: string[]) {
  if (!chaves.length) return new Map();
  const cartoes = await prisma.quadroCartao.findMany({
    where: { OR: [{ atalhoTrello: { in: chaves.filter(chave => /^[a-z\d]{8}$/i.test(chave)) } },
      { id: { in: chaves.flatMap(chave => idCartaoLocal(chave) ?? []) } }] },
    select: { id: true, atalhoTrello: true, titulo: true, arquivadoEm: true,
      coluna: { select: { nome: true, arquivada: true } },
      espelhos: { select: { coluna: { select: { nome: true, arquivada: true } } } },
      etiquetas: { select: { id: true, nome: true } } },
  });
  return new Map(cartoes.map(cartao => {
    const chave = cartao.atalhoTrello ?? chaveCartaoLocal(cartao.id);
    const colunas = [{ nome: cartao.coluna.nome, cartao: chave, arquivado: Boolean(cartao.arquivadoEm || cartao.coluna.arquivada) },
      ...cartao.espelhos.map(espelho => ({ nome: espelho.coluna.nome, cartao: chave, arquivado: espelho.coluna.arquivada }))];
    const etiquetas = cartao.etiquetas.map(etiqueta => {
      const nome = normalizar(etiqueta.nome);
      return { ...etiqueta, financeiro: nome === 'financeiro - pagamento total' ? 'total'
        : nome === 'financeiro - entrada' ? 'entrada' : null };
    });
    const entregue = /^(?:entregue|entregues)$/.test(normalizar(cartao.coluna.nome));
    return [chave, { id: cartao.id, titulo: cartao.titulo, situacao: { colunas, etiquetas, estado: entregue ? 'entregue' : 'andamento' } }];
  }));
}
