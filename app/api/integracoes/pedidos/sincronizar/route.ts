import { createHmac, timingSafeEqual } from 'node:crypto';
import { sincronizarPedidosBling } from '@/lib/integracoes/sincronizarPedidos';
import { importarLoteFinanceiroQuadro } from '@/lib/integracoes/financeiroQuadro';
import { atualizarQuadroDoMes, importarHistoricoQuadroTrello, quadroTrelloAtivo } from '@/lib/integracoes/quadroTrello';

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
    const consulta = new URL(request.url).searchParams;
    if (consulta.has('quadro')) {
      if (!quadroTrelloAtivo()) return Response.json({ cartoes: 0 }, { headers });
      if (consulta.has('inicio') || consulta.has('fim')) {
        const inicio = Number(consulta.get('inicio'));
        const fim = Number(consulta.get('fim'));
        if (!Number.isSafeInteger(inicio) || !Number.isSafeInteger(fim) || inicio < Date.UTC(2010, 0, 1)
          || fim <= inicio || fim - inicio > 366 * 86_400_000 || fim > Date.now() + 60_000) {
          return Response.json({ erro: 'Intervalo de importação inválido.' }, { status: 400, headers });
        }
        return Response.json({ cartoes: await importarHistoricoQuadroTrello(inicio, fim) }, { headers });
      }
      try {
        return Response.json({ cartoes: await atualizarQuadroDoMes() }, { headers });
      } catch (erro) {
        console.error('Quadro interno: falha na atualização do mês.', erro instanceof Error ? erro.message : '');
        return Response.json({ erro: 'O Trello não confirmou a atualização do quadro.' }, { status: 502, headers });
      }
    }
    if (consulta.has('financeiro')) {
      return Response.json({ financeiro: await importarLoteFinanceiroQuadro() }, { headers });
    }
    const bling = await sincronizarPedidosBling(consulta.has('historico'));
    const financeiro = await importarLoteFinanceiroQuadro().catch(erro => {
      console.error('Falha na importação financeira do quadro.', erro instanceof Error ? erro.message : '');
      return null;
    });
    return Response.json({ bling, financeiro }, { headers });
  } catch (erro) {
    console.error('Falha na sincronização de pedidos.', erro instanceof Error ? erro.message : '');
    return Response.json({ erro: 'A sincronização não foi concluída.' }, { status: 502, headers });
  } finally {
    ocupado = false;
  }
}
