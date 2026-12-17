import { prisma } from '@/lib/prisma';
import { PERFIS_QUADRO, permite } from '@/lib/permissoes';
import { obterUsuarioSessao } from '@/lib/sessao';
import { privado } from '@/lib/whatsapp/acesso';

export async function GET(request: Request) {
  const usuario = await obterUsuarioSessao();
  if (!permite(PERFIS_QUADRO, usuario?.role)) return Response.json({ erro: 'Acesso não autorizado.' }, { status: 403, headers: privado });
  const termo = new URL(request.url).searchParams.get('q')?.trim().slice(0, 160) ?? '';
  if (termo.length < 2) return Response.json({ cartoes: [] }, { headers: privado });
  const cartoes = await prisma.quadroCartao.findMany({
    where: { excluidoEm: null, titulo: { contains: termo.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } },
    orderBy: [{ arquivadoEm: { sort: 'asc', nulls: 'first' } }, { criadoEm: 'desc' }, { id: 'desc' }], take: 12,
    select: { id: true, titulo: true, arquivadoEm: true, coluna: { select: { nome: true, arquivada: true } } },
  });
  return Response.json({ cartoes }, { headers: privado });
}
