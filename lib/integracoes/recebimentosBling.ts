import 'server-only';
import type { Prisma } from '@prisma/client';
import { bling, tokenBling } from './bling';
import { numeroPedido } from './pedidosCliente.mjs';

type Parcela = { vencimento: string; centavos: number; formaBling: string | null; contaReceberBling: string | null };
type Id = { id?: number };
type Pedido = { id: number; numero: number; total?: number; contato?: Id; notaFiscal?: Id; situacao?: { valor?: number };
  parcelas?: { dataVencimento: string; valor: number; formaPagamento?: Id }[] };
type Conta = { id: number; situacao: number; vencimento: string; valor: number; saldo?: number; formaPagamento?: Id;
  origem?: Id & { tipoOrigem?: string }; portador?: Id; categoria?: Id; borderos?: number[] };

const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' });
const idValido = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
const cents = (valor: unknown) => typeof valor === 'number' && Number.isFinite(valor) ? Math.round(valor * 100) : NaN;
export const recebimentosBlingAtivos = () => process.env.GYN_BLING_RECEBIMENTOS === '1';

export class RecebimentoBlingIndisponivel extends Error {}

async function localizarPedido(tx: Pick<Prisma.TransactionClient, 'quadroCartao' | 'envioVenda'>, token: string, cartaoId: string) {
  const cartao = await tx.quadroCartao.findUniqueOrThrow({ where: { id: cartaoId }, select: { titulo: true } });
  const numero = numeroPedido(cartao.titulo.split(/[-–—]/, 1)[0]);
  if (!numero) throw new RecebimentoBlingIndisponivel('Informe o número do pedido do Bling no início do título.');
  const envio = await tx.envioVenda.findFirst({
    where: { quadroCartaoId: cartaoId, etapa: 'CONCLUIDO', blingNumero: BigInt(numero), blingId: { gt: 0 } },
    orderBy: { criadoEm: 'desc' }, select: { blingId: true },
  });
  let idPedido = envio?.blingId?.toString();
  if (!idPedido) {
    const resposta = await bling<Pedido[]>(token, '/pedidos/vendas?' + new URLSearchParams({ numero, limite: '2' }));
    const ids = new Set(resposta.filter(item => String(item.numero) === numero && idValido(item.id)).map(item => item.id));
    if (ids.size === 1) idPedido = String([...ids][0]);
  }
  if (!idPedido) throw new RecebimentoBlingIndisponivel('Não foi possível identificar um único pedido no Bling.');
  const pedido = await bling<Pedido>(token, '/pedidos/vendas/' + idPedido);
  if (String(pedido.id) !== idPedido || String(pedido.numero) !== numero) {
    throw new RecebimentoBlingIndisponivel('O Bling retornou dados divergentes para o pedido do cartão.');
  }
  return pedido;
}

export async function totalPedidoBling(tx: Pick<Prisma.TransactionClient, 'quadroCartao' | 'envioVenda'>, cartaoId: string) {
  const pedido = await localizarPedido(tx, await tokenBling(), cartaoId);
  const total = cents(pedido.total);
  if (!Number.isSafeInteger(total) || total < 0) throw new RecebimentoBlingIndisponivel('O Bling não informou um total válido para o pedido.');
  return total;
}

async function localizarConta(tx: Prisma.TransactionClient, token: string, cartaoId: string, parcela: Parcela, bloquear = false) {
  const pedido = await localizarPedido(tx, token, cartaoId);
  const idPedido = String(pedido.id);
  if (!idValido(pedido.contato?.id)) throw new RecebimentoBlingIndisponivel('Confira o contato do pedido no Bling.');
  if (pedido.situacao?.valor === 2) throw new RecebimentoBlingIndisponivel('O pedido está cancelado no Bling.');
  if (bloquear) {
    const { _sum } = await tx.quadroParcela.aggregate({ where: { cartaoId }, _sum: { centavos: true } });
    if (cents(pedido.total) !== _sum.centavos) {
      throw new RecebimentoBlingIndisponivel('A soma das parcelas difere do total do pedido. Ajuste as parcelas ou corrija os itens e preços do pedido no Bling antes da baixa.');
    }
  }
  const forma = Number(parcela.formaBling);
  const confereParcela = (data: string, valor: number, formaId?: number) =>
    data === parcela.vencimento && cents(valor) === parcela.centavos && idValido(forma) && formaId === forma;
  function confereConta(conta: Conta) {
    const tipo = conta.origem?.tipoOrigem?.trim().toLowerCase();
    const veioDaVenda = tipo === 'venda' && String(conta.origem?.id) === idPedido;
    const veioDaNota = Boolean(tipo && /^(?:nfe|nf-e|nota[ _-]?fiscal)$/.test(tipo)
      && idValido(pedido.notaFiscal?.id) && conta.origem?.id === pedido.notaFiscal.id);
    return idValido(conta.id) && (veioDaVenda || veioDaNota) && confereParcela(conta.vencimento, conta.valor, conta.formaPagamento?.id);
  }
  if (pedido.parcelas?.filter(item => confereParcela(item.dataVencimento, item.valor, item.formaPagamento?.id)).length !== 1) {
    throw new RecebimentoBlingIndisponivel('A parcela precisa corresponder a uma única parcela do pedido no Bling.');
  }
  let idConta = parcela.contaReceberBling;
  if (!idConta) {
    const candidatas = new Set<number>();
    for (let pagina = 1; pagina <= 3; pagina++) {
      const filtro = new URLSearchParams({ idContato: String(pedido.contato.id), tipoFiltroData: 'V',
        dataInicial: parcela.vencimento, dataFinal: parcela.vencimento, pagina: String(pagina), limite: '100' });
      const lote = await bling<Conta[]>(token, '/contas/receber?' + filtro);
      for (const item of lote.filter(confereConta)) candidatas.add(item.id);
      if (lote.length < 100) {
        if (candidatas.size === 1) idConta = String([...candidatas][0]);
        break;
      }
      if (candidatas.size > 1) break;
      await new Promise(resolve => setTimeout(resolve, 350));
    }
  }
  if (!idConta) throw new RecebimentoBlingIndisponivel('Confira se existe uma única conta a receber lançada para esta parcela no Bling.');
  if (bloquear) await tx.$queryRaw`SELECT 1::int AS bloqueado FROM pg_advisory_xact_lock(hashtextextended(${'gyn:bling:receber:' + idConta}, 0))`;
  const rota = '/contas/receber/' + idConta;
  const conta = await bling<Conta>(token, rota);
  if (String(conta.id) !== idConta || !confereConta(conta)) throw new RecebimentoBlingIndisponivel('A conta a receber diverge da parcela do cartão.');
  return { conta, rota, idConta };
}

export async function sincronizarBaixaBling(tx: Prisma.TransactionClient, token: string, cartaoId: string, parcela: Parcela & { id: string; pagoEm: Date | null }) {
  const { conta, rota, idConta } = await localizarConta(tx, token, cartaoId, parcela, true);
  if (await tx.quadroParcela.findFirst({ where: { contaReceberBling: idConta, id: { not: parcela.id } }, select: { id: true } })) {
    throw new RecebimentoBlingIndisponivel('Esta conta do Bling já está vinculada a outra parcela do quadro.');
  }
  if (conta.situacao === 2 && cents(conta.saldo) === 0 && conta.borderos?.length) return idConta;
  if (conta.situacao !== 1 || cents(conta.saldo) !== parcela.centavos || !Array.isArray(conta.borderos) || conta.borderos.length) {
    throw new RecebimentoBlingIndisponivel('A conta no Bling tem movimentação ou saldo divergente. Confira o recebimento no Bling.');
  }
  if (!idValido(conta.portador?.id) || !idValido(conta.categoria?.id)) {
    throw new RecebimentoBlingIndisponivel('Configure o portador e a categoria da conta a receber no Bling antes de registrar a baixa.');
  }
  const recebido = await bling<{ bordero?: Id }>(token, rota + '/baixar', {
    data: hoje.format(parcela.pagoEm ?? new Date()), usarDataVencimento: false, portador: { id: conta.portador.id },
    categoria: { id: conta.categoria.id }, historico: `Recebimento no quadro interno · ${cartaoId}`,
    valorRecebido: parcela.centavos / 100,
  }, true);
  const confirmado = await bling<Conta>(token, rota);
  if (confirmado.situacao !== 2 || cents(confirmado.saldo) !== 0
    || (!idValido(recebido?.bordero?.id) && !confirmado.borderos?.length)) {
    throw new RecebimentoBlingIndisponivel('O Bling não confirmou o recebimento. Confira a conta antes de tentar novamente.');
  }
  return idConta;
}

export async function conferirEstornoBling(tx: Prisma.TransactionClient, cartaoId: string, parcela: Parcela) {
  const { conta } = await localizarConta(tx, await tokenBling(), cartaoId, parcela);
  if (conta.situacao !== 1 || cents(conta.saldo) !== parcela.centavos || !Array.isArray(conta.borderos) || conta.borderos.length) {
    throw new RecebimentoBlingIndisponivel('Estorne este recebimento individual no Bling antes de remover a baixa do cartão.');
  }
}
