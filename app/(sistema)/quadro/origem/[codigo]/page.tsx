import { notFound, redirect } from 'next/navigation';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { atualizarDetalhesQuadroTrello, quadroTrelloAtivo } from '@/lib/integracoes/quadroTrello';

export default async function AbrirOrigem({ params }: { params: Promise<{ codigo: string }> }) {
  await exigirUsuario(PERFIS_QUADRO);
  const { codigo } = await params;
  if (!quadroTrelloAtivo() || !/^[a-z\d]{8}$/i.test(codigo)) notFound();
  const id = await atualizarDetalhesQuadroTrello(codigo).catch(() => null);
  if (!id) return <p role="alert" className="p-6 text-danger-ink">Não foi possível carregar este cartão do Trello.</p>;
  redirect(`/quadro/cartao/${id}?modal=1`);
}
