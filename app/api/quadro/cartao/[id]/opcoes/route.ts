import { PERFIS_QUADRO, permite } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { idQuadro } from '@/lib/quadro';
import { obterUsuarioSessao } from '@/lib/sessao';
import { privado } from '@/lib/whatsapp/acesso';
import { tipoEtiquetaFinanceira } from '@/lib/etiquetasFinanceiras';
import { listarVendedoresQuadro, membroDoVendedor } from '@/lib/vendedoresQuadro';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_QUADRO, usuario.role)) return new Response(null, { status: 403, headers: privado });
  const { id } = await params;
  if (!idQuadro(id)) return new Response(null, { status: 404, headers: privado });

  const cartao = await prisma.quadroCartao.findFirst({
    where: { id, arquivadoEm: null, coluna: { arquivada: false } },
    select: { colunaId: true, responsaveisSistema: true, responsavelIds: true, responsaveisTrello: true,
      espelhos: { select: { colunaId: true } }, etiquetas: { select: { id: true } } },
  });
  if (!cartao) return new Response(null, { status: 404, headers: privado });
  const [colunas, etiquetas, vendedores] = await Promise.all([
    prisma.quadroColuna.findMany({ where: { arquivada: false }, select: { id: true, nome: true },
      orderBy: [{ posicao: 'asc' }, { criadaEm: 'asc' }, { id: 'asc' }] }),
    prisma.quadroEtiqueta.findMany({ select: { id: true, nome: true, cor: true, chave: true }, orderBy: { nome: 'asc' } }),
    cartao.responsaveisSistema.includes(usuario.id) ? [] : listarVendedoresQuadro(),
  ]);
  const eu = vendedores.find(vendedor => vendedor.id === `sistema:${usuario.id}`);
  const remotos = cartao.responsaveisTrello.map((nome, i) => ({ nome, id: cartao.responsavelIds[i] ?? `cache-${i}` }));
  return Response.json({
    original: cartao.colunaId, espelhos: cartao.espelhos.map(item => item.colunaId), colunas,
    entrarComo: eu && !membroDoVendedor(eu, remotos) ? eu.id : null,
    etiquetas: etiquetas.map(etiqueta => ({
      id: etiqueta.id, nome: etiqueta.nome, cor: etiqueta.cor, marcada: cartao.etiquetas.some(item => item.id === etiqueta.id),
      protegida: usuario?.role !== 'ADMIN' && Boolean(tipoEtiquetaFinanceira(etiqueta)),
    })),
  }, { headers: privado });
}
