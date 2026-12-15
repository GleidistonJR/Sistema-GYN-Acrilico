import 'server-only';
import { prisma } from '@/lib/prisma';
import { abrirAnexoTrello, anexarAoCartaoTrello, arquivarEspelhoTrello, dadosEditorTrello, editarCartaoTrello, LIMITE_ANEXO_TRELLO, listarAnexosTrello, reabrirCartaoTrello } from '@/lib/integracoes/trello';
import { mesmaOrigem, privado } from '@/lib/whatsapp/acesso';
import { quadroLocalAtivo } from '@/lib/modoQuadro';

const json = (dados: object, status = 200) => Response.json(dados, { status, headers: privado });
const idTrello = (valor: unknown): valor is string => typeof valor === 'string' && /^[a-f\d]{24}$/i.test(valor);
const revisaoValida = (valor: unknown): valor is string => typeof valor === 'string' && /^[a-f\d]{64}$/i.test(valor);

export function editorPedido<Contexto>(obterPedido: (contexto: Contexto) => Promise<{ cartao: string } | null>) {
  const obterPedidoAtivo = (contexto: Contexto) => quadroLocalAtivo() ? null : obterPedido(contexto);
  async function GET(request: Request, contexto: Contexto) {
    const pedido = await obterPedidoAtivo(contexto);
    if (!pedido) return json({ erro: 'Pedido indisponível nesta conversa.' }, 404);
    const consulta = new URL(request.url).searchParams;
    const anexoId = consulta.get('anexo');
    const listar = consulta.has('anexos');
    try {
      if (anexoId !== null) {
        if (!idTrello(anexoId)) return json({ erro: 'Anexo inválido.' }, 400);
        const resposta = await abrirAnexoTrello(pedido.cartao, anexoId, request, consulta.has('baixar'));
        for (const [chave, valor] of Object.entries(privado)) resposta.headers.set(chave, valor);
        return resposta;
      }
      if (listar) return json({ anexos: await listarAnexosTrello(pedido.cartao) });
      return json(await dadosEditorTrello(pedido.cartao));
    } catch {
      return json({ erro: listar || anexoId !== null ? 'Não foi possível acessar os anexos do Trello.' : 'Não foi possível abrir o cartão do Trello.' }, 502);
    }
  }

  async function PATCH(request: Request, contexto: Contexto) {
    if (!mesmaOrigem(request)) return json({ erro: 'Acesso não autorizado.' }, 403);
    const pedido = await obterPedidoAtivo(contexto);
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

  async function POST(request: Request, contexto: Contexto) {
    if (!mesmaOrigem(request)) return json({ erro: 'Acesso não autorizado.' }, 403);
    const pedido = await obterPedidoAtivo(contexto);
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

  return { GET, PATCH, POST };
}
