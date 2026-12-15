import { notFound, redirect } from 'next/navigation';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { atualizarDetalhesQuadroTrello, quadroTrelloAtivo } from '@/lib/integracoes/quadroTrello';
import { prisma } from '@/lib/prisma';

export default async function AbrirOrigem({ params }: { params: Promise<{ codigo: string }> }) {
  await exigirUsuario(PERFIS_QUADRO);
  const { codigo } = await params;
  if (!/^[a-z\d]{8}$/i.test(codigo)) notFound();
  if (!quadroTrelloAtivo()) {
    const cartao = await prisma.quadroCartao.findFirst({ where: { atalhoTrello: codigo }, select: { id: true } });
    if (!cartao) notFound();
    redirect(`/quadro/cartao/${cartao.id}?modal=1`);
  }
  const id = await atualizarDetalhesQuadroTrello(codigo).catch(() => null);
  if (!id) return <p role="alert" className="p-6 text-danger-ink">Não foi possível carregar este cartão do Trello.</p>;
  redirect(`/quadro/cartao/${id}?modal=1`);
}
