import { PERFIS_QUADRO, permite } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { obterUsuarioSessao } from '@/lib/sessao';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return new Response(null, { status: 404 });
  const usuario = await obterUsuarioSessao();
  if (!permite(PERFIS_QUADRO, usuario?.role)) return new Response(null, { status: 403 });
  const foto = await prisma.fotoColaborador.findUnique({ where: { colaboradorId: id }, select: { dados: true } });
  if (!foto) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(foto.dados), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' },
  });
}
