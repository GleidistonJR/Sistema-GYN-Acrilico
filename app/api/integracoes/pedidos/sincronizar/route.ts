import { createHmac, timingSafeEqual } from 'node:crypto';
import { sincronizarPedidos } from '@/lib/integracoes/sincronizarPedidos';
import { atualizarQuadroDoMes, quadroTrelloAtivo } from '@/lib/integracoes/quadroTrello';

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
    if (new URL(request.url).searchParams.has('quadro')) {
      if (!quadroTrelloAtivo()) return Response.json({ erro: 'Quadro desativado.' }, { status: 503, headers });
      try {
        return Response.json({ cartoes: await atualizarQuadroDoMes() }, { headers });
      } catch (erro) {
        console.error('Quadro interno: falha na atualização do mês.', erro instanceof Error ? erro.message : '');
        return Response.json({ erro: 'O Trello não confirmou a atualização do quadro.' }, { status: 502, headers });
      }
    }
    const resultado = await sincronizarPedidos(new URL(request.url).searchParams.has('historico'));
    const status = 'erro' in resultado.trello || 'erro' in resultado.bling ? 502 : 200;
    return Response.json(resultado, { status, headers });
  } finally {
    ocupado = false;
  }
}
