import 'server-only';
import type { Prisma } from '@prisma/client';
import { bling, ErroPlataforma, tokenBling } from './bling';
import { numeroPedido, telefonePedido } from './pedidosCliente.mjs';
import { garantirContasDaVenda } from './lancarContasVenda';
import { chaveCartaoLocal } from '@/lib/chaveCartao';
import { contatosDoCartao } from '@/lib/atendimento/contatosCartao';
import { obterOuCriarCliente } from '@/lib/atendimento/obterOuCriarCliente';

type Parcela = { vencimento: string; centavos: number; formaBling: string | null; contaReceberBling: string | null };
type Id = { id?: number };
type ParcelaPedido = { id?: number; dataVencimento: string; valor: number; formaPagamento?: Id; caut?: string; observacoes?: string };
type Pedido = { id: number; numero: number; total?: number; contato?: Id & { nome?: string }; notaFiscal?: Id; situacao?: { valor?: number };
  parcelas?: ParcelaPedido[]; [campo: string]: unknown };
type Conta = { id: number; situacao: number; vencimento: string; valor: number; saldo?: number; formaPagamento?: Id; numeroDocumento?: string;
  origem?: Id & { tipoOrigem?: string }; portador?: Id; categoria?: Id; borderos?: number[] };

const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' });
const idValido = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
const cents = (valor: unknown) => typeof valor === 'number' && Number.isFinite(valor) ? Math.round(valor * 100) : NaN;
export const recebimentosBlingAtivos = () => process.env.GYN_BLING_RECEBIMENTOS === '1';

export class RecebimentoBlingIndisponivel extends Error {}
export class PlanoBlingIncompleto extends RecebimentoBlingIndisponivel {
  constructor(public total: number, public vencimento: string) {
    super('Ajuste as parcelas do Bling para que a soma feche com o total da venda.');
  }
}

export async function localizarPedido(tx: Pick<Prisma.TransactionClient, 'quadroCartao' | 'envioVenda'>, token: string, cartaoId: string) {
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

type PlanoParcela = { vencimento: string; centavos: number; formaBling: string | null };
const chavePlano = (p: PlanoParcela) => JSON.stringify([p.vencimento, p.centavos, p.formaBling]);

export async function atenderPedidoQuitadoBling(tx: Prisma.TransactionClient, token: string, cartaoId: string) {
  const parcelas = await tx.quadroParcela.findMany({ where: { cartaoId }, select: {
    baixa: true, contaReceberBling: true, vencimento: true, centavos: true, formaBling: true,
  } });
  if (!parcelas.length || parcelas.some(p => !p.baixa || !p.contaReceberBling)) return '';
  const pedido = await localizarPedido(tx, token, cartaoId);
  if (pedido.situacao?.valor === 1) return 'Pedido Atendido no Bling.';
  if (![0, 3, 7, 8].includes(pedido.situacao?.valor ?? -1) || !planoValido(pedido)) {
    throw new RecebimentoBlingIndisponivel('Confira a situação do pedido no Bling.');
  }
  const plano = (pedido.parcelas ?? []).map(p => chavePlano({
    vencimento: p.dataVencimento, centavos: cents(p.valor), formaBling: String(p.formaPagamento?.id),
  })).sort();
  if (JSON.stringify(plano) !== JSON.stringify(parcelas.map(chavePlano).sort())) {
    throw new RecebimentoBlingIndisponivel('O parcelamento do cartão diverge do pedido.');
  }
  for (const parcela of parcelas) {
    const conta = await bling<Conta>(token, '/contas/receber/' + parcela.contaReceberBling);
    const origem = conta.origem;
    const pertence = origem?.tipoOrigem === 'venda' && origem.id === pedido.id
      || origem?.tipoOrigem === 'notafiscal' && idValido(pedido.notaFiscal?.id) && origem.id === pedido.notaFiscal.id;
    if (!pertence || String(conta.id) !== parcela.contaReceberBling || conta.situacao !== 2 || cents(conta.saldo) !== 0
      || chavePlano({ vencimento: conta.vencimento, centavos: cents(conta.valor), formaBling: String(conta.formaPagamento?.id) }) !== chavePlano(parcela)) {
      throw new RecebimentoBlingIndisponivel('O Bling ainda não confirmou a quitação de todas as contas do pedido.');
    }
  }
  const rota = '/pedidos/vendas/' + pedido.id;
  // Situação Atendido verificada na conta Bling da Goiânia Acrílico.
  await bling(token, rota + '/situacoes/9', undefined, { metodo: 'PATCH' });
  for (const espera of [0, 750, 1500]) {
    if (espera) await new Promise(resolve => setTimeout(resolve, espera));
    if ((await bling<Pedido>(token, rota)).situacao?.valor === 1) return 'Pedido marcado como Atendido no Bling.';
  }
  throw new RecebimentoBlingIndisponivel('O Bling ainda não confirmou a situação Atendido.');
}

function planoValido(pedido: Pedido) {
  return Boolean(pedido.parcelas?.length && pedido.parcelas.every(p => /^\d{4}-\d{2}-\d{2}$/.test(p.dataVencimento)
    && idValido(p.formaPagamento?.id) && Number.isSafeInteger(cents(p.valor)) && cents(p.valor) > 0 && cents(p.valor) <= 2147483647)
    && cents(pedido.total) === pedido.parcelas.reduce((soma, p) => soma + cents(p.valor), 0));
}

async function lerContasDoPedido(token: string, pedido: Pedido) {
  if (!idValido(pedido.contato?.id)) throw new RecebimentoBlingIndisponivel('Não foi possível confirmar o contato do pedido no Bling.');
  const contas: Conta[] = [];
  for (let pagina = 1; pagina <= 4; pagina++) {
    const filtro = new URLSearchParams({ idContato: String(pedido.contato.id), pagina: String(pagina), limite: '100' });
    const lote = await bling<Conta[]>(token, '/contas/receber?' + filtro);
    contas.push(...lote.filter(c => c.origem?.tipoOrigem === 'venda' && c.origem.id === pedido.id
      || c.origem?.tipoOrigem === 'notafiscal' && idValido(pedido.notaFiscal?.id) && c.origem.id === pedido.notaFiscal.id));
    if (lote.length < 100) break;
    if (pagina === 4) throw new RecebimentoBlingIndisponivel('Não foi possível conferir todas as contas deste contato. Tente pelo Bling.');
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  return contas;
}

export async function sincronizarPlanoDoBling(tx: Prisma.TransactionClient, token: string, cartaoId: string, usuarioId?: string,
  confirmarLancamento = false) {
  const pedido = await localizarPedido(tx, token, cartaoId);
  if (!planoValido(pedido)) {
    const total = cents(pedido.total);
    if (pedido.situacao?.valor === 0 && !idValido(pedido.notaFiscal?.id) && Number.isSafeInteger(total) && total > 0) {
      throw new PlanoBlingIncompleto(total, hoje.format(new Date()));
    }
    throw new RecebimentoBlingIndisponivel('O pedido no Bling está sem parcelas válidas que fechem com o total.');
  }
  let plano = (pedido.parcelas ?? []).map(p => ({
    vencimento: p.dataVencimento, centavos: cents(p.valor), formaBling: idValido(p.formaPagamento?.id) ? String(p.formaPagamento.id) : null,
  }));
  if (pedido.situacao?.valor === 2) throw new RecebimentoBlingIndisponivel('O pedido está cancelado no Bling.');
  const contas = await lerContasDoPedido(token, pedido);
  const atuais = await tx.quadroParcela.findMany({ where: { cartaoId }, orderBy: { ordem: 'asc' },
    include: { _count: { select: { comprovantes: true } } } });
  const protegidas = atuais.filter(p => p.baixa || p.contaReceberBling || p._count.comprovantes);
  const semCorrespondencia = () => protegidas.some(p => !plano.some(novo => chavePlano(novo) === chavePlano(p)));
  if (semCorrespondencia()) throw new RecebimentoBlingIndisponivel('O plano do Bling diverge de parcelas com baixa ou comprovante no cartão.');
  const lancadasAgora = !contas.length;
  if (lancadasAgora) plano = await garantirContasDaVenda(token, String(pedido.id), String(pedido.numero), false, confirmarLancamento);
  const restantes = [...atuais];
  const pares = plano.map(dados => {
    const indice = restantes.findIndex(p => chavePlano(p) === chavePlano(dados));
    return { dados, atual: indice < 0 ? undefined : restantes.splice(indice, 1)[0] };
  });
  if (restantes.some(p => p.baixa || p.contaReceberBling || p._count.comprovantes)) {
    throw new RecebimentoBlingIndisponivel('O plano do Bling diverge de parcelas com baixa ou comprovante no cartão. Confira essas parcelas antes de sincronizar.');
  }
  if (restantes.length) await tx.quadroParcela.deleteMany({ where: { id: { in: restantes.map(p => p.id) }, cartaoId } });
  let ultima = Math.max(-1, ...atuais.map(p => p.ordem));
  let confirmadas = 0;
  for (const { dados, atual } of pares) {
    const chave = chavePlano(dados);
    const elegiveis = contas.filter(c => idValido(c.id) && chavePlano({
      vencimento: c.vencimento, centavos: cents(c.valor), formaBling: String(c.formaPagamento?.id),
    }) === chave);
    const conta = atual?.contaReceberBling
      ? elegiveis.find(c => String(c.id) === atual.contaReceberBling)
      : plano.filter(p => chavePlano(p) === chave).length === 1 && elegiveis.length === 1 ? elegiveis[0] : undefined;
    const vinculo = conta && (conta.situacao === 2) ? String(conta.id) : null;
    const pertence = vinculo && (!atual?.contaReceberBling || atual.contaReceberBling === vinculo)
      && !await tx.quadroParcela.findFirst({ where: { contaReceberBling: vinculo, ...(atual ? { id: { not: atual.id } } : {}) }, select: { id: true } });
    const pagamento = pertence ? { baixa: atual?.baixa === 'manual' ? 'manual' : 'bling', contaReceberBling: vinculo } : {};
    if (pertence) confirmadas++;
    if (atual) {
      if (pertence) await tx.quadroParcela.update({ where: { id: atual.id }, data: pagamento });
    } else {
      await tx.quadroParcela.create({ data: { ...dados, ...pagamento, cartaoId, ordem: ++ultima } });
    }
  }
  const cartao = await tx.quadroCartao.findUniqueOrThrow({ where: { id: cartaoId },
    select: { id: true, titulo: true, descricao: true, atalhoTrello: true, criadoEm: true } });
  const itens = Array.isArray(pedido.itens) ? pedido.itens.flatMap(item =>
    typeof item?.descricao === 'string' && item.descricao.trim() && typeof item.quantidade === 'number'
      ? [`${item.quantidade} × ${item.descricao.trim()}`] : []) : [];
  await tx.quadroCartao.update({ where: { id: cartaoId }, data: {
    financeiroConsultadoEm: new Date(), ...(cartao.descricao.trim() || !itens.length ? {} : { descricao: itens.join('\n').slice(0, 4000) }),
  } });
  if (usuarioId && idValido(pedido.contato?.id) && !await tx.pedidoCliente.findUnique({ where: { cartao: cartao.atalhoTrello ?? chaveCartaoLocal(cartaoId) }, select: { cartao: true } })
    && !(await contatosDoCartao(cartao, tx)).length) {
    const contato = await bling<{ id: number; nome?: string; telefone?: string; celular?: string }>(token, '/contatos/' + pedido.contato.id)
      .catch(erro => {
        if (erro instanceof ErroPlataforma && [401, 403, 404].includes(erro.status)) return null;
        throw erro;
      });
    const telefone = telefonePedido(contato?.celular) ?? telefonePedido(contato?.telefone);
    const nome = contato?.nome?.trim().slice(0, 120);
    if (contato?.id === pedido.contato.id && telefone && nome) {
      const cliente = await obterOuCriarCliente(tx, nome, telefone, usuarioId);
      await tx.pedidoCliente.create({ data: { cartao: cartao.atalhoTrello ?? chaveCartaoLocal(cartaoId),
        criadoEm: cartao.criadoEm, titulo: cartao.titulo, numero: String(pedido.numero), telefone,
        contatosGerenciados: true, vinculos: { create: { clienteId: cliente.id } } } });
    }
  }
  return { parcelas: plano.length, confirmadas, lancadasAgora };
}

export async function conferirPedidoEditavelBling(token: string, pedido: Pedido) {
  if (pedido.situacao?.valor !== 0 || idValido(pedido.notaFiscal?.id) || !idValido(pedido.contato?.id)
    || !Array.isArray(pedido.itens) || !pedido.itens.length || pedido.parcelas?.some(p => p.caut)) {
    throw new RecebimentoBlingIndisponivel('A edição exige um pedido em aberto, sem nota fiscal nem pagamento autorizado.');
  }
  const vinculadas: Conta[] = [];
  for (let pagina = 1; pagina <= 4; pagina++) {
    const filtro = new URLSearchParams({ idContato: String(pedido.contato.id), pagina: String(pagina), limite: '100' });
    const contas = await bling<Conta[]>(token, '/contas/receber?' + filtro);
    vinculadas.push(...contas.filter(c => c.origem?.tipoOrigem === 'venda' && c.origem.id === pedido.id));
    if (contas.length < 100) return vinculadas;
    if (pagina === 4) throw new RecebimentoBlingIndisponivel('O Bling retornou muitas contas para confirmar se o pedido pode ser editado.');
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  return vinculadas;
}

export async function estornarContasParaEditarPedido(token: string, pedido: Pedido, contas: Conta[], confirmarRecebimentos: boolean,
  aoIniciarEstorno: () => void) {
  if (!contas.length) return;
  const borderos = new Set<number>();
  for (const resumo of contas) {
    if (!idValido(resumo.id)) throw new RecebimentoBlingIndisponivel('O Bling retornou uma conta sem identificação.');
    const conta = await bling<Conta>(token, '/contas/receber/' + resumo.id);
    if (conta.id !== resumo.id || conta.origem?.tipoOrigem !== 'venda' || conta.origem.id !== pedido.id) {
      throw new RecebimentoBlingIndisponivel('A conta diverge do pedido. Reabra o editor para conferir as alterações.');
    }
    if (conta.situacao === 1 && cents(conta.saldo) === cents(conta.valor) && conta.borderos?.length === 0) continue;
    if (!confirmarRecebimentos) throw new RecebimentoBlingIndisponivel('Reabra o editor e confirme o estorno dos recebimentos.');
    const bordero = await conferirBorderoIndividual(token, conta, cents(conta.valor));
    if (borderos.has(bordero)) throw new RecebimentoBlingIndisponivel('O borderô está vinculado a mais de uma conta.');
    borderos.add(bordero);
  }
  aoIniciarEstorno();
  for (const id of borderos) await bling(token, '/borderos/' + id, undefined, { metodo: 'DELETE' });
  await bling(token, '/pedidos/vendas/' + pedido.id + '/estornar-contas', undefined, { metodo: 'POST' });
}

async function localizarConta(tx: Prisma.TransactionClient, token: string, cartaoId: string, parcela: Parcela,
  { bloquear, validarTotal, pedido: pedidoConfirmado }: { bloquear?: boolean; validarTotal?: boolean; pedido?: Pedido } = {}) {
  const pedido = pedidoConfirmado ?? await localizarPedido(tx, token, cartaoId);
  const idPedido = String(pedido.id);
  if (!idValido(pedido.contato?.id)) throw new RecebimentoBlingIndisponivel('Confira o contato do pedido no Bling.');
  if (pedido.situacao?.valor === 2) throw new RecebimentoBlingIndisponivel('O pedido está cancelado no Bling.');
  if (validarTotal) {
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
  const quantidade = pedido.parcelas?.filter(item => confereParcela(item.dataVencimento, item.valor, item.formaPagamento?.id)).length ?? 0;
  if (!quantidade) {
    throw new RecebimentoBlingIndisponivel('A parcela do cartão não corresponde ao parcelamento do pedido no Bling.');
  }
  if (validarTotal && await tx.quadroParcela.count({ where: { cartaoId, vencimento: parcela.vencimento,
    centavos: parcela.centavos, formaBling: parcela.formaBling } }) !== quantidade) {
    throw new RecebimentoBlingIndisponivel('A quantidade de parcelas com os mesmos dados diverge entre o cartão e o Bling.');
  }
  let idConta = parcela.contaReceberBling;
  if (!idConta) {
    const candidatas = new Map<number, Conta>();
    for (let pagina = 1; pagina <= 3; pagina++) {
      const filtro = new URLSearchParams({ idContato: String(pedido.contato.id), tipoFiltroData: 'V',
        dataInicial: parcela.vencimento, dataFinal: parcela.vencimento, pagina: String(pagina), limite: '100' });
      const lote = await bling<Conta[]>(token, '/contas/receber?' + filtro);
      for (const item of lote.filter(confereConta)) candidatas.set(item.id, item);
      if (lote.length < 100) {
        if (quantidade === 1 && candidatas.size === 1) idConta = String([...candidatas.keys()][0]);
        if (validarTotal && quantidade > 1 && candidatas.size === quantidade) {
          const abertas = [...candidatas.values()].filter(c => c.situacao === 1).map(c => String(c.id));
          const vinculadas = await tx.quadroParcela.findMany({ where: { contaReceberBling: { in: abertas } },
            select: { contaReceberBling: true } });
          idConta = abertas.find(id => !vinculadas.some(p => p.contaReceberBling === id)) ?? null;
        }
        break;
      }
      if (candidatas.size > quantidade) break;
      await new Promise(resolve => setTimeout(resolve, 350));
    }
  }
  if (!idConta) throw new RecebimentoBlingIndisponivel(quantidade > 1
    ? 'Confira se há contas em aberto no Bling que correspondam às parcelas iguais do pedido.'
    : 'Confira se existe uma única conta a receber lançada para esta parcela no Bling.');
  if (bloquear) await tx.$queryRaw`SELECT 1::int AS bloqueado FROM pg_advisory_xact_lock(hashtextextended(${'gyn:bling:receber:' + idConta}, 0))`;
  const rota = '/contas/receber/' + idConta;
  const conta = await bling<Conta>(token, rota);
  if (String(conta.id) !== idConta || !confereConta(conta)) throw new RecebimentoBlingIndisponivel('A conta a receber diverge da parcela do cartão.');
  return { conta, rota, idConta };
}

async function cartaoComContaInterna(tx: Prisma.TransactionClient, idConta: string) {
  return tx.quadroCartao.findFirst({ where: { OR: [
    { contaBlingParcelamentoInterno: idConta },
    { contaBlingParcelamentoInterno: { startsWith: idConta + ',' } },
    { contaBlingParcelamentoInterno: { endsWith: ',' + idConta } },
    { contaBlingParcelamentoInterno: { contains: ',' + idConta + ',' } },
  ] }, select: { id: true } });
}

export async function reservarContaDeParcelaIgual(tx: Prisma.TransactionClient, token: string, cartaoId: string,
  parcela: Parcela & { id: string }) {
  if (parcela.contaReceberBling || await tx.quadroParcela.count({ where: { cartaoId, vencimento: parcela.vencimento,
    centavos: parcela.centavos, formaBling: parcela.formaBling } }) <= 1) return;
  const { conta, idConta } = await localizarConta(tx, token, cartaoId, parcela, { bloquear: true, validarTotal: true });
  if (await cartaoComContaInterna(tx, idConta)) {
    throw new RecebimentoBlingIndisponivel('Esta conta é controlada por um parcelamento interno.');
  }
  if (conta.situacao !== 1 || cents(conta.saldo) !== parcela.centavos || conta.borderos?.length !== 0) {
    throw new RecebimentoBlingIndisponivel('A primeira conta do Bling mudou de situação. Confira a sincronização antes de tentar novamente.');
  }
  if (!idValido(conta.portador?.id) || !idValido(conta.categoria?.id)) {
    throw new RecebimentoBlingIndisponivel('Configure o portador e a categoria da conta a receber no Bling antes de registrar a baixa.');
  }
  await tx.quadroParcela.update({ where: { id: parcela.id }, data: { contaReceberBling: idConta } });
}

export async function sincronizarBaixaBling(tx: Prisma.TransactionClient, token: string, cartaoId: string, parcela: Parcela & { id: string; pagoEm: Date | null }) {
  const { conta, rota, idConta } = await localizarConta(tx, token, cartaoId, parcela, { bloquear: true, validarTotal: true });
  if (await cartaoComContaInterna(tx, idConta)) {
    throw new RecebimentoBlingIndisponivel('Esta conta é controlada por um parcelamento interno.');
  }
  if (await tx.quadroParcela.findFirst({ where: { contaReceberBling: idConta, id: { not: parcela.id } }, select: { id: true } })) {
    throw new RecebimentoBlingIndisponivel('Esta conta do Bling já está vinculada a outra parcela do quadro.');
  }
  await baixarContaIntegral(token, cartaoId, conta, rota, parcela.centavos, parcela.pagoEm);
  return idConta;
}

async function baixarContaIntegral(token: string, cartaoId: string, conta: Conta, rota: string, centavos: number, pagoEm: Date | null) {
  if (conta.situacao === 2 && cents(conta.saldo) === 0 && conta.borderos?.length) return;
  if (conta.situacao !== 1 || cents(conta.saldo) !== centavos || !Array.isArray(conta.borderos) || conta.borderos.length) {
    throw new RecebimentoBlingIndisponivel('A conta no Bling tem movimentação ou saldo divergente. Confira o recebimento no Bling.');
  }
  if (!idValido(conta.portador?.id) || !idValido(conta.categoria?.id)) {
    throw new RecebimentoBlingIndisponivel('Configure o portador e a categoria da conta a receber no Bling antes de registrar a baixa.');
  }
  const recebido = await bling<{ bordero?: Id }>(token, rota + '/baixar', {
    data: hoje.format(pagoEm ?? new Date()), usarDataVencimento: false, portador: { id: conta.portador.id },
    categoria: { id: conta.categoria.id }, historico: `Recebimento no quadro interno · ${cartaoId}`,
    valorRecebido: centavos / 100,
  }, { respostaDireta: true });
  const confirmado = await bling<Conta>(token, rota);
  if (confirmado.situacao !== 2 || cents(confirmado.saldo) !== 0
    || (!idValido(recebido?.bordero?.id) && !confirmado.borderos?.length)) {
    throw new RecebimentoBlingIndisponivel('O Bling não confirmou o recebimento. Confira a conta antes de tentar novamente.');
  }
}

export async function contasParcelamentoInterno(tx: Prisma.TransactionClient, token: string, cartaoId: string, total: number,
  vinculo: string | null, exigirEmAberto = !vinculo) {
  const pedido = await localizarPedido(tx, token, cartaoId);
  if (pedido.situacao?.valor === 2 || !planoValido(pedido) || cents(pedido.total) !== total) {
    throw new RecebimentoBlingIndisponivel('As parcelas do Bling precisam somar o valor total do pedido.');
  }
  const contas = await lerContasDoPedido(token, pedido);
  const ids = contas.map(c => String(c.id)).sort();
  const idConta = ids.join(',');
  const chaveConta = (c: Conta) => chavePlano({
    vencimento: c.vencimento, centavos: cents(c.valor), formaBling: String(c.formaPagamento?.id),
  });
  const plano = pedido.parcelas!.map(p => chavePlano({
    vencimento: p.dataVencimento, centavos: cents(p.valor), formaBling: String(p.formaPagamento?.id),
  })).sort();
  if (contas.some(c => !idValido(c.id)) || new Set(ids).size !== ids.length
    || JSON.stringify(contas.map(chaveConta).sort()) !== JSON.stringify(plano)
    || (vinculo && vinculo !== idConta)) {
    throw new RecebimentoBlingIndisponivel('Confira se todas as contas do pedido estão lançadas e correspondem às parcelas do Bling.');
  }
  const dados = [];
  for (const id of ids) {
    const anterior = contas.find(c => String(c.id) === id)!;
    const item = await localizarConta(tx, token, cartaoId, { centavos: cents(anterior.valor), vencimento: anterior.vencimento,
      formaBling: String(anterior.formaPagamento?.id), contaReceberBling: id }, { bloquear: true, pedido });
    const outro = await cartaoComContaInterna(tx, id);
    if ((outro && outro.id !== cartaoId) || await tx.quadroParcela.findFirst({ where: { contaReceberBling: id }, select: { id: true } })) {
      throw new RecebimentoBlingIndisponivel('Uma das contas já tem um vínculo de pagamento no quadro.');
    }
    const conta = item.conta;
    const aberta = conta.situacao === 1 && cents(conta.saldo) === cents(conta.valor) && conta.borderos?.length === 0;
    const quitada = conta.situacao === 2 && cents(conta.saldo) === 0 && Boolean(conta.borderos?.length);
    if (!aberta && (exigirEmAberto || !quitada)) {
      throw new RecebimentoBlingIndisponivel('Confira as movimentações das contas do Bling antes de ajustar ou quitar o parcelamento interno.');
    }
    if (aberta && !exigirEmAberto && (!idValido(conta.portador?.id) || !idValido(conta.categoria?.id))) {
      throw new RecebimentoBlingIndisponivel('Configure o portador e a categoria das contas a receber no Bling.');
    }
    dados.push(item);
  }
  return { idConta, dados };
}

export async function quitarParcelamentoInterno(tx: Prisma.TransactionClient, token: string, cartaoId: string, vinculo: string) {
  const parcelas = await tx.quadroParcela.findMany({ where: { cartaoId }, select: { centavos: true, baixa: true, pagoEm: true } });
  if (!parcelas.length || parcelas.some(p => !p.baixa || !p.pagoEm)) return false;
  const total = parcelas.reduce((soma, p) => soma + p.centavos, 0);
  const { dados } = await contasParcelamentoInterno(tx, token, cartaoId, total, vinculo);
  const ultimoPagamento = Math.max(...parcelas.map(p => p.pagoEm!.getTime()));
  for (const { conta, rota } of dados) {
    await baixarContaIntegral(token, cartaoId, conta, rota, cents(conta.valor), new Date(ultimoPagamento));
  }
  await tx.quadroCartao.update({ where: { id: cartaoId }, data: { quitacaoInternaSincronizadaEm: new Date() } });
  return true;
}

async function conferirBorderoIndividual(token: string, conta: Conta, centavos: number) {
  const borderoId = conta.borderos?.[0];
  if (conta.situacao !== 2 || cents(conta.saldo) !== 0 || conta.borderos?.length !== 1 || !idValido(borderoId)) {
    throw new RecebimentoBlingIndisponivel('A conta tem baixas parciais ou múltiplos recebimentos. Revise o estorno em Gerenciar Recebimentos no Bling.');
  }
  const bordero = await bling<{ id: number; pagamentos?: { numeroDocumento?: string; valorPago?: number }[] }>(token, '/borderos/' + borderoId);
  const item = bordero.pagamentos?.[0];
  if (bordero.id !== borderoId || bordero.pagamentos?.length !== 1 || !conta.numeroDocumento?.trim()
    || item?.numeroDocumento !== conta.numeroDocumento || cents(item.valorPago) !== centavos) {
    throw new RecebimentoBlingIndisponivel('O borderô é agrupado ou diverge da parcela. Revise o estorno em Gerenciar Recebimentos no Bling.');
  }
  return borderoId;
}

export async function estornarRecebimentoBling(tx: Prisma.TransactionClient, cartaoId: string, parcela: Parcela) {
  const token = await tokenBling();
  let vinculo: Awaited<ReturnType<typeof localizarConta>>;
  try {
    vinculo = await localizarConta(tx, token, cartaoId, parcela, { bloquear: true });
  } catch (erro) {
    if (!(erro instanceof ErroPlataforma) || erro.status !== 404 || !parcela.contaReceberBling) throw erro;
    if (await confirmarContaRemovida(tx, token, cartaoId, parcela)) return;
    throw new RecebimentoBlingIndisponivel('A conta original foi removida, mas o pedido ainda tem contas vinculadas ou dados divergentes. Confira o financeiro do pedido no Bling.');
  }
  const { conta, rota } = vinculo;
  const emAberto = (c: Conta) => c.situacao === 1 && cents(c.saldo) === parcela.centavos && c.borderos?.length === 0;
  if (emAberto(conta)) return;
  try {
    const borderoId = await conferirBorderoIndividual(token, conta, parcela.centavos);
    await bling(token, '/borderos/' + borderoId, undefined, { metodo: 'DELETE' });
  } catch (erro) {
    if (erro instanceof ErroPlataforma && [401, 403].includes(erro.status)) {
      throw new RecebimentoBlingIndisponivel('A integração precisa de permissão para consultar e remover Borderôs no Bling. Reconecte o aplicativo após habilitar esse acesso.');
    }
    throw erro;
  }
  if (!emAberto(await bling<Conta>(token, rota))) {
    throw new RecebimentoBlingIndisponivel('O Bling ainda não confirmou que a parcela voltou a ficar em aberto. Confira o recebimento antes de repetir.');
  }
}

async function confirmarContaRemovida(tx: Prisma.TransactionClient, token: string, cartaoId: string, parcela: Parcela) {
  const pedido = await localizarPedido(tx, token, cartaoId);
  if (!idValido(pedido.contato?.id) || idValido(pedido.notaFiscal?.id)
    || pedido.parcelas?.length !== 1 || !pedido.parcelas.some(p => p.dataVencimento === parcela.vencimento
      && cents(p.valor) === parcela.centavos && String(p.formaPagamento?.id) === parcela.formaBling)) return false;
  try {
    await bling<Conta>(token, '/contas/receber/' + parcela.contaReceberBling);
    return false;
  } catch (erro) {
    if (!(erro instanceof ErroPlataforma) || erro.status !== 404) throw erro;
  }
  for (let pagina = 1; pagina <= 4; pagina++) {
    const filtro = new URLSearchParams({ idContato: String(pedido.contato.id), pagina: String(pagina), limite: '100' });
    const contas = await bling<Conta[]>(token, '/contas/receber?' + filtro);
    if (contas.some(c => c.origem?.tipoOrigem === 'venda' && String(c.origem.id) === String(pedido.id))) return false;
    if (contas.length < 100) return true;
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  return false;
}
