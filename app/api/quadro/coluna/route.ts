import { listarCartoesQuadro } from '@/lib/cartoesQuadro';
import { idQuadro } from '@/lib/quadro';
import { obterUsuarioSessao } from '@/lib/sessao';
import { PERFIS_QUADRO, permite } from '@/lib/permissoes';

export async function GET(request: Request) {
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_QUADRO, usuario.role)) return new Response(null, { status: 403 });
  const consulta = new URL(request.url).searchParams;
  const id = consulta.get('id');
  const inicio = Number(consulta.get('inicio'));
  if (!idQuadro(id) || !Number.isSafeInteger(inicio) || inicio < 0) return new Response(null, { status: 400 });
  const paginas = await listarCartoesQuadro(usuario.id, id, inicio);
  return Response.json(paginas.get(id) ?? { cartoes: [], total: 0 }, { headers: { 'Cache-Control': 'no-store' } });
}
