import 'server-only';
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { bling, formasPagamento } from './bling';
import { conferirDestinoFormas } from './lancarContasVenda';
import { conferirPedidoEditavelBling, localizarPedido, RecebimentoBlingIndisponivel } from './recebimentosBling';

type Item = { id?: number; codigo?: string; descricao?: string; quantidade: number; valor: number; desconto?: number; aliquotaIPI?: number };
type EntradaItem = { id?: number; sku: string; descricao: string; quantidade: number; valor: number };
type Entrada = { revisao: string; contato: number; descricao: string; itens: EntradaItem[];
  parcelas: { forma: number; vencimento: string; valor: number }[] };
const centavos = (valor: number) => Math.round(valor * 100);
const somarItens = (itens: { quantidade: number; valor: number }[]) => itens.reduce((s, i) => s + Math.round(i.quantidade * centavos(i.valor)), 0);
const revisaoPedido = (pedido: unknown) => createHash('sha256').update(JSON.stringify(pedido)).digest('hex');
const erro = (mensagem: string): never => { throw new RecebimentoBlingIndisponivel(mensagem); };

function itensDoPedido(pedido: Awaited<ReturnType<typeof localizarPedido>>) {
  return Array.isArray(pedido.itens) ? pedido.itens as Item[] : [];
}

function ajusteDoPedido(pedido: Awaited<ReturnType<typeof localizarPedido>>) {
  const itens = itensDoPedido(pedido);
  const descontoPedido = pedido.desconto as { unidade?: string; valor?: number } | null | undefined;
  if (typeof pedido.total !== 'number' || !itens.length || itens.some(i => !Number.isFinite(i.valor) || !Number.isFinite(i.quantidade)
    || i.desconto || i.aliquotaIPI) || (descontoPedido?.valor && descontoPedido.unidade !== 'REAL')
    || (typeof pedido.totalProdutos === 'number' && centavos(pedido.totalProdutos) !== somarItens(itens))) {
    return null;
  }
  return centavos(pedido.total) - somarItens(itens);
}

export async function lerEditorPedidoBling(tx: Prisma.TransactionClient, token: string, cartao: string) {
  const pedido = await localizarPedido(tx, token, cartao);
  const ajuste = ajusteDoPedido(pedido);
  let bloqueio = ajuste === null ? 'O pedido tem descontos, tributos ou totais que precisam ser revisados diretamente no Bling.' : '';
  if (!bloqueio) {
    try { await conferirPedidoEditavelBling(token, pedido); }
    catch (falha) {
      if (!(falha instanceof RecebimentoBlingIndisponivel)) throw falha;
      bloqueio = falha.message;
    }
  }
  if (!bloqueio && await tx.quadroParcela.findFirst({ where: { cartaoId: cartao,
    OR: [{ baixa: { not: null } }, { contaReceberBling: { not: null } }, { comprovantes: { some: {} } }] }, select: { id: true } })) {
    bloqueio = 'Resolva as baixas e os comprovantes das parcelas antes de editar o pedido.';
  }
  return {
    numero: pedido.numero, revisao: revisaoPedido(pedido), ajuste: ajuste ?? 0, bloqueio,
    contato: { id: pedido.contato?.id ?? 0, nome: pedido.contato?.nome ?? '' },
    descricao: typeof pedido.observacoes === 'string' ? pedido.observacoes : '',
    itens: itensDoPedido(pedido).map(i => ({ id: i.id, sku: i.codigo ?? '', descricao: i.descricao ?? '', quantidade: i.quantidade, valor: i.valor })),
    parcelas: (pedido.parcelas ?? []).map(p => ({ vencimento: p.dataVencimento, forma: p.formaPagamento?.id ?? 0, valor: p.valor })),
    formas: bloqueio ? [] : (await formasPagamento(token)).map(({ id, descricao }) => ({ id, descricao })),
  };
}

export async function gravarEditorPedidoBling(tx: Prisma.TransactionClient, token: string, cartao: string, dados: Entrada) {
  const pedido = await localizarPedido(tx, token, cartao);
  if (revisaoPedido(pedido) !== dados.revisao) erro('O pedido foi alterado no Bling. Reabra a edição para conferir os dados atuais.');
  const ajuste = ajusteDoPedido(pedido);
  if (ajuste === null) return erro('Descontos ou tributos deste pedido precisam de revisão no Bling.');
  const total = somarItens(dados.itens) + ajuste;
  if (total <= 0 || total !== dados.parcelas.reduce((s, p) => s + centavos(p.valor), 0)) erro('A soma das parcelas precisa fechar com o novo total do pedido.');
  await conferirPedidoEditavelBling(token, pedido);
  await conferirDestinoFormas(token, dados.parcelas.map(p => p.forma));
  if (pedido.contato?.id !== dados.contato) {
    const contato = await bling<{ id: number; situacao: string }>(token, '/contatos/' + dados.contato);
    if (contato.id !== dados.contato || !['A', 'S'].includes(contato.situacao)) erro('Selecione um comprador ativo no Bling.');
  }
  const originais = itensDoPedido(pedido);
  const antigos = dados.itens.flatMap(i => i.id ?? []);
  if (new Set(antigos).size !== antigos.length || antigos.some(id => !originais.some(p => p.id === id))) erro('A lista de itens mudou. Reabra a edição.');
  const novosSkus = [...new Set(dados.itens.filter(i => !i.id).map(i => i.sku))];
  const query = new URLSearchParams({ criterio: '2', limite: '100' });
  novosSkus.forEach(sku => query.append('codigos[]', sku));
  const produtos = novosSkus.length ? await bling<{ id: number; codigo: string; nome: string; unidade?: string }[]>(token, '/produtos?' + query) : [];
  const itens = dados.itens.map(i => {
    const original = originais.find(o => o.id === i.id);
    if (original) return { ...original, descricao: i.descricao, quantidade: i.quantidade, valor: i.valor };
    const matches = produtos.filter(p => p.codigo === i.sku && Number.isSafeInteger(p.id) && p.id > 0);
    if (matches.length !== 1) return erro(`Confira o SKU do material no Bling: ${i.sku}.`);
    const produto = matches[0];
    return { produto: { id: produto.id }, codigo: produto.codigo, unidade: produto.unidade || 'UN',
      descricao: i.descricao || produto.nome, quantidade: i.quantidade, valor: i.valor };
  });
  if (pedido.parcelas?.some(p => p.observacoes?.trim())) erro('Há observações nas parcelas. Edite o pedido no Bling para preservá-las.');
  const parcelas = dados.parcelas.map(p => ({ formaPagamento: { id: p.forma }, dataVencimento: p.vencimento, valor: p.valor }));
  const parcial = !pedido.parcelas?.length && antigos.length === originais.length;
  const campos = { contato: pedido.contato?.id === dados.contato ? pedido.contato : { id: dados.contato },
    itens, parcelas, observacoes: dados.descricao };
  await bling(token, '/pedidos/vendas/' + pedido.id, parcial ? campos : { ...pedido, ...campos }, { metodo: parcial ? 'PATCH' : 'PUT' });
  const confirmado = await localizarPedido(tx, token, cartao);
  const assinatura = (ps: { forma: number; data: string; valor: number }[]) => ps.map(p => `${p.data}/${p.forma}/${centavos(p.valor)}`).sort().join('|');
  const assinaturaItens = (itens: { codigo?: string; descricao?: string; quantidade: number; valor: number }[]) => itens.map(i =>
    JSON.stringify([i.codigo ?? '', i.descricao ?? '', i.quantidade, centavos(i.valor)])).sort().join('|');
  if (confirmado.contato?.id !== dados.contato || centavos(Number(confirmado.total)) !== total
    || assinaturaItens(itensDoPedido(confirmado)) !== assinaturaItens(itens)
    || assinatura(dados.parcelas.map(p => ({ ...p, data: p.vencimento }))) !== assinatura((confirmado.parcelas ?? []).map(p => ({
      forma: p.formaPagamento?.id ?? 0, data: p.dataVencimento, valor: p.valor,
    })))) erro('O Bling ainda não confirmou o pedido atualizado. Confira os dados antes de repetir.');
  if (dados.descricao !== (pedido.observacoes ?? '')) await tx.quadroCartao.update({ where: { id: cartao }, data: { descricao: dados.descricao } });
}
