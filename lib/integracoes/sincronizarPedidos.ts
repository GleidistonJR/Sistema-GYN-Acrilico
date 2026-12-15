import 'server-only';
import { prisma } from '@/lib/prisma';
import { bling, ErroPlataforma, tokenBling } from './bling';
import { dadosPedidoDoCartao, indexarTelefonesLocais, numeroPedido, pedidoDoCartao, telefonePedido } from './pedidosCliente.mjs';
import { lotesPedidosTrello } from './trello';
import { quadroLocalAtivo } from '@/lib/modoQuadro';

type Venda = { id: number; numero: number; data: string; contato?: { id: number; nome: string } };
type Contato = { nome: string; telefone?: string; celular?: string };
const dia = 86_400_000;
const fuso = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' });
const pausa = () => new Promise(resolve => setTimeout(resolve, 400));

async function sincronizarTrello(historico: boolean, contatos: Parameters<typeof indexarTelefonesLocais>[0]) {
  const fim = Math.ceil(Date.now() / 1000) * 1000 + 1000;
  const locais = indexarTelefonesLocais(contatos);
  let novos = 0;
  let corrigidos = 0;
  for await (const lote of lotesPedidosTrello(historico ? Date.UTC(2010, 0, 1) : fim - 3 * dia, fim)) {
    const pedidos = lote.flatMap(cartao => {
      const pedido = pedidoDoCartao(cartao, undefined, locais);
      if (pedido) return [pedido];
      const dados = dadosPedidoDoCartao(cartao);
      return dados?.numero && !pedido ? [{ ...dados, telefone: '', resumo: null }] : [];
    });
    // Guarde cartões com número, inclusive sem telefone, para cruzar futuras vendas do Bling.
    if (!pedidos.length) continue;
    novos += (await prisma.pedidoCliente.createMany({ data: pedidos, skipDuplicates: true })).count;
    const vazios = new Set((await prisma.pedidoCliente.findMany({
      where: { cartao: { in: pedidos.map(p => p.cartao) }, telefone: '' }, select: { cartao: true },
    })).map(p => p.cartao));
    for (const pedido of pedidos) {
      if (!pedido.telefone || !vazios.has(pedido.cartao)) continue;
      corrigidos += (await prisma.pedidoCliente.updateMany({
        where: { cartao: pedido.cartao, telefone: '' }, data: { telefone: pedido.telefone },
      })).count;
    }
  }
  return { novos, corrigidos };
}

async function sincronizarBling(historico: boolean, telefones: Set<string>) {
  const agora = Date.now();
  const contatos = new Map<number, Contato | null>();
  let novos = 0;
  let conciliados = 0;
  const consultar = async <T>(caminho: string) => {
    const token = await tokenBling();
    const resposta = await bling<T>(token, caminho);
    await pausa();
    return resposta;
  };
  for (let dias = historico ? 90 : 2; dias >= 0; dias -= 30) {
    const dataInicial = fuso.format(agora - dias * dia);
    const dataFinal = fuso.format(agora - Math.max(0, dias - 29) * dia);
    for (let pagina = 1; ; pagina++) {
      const query = new URLSearchParams({ dataInicial, dataFinal, pagina: String(pagina), limite: '100' });
      const lote = await consultar<Venda[]>('/pedidos/vendas?' + query);
      if (!Array.isArray(lote)) throw new Error('O Bling retornou uma lista de vendas inválida.');
      for (const venda of lote) {
        const numero = numeroPedido(String(venda.numero));
        const idContato = venda.contato?.id;
        if (!numero || !Number.isSafeInteger(venda.id) || venda.id <= 0 || !idContato
          || !Number.isSafeInteger(idContato) || idContato <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(venda.data)) continue;
        const cartao = 'blingVenda' + venda.id;
        const [existentes, envio] = await Promise.all([
          prisma.pedidoCliente.findMany({ where: { numero }, select: { cartao: true, telefone: true } }),
          prisma.envioVenda.findFirst({ where: { blingId: BigInt(venda.id) }, select: { id: true } }),
        ]);
        if (envio) continue;
        let contato = contatos.get(idContato);
        if (contato === undefined) {
          contato = await consultar<Contato>('/contatos/' + idContato).catch((erro: unknown) => {
            if (erro instanceof ErroPlataforma && erro.status === 404) return null;
            throw erro;
          });
          contatos.set(idContato, contato);
        }
        if (!contato || contato.nome?.trim().toUpperCase() === 'LOJA OFICIAL') continue;
        const candidatos = new Set([contato.celular, contato.telefone].map(telefonePedido)
          .filter((telefone): telefone is string => Boolean(telefone && telefones.has(telefone))));
        if (candidatos.size !== 1) continue;
        const [telefone] = candidatos;
        const trello = existentes.filter(p => !p.cartao.startsWith('blingVenda'));
        const iguais = trello.filter(p => p.telefone === telefone);
        const correspondente = iguais.length === 1 ? iguais[0] : trello.length === 1 && !trello[0].telefone ? trello[0] : null;
        if (correspondente) {
          await prisma.$transaction(async tx => {
            const atualizado = await tx.pedidoCliente.updateMany({
              where: { cartao: correspondente.cartao, telefone: { in: ['', telefone] } }, data: { telefone },
            });
            if (!atualizado.count) return;
            const vinculos = await tx.pedidoClienteVinculo.findMany({ where: { cartao }, select: { clienteId: true } });
            if (vinculos.length) await tx.pedidoClienteVinculo.createMany({
              data: vinculos.map(v => ({ ...v, cartao: correspondente.cartao })), skipDuplicates: true,
            });
            await tx.pedidoCliente.deleteMany({ where: { cartao, telefone } });
          });
          conciliados++;
          continue;
        }
        if (iguais.length) continue;
        const criadoEm = new Date(venda.data + 'T12:00:00-03:00');
        if (!Number.isFinite(+criadoEm)) continue;
        novos += (await prisma.pedidoCliente.createMany({
          data: [{ cartao, numero, telefone, criadoEm, titulo: `${numero} - ${venda.contato?.nome || contato.nome || 'Pedido do Bling'}` }],
          skipDuplicates: true,
        })).count;
      }
      if (lote.length < 100) break;
      if (pagina >= 100) throw new Error('A consulta do Bling excedeu a paginação prevista.');
    }
  }
  return { novos, conciliados };
}

export async function sincronizarPedidos(historico: boolean) {
  const contatos = await prisma.cliente.findMany({ where: { telefone: { not: null } }, select: { id: true, telefone: true } });
  const telefones = new Set(contatos.map(c => telefonePedido(c.telefone)).filter((n): n is string => Boolean(n)));
  const trello = quadroLocalAtivo() ? { novos: 0, corrigidos: 0 }
    : await sincronizarTrello(historico, contatos).catch((erro: unknown) => ({ erro: String(erro) }));
  const bling = await sincronizarBling(historico, telefones).catch((erro: unknown) => ({ erro: String(erro) }));
  return { trello, bling };
}
