import { PrismaClient } from '@prisma/client';
import { indexarTelefonesLocais, pedidoDoCartao } from '../lib/integracoes/pedidosCliente.mjs';

const { TRELLO_API_KEY: chave, TRELLO_TOKEN: token, TRELLO_LISTA_PEDIDOS: lista } = process.env;
if (!chave || !token || !/^[a-f0-9]{24}$/i.test(lista ?? '')) throw new Error('Integração do Trello indisponível.');
const aplicar = process.argv.includes('--aplicar');
const prisma = new PrismaClient();

async function ler(caminho) {
  const resposta = await fetch('https://api.trello.com/1' + caminho, {
    headers: { Authorization: `OAuth oauth_consumer_key="${chave}", oauth_token="${token}"` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!resposta.ok) throw new Error(`Falha ao consultar o Trello (HTTP ${resposta.status}).`);
  return resposta.json();
}

const dataDoId = id => parseInt(id.slice(0, 8), 16) * 1000;
const { idBoard } = await ler(`/lists/${lista}?fields=idBoard`);
if (!/^[a-f0-9]{24}$/i.test(idBoard)) throw new Error('Quadro de pedidos inválido.');
const contagem = { cartoes: 0, vinculaveis: 0, novos: 0 };

async function importarIntervalo(inicio, fim, contatosLocais) {
  const parametros = new URLSearchParams({
    fields: 'id,name,desc,shortUrl', limit: '1000',
    since: new Date(inicio - 1000).toISOString(), before: new Date(fim).toISOString(),
  });
  const cartoes = await ler(`/boards/${idBoard}/cards/all?${parametros}`);
  if (!Array.isArray(cartoes) || cartoes.some(c => !/^[a-f0-9]{24}$/i.test(c.id)
    || dataDoId(c.id) < inicio - 1000 || dataDoId(c.id) > fim)) {
    throw new Error('O Trello retornou cartões fora do intervalo de importação.');
  }
  if (cartoes.length >= 1000) {
    const meio = Math.floor((inicio + fim) / 2000) * 1000;
    if (meio <= inicio) throw new Error('Intervalo do Trello excedeu o limite de cartões.');
    await importarIntervalo(meio, fim, contatosLocais);
    await importarIntervalo(inicio, meio, contatosLocais);
    return;
  }
  const noPeriodo = cartoes.filter(c => dataDoId(c.id) >= inicio && dataDoId(c.id) < fim);
  const pedidos = noPeriodo.flatMap(c => {
    const pedido = pedidoDoCartao(c, undefined, contatosLocais);
    return pedido ? [pedido] : [];
  });
  contagem.cartoes += noPeriodo.length;
  contagem.vinculaveis += pedidos.length;
  if (aplicar && pedidos.length) {
    const { count } = await prisma.pedidoCliente.createMany({ data: pedidos, skipDuplicates: true });
    contagem.novos += count;
  }
}

try {
  const contatos = await prisma.cliente.findMany({ where: { telefone: { not: null } }, select: { id: true, telefone: true } });
  const fim = Math.ceil(Date.now() / 1000) * 1000 + 1000;
  await importarIntervalo(Date.UTC(2010, 0, 1), fim, indexarTelefonesLocais(contatos));
  console.log(JSON.stringify(contagem));
} finally {
  await prisma.$disconnect();
}
