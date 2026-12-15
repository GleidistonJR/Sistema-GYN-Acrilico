import { PERFIS_QUADRO, permite } from '@/lib/permissoes';
import { idQuadro } from '@/lib/quadro';
import { obterUsuarioSessao } from '@/lib/sessao';
import { versaoCartaoQuadro } from '@/lib/versaoCartaoQuadro';
import { privado } from '@/lib/whatsapp/acesso';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_QUADRO, usuario.role)) return new Response(null, { status: 403, headers: privado });

  const { id } = await params;
  if (!idQuadro(id)) return new Response(null, { status: 404, headers: privado });
  const versao = await versaoCartaoQuadro(id);
  return versao ? Response.json({ versao }, { headers: privado }) : new Response(null, { status: 404, headers: privado });
}
