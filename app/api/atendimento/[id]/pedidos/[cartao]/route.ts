import { prisma } from '@/lib/prisma';
import { pedidosDoCliente } from '@/lib/integracoes/pedidosCliente.mjs';
import { anexarAoCartaoTrello, arquivarEspelhoTrello, dadosEditorTrello, editarCartaoTrello, LIMITE_ANEXO_TRELLO, reabrirCartaoTrello } from '@/lib/integracoes/trello';
import { acessoConversa, mesmaOrigem, privado } from '@/lib/whatsapp/acesso';

type Contexto = { params: Promise<{ id: string; cartao: string }> };
const json = (dados: object, status = 200) => Response.json(dados, { status, headers: privado });
const idTrello = (valor: unknown): valor is string => typeof valor === 'string' && /^[a-f\d]{24}$/i.test(valor);
const revisaoValida = (valor: unknown): valor is string => typeof valor === 'string' && /^[a-f\d]{64}$/i.test(valor);

async function pedidoDaConversa({ params }: Contexto) {
  const { id, cartao } = await params;
  if (!/^[a-z\d]{1,100}$/i.test(cartao)) return null;
  const acesso = await acessoConversa(id);
  return acesso && prisma.pedidoCliente.findFirst({
    where: { cartao, ...pedidosDoCliente(acesso.cliente) }, select: { cartao: true },
  });
}

export async function GET(_request: Request, contexto: Contexto) {
  const pedido = await pedidoDaConversa(contexto);
  if (!pedido) return json({ erro: 'Pedido indisponível nesta conversa.' }, 404);
  try {
    return json(await dadosEditorTrello(pedido.cartao));
  } catch {
    return json({ erro: 'Não foi possível abrir o cartão do Trello.' }, 502);
  }
}

export async function PATCH(request: Request, contexto: Contexto) {
  if (!mesmaOrigem(request)) return json({ erro: 'Acesso não autorizado.' }, 403);
  const pedido = await pedidoDaConversa(contexto);
  if (!pedido) return json({ erro: 'Pedido indisponível nesta conversa.' }, 404);
  const dados = await request.json().catch(() => null);
  try {
    if (dados?.acao === 'arquivarEspelho' && idTrello(dados.espelhoId)) {
      await arquivarEspelhoTrello(pedido.cartao, dados.espelhoId);
      return json({ ok: true });
    }
    if (dados?.acao === 'reabrirCartao') {
      if (!idTrello(dados.listaId) || !revisaoValida(dados.revisao)) return json({ erro: 'Selecione uma coluna aberta.' }, 400);
      return json(await reabrirCartaoTrello(pedido.cartao, dados.listaId, dados.revisao));
    }
    if (typeof dados?.nome !== 'string' || !dados.nome.trim() || dados.nome.length > 512
      || typeof dados.descricao !== 'string' || dados.descricao.length > 16_000
      || !idTrello(dados.listaId) || !Array.isArray(dados.etiquetas) || dados.etiquetas.length > 100
      || !dados.etiquetas.every(idTrello) || !revisaoValida(dados.revisao)) {
      return json({ erro: 'Confira os dados do cartão.' }, 400);
    }
    const resultado = await editarCartaoTrello(pedido.cartao, {
      nome: dados.nome.trim(), descricao: dados.descricao, listaId: dados.listaId,
      etiquetas: [...new Set<string>(dados.etiquetas)], revisao: dados.revisao,
    });
    await prisma.pedidoCliente.update({ where: { cartao: pedido.cartao }, data: {
      titulo: resultado.nome, resumo: resultado.descricao.split(/\r?\n/).find(linha => linha.trim() && !/^(?:Nome:|N[uú]mero:|Referência GYN )/i.test(linha))?.slice(0, 240) ?? null,
    } });
    return json(resultado);
  } catch (erro) {
    return json({ erro: erro instanceof Error && erro.constructor === Error ? erro.message : 'O Trello não confirmou a alteração. Atualize o cartão antes de tentar novamente.' }, 502);
  }
}

export async function POST(request: Request, contexto: Contexto) {
  if (!mesmaOrigem(request)) return json({ erro: 'Acesso não autorizado.' }, 403);
  const pedido = await pedidoDaConversa(contexto);
  if (!pedido) return json({ erro: 'Pedido indisponível nesta conversa.' }, 404);
  if (Number(request.headers.get('content-length')) > LIMITE_ANEXO_TRELLO + 65536) return json({ erro: 'Limite de 10 MB por arquivo.' }, 413);
  const form = await request.formData().catch(() => null);
  const arquivo = form?.get('arquivo');
  if (!(arquivo instanceof File) || !arquivo.size || arquivo.size > LIMITE_ANEXO_TRELLO) return json({ erro: 'Selecione um arquivo de até 10 MB.' }, 400);
  try {
    const anexo = await anexarAoCartaoTrello(pedido.cartao, arquivo);
    return json({ anexo });
  } catch {
    return json({ erro: 'O Trello não confirmou o anexo. Confira o cartão antes de reenviar.' }, 502);
  }
}
