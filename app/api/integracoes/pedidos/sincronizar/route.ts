import { createHmac, timingSafeEqual } from 'node:crypto';
import { sincronizarPedidos } from '@/lib/integracoes/sincronizarPedidos';

const headers = { 'Cache-Control': 'no-store' };
let ocupado = false;

export async function POST(request: Request) {
  const chave = process.env.BLING_CHAVE_LOCAL;
  const autorizacao = request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!chave || chave.length < 32 || !autorizacao || !timingSafeEqual(
    Buffer.from(autorizacao, 'hex'), createHmac('sha256', chave).update('gyn:sincronizar-pedidos').digest(),
  )) return Response.json({ erro: 'Acesso não autorizado.' }, { status: 403, headers });

  if (ocupado) return Response.json({ erro: 'Sincronização em andamento.' }, { status: 409, headers });
  ocupado = true;
  try {
    const resultado = await sincronizarPedidos(new URL(request.url).searchParams.has('historico'));
    const status = 'erro' in resultado.trello || 'erro' in resultado.bling ? 502 : 200;
    return Response.json(resultado, { status, headers });
  } finally {
    ocupado = false;
  }
}
