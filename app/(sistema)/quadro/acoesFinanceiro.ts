'use server';

import { revalidatePath } from 'next/cache';
import type { Prisma } from '@prisma/client';
import { exigirUsuario } from '@/lib/autorizacao';
import { dadosAtividadeQuadro } from '@/lib/atividadeQuadro';
import { aplicarEtiquetasDePagamento, bloquearFinanceiro } from '@/lib/integracoes/financeiroQuadro';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { idQuadro } from '@/lib/quadro';
import { numeroPedido } from '@/lib/integracoes/pedidosCliente.mjs';
import { ErroPlataforma, tokenBling } from '@/lib/integracoes/bling';
import { gravarEditorPedidoBling, lerEditorPedidoBling } from '@/lib/integracoes/editarPedidoBling';
import { atenderPedidoQuitadoBling, estornarRecebimentoBling, PlanoBlingIncompleto, RecebimentoBlingIndisponivel, recebimentosBlingAtivos, reservarContaDeParcelaIgual, sincronizarBaixaBling, sincronizarPlanoDoBling, totalPedidoBling } from '@/lib/integracoes/recebimentosBling';

async function atualizarSituacaoQuitacao(tx: Prisma.TransactionClient, token: string, id: string) {
  try {
    return { mensagem: await atenderPedidoQuitadoBling(tx, token, id) };
  } catch (falha) {
    if (falha instanceof ErroPlataforma && [401, 403].includes(falha.status)) {
      return { aviso: 'Pagamento confirmado. O Bling recusou a alteração de situação. Confira as permissões da integração.' };
    }
    return { aviso: 'Pagamento confirmado, mas a situação Atendido está pendente. Use Sincronizar com Bling para tentar novamente.' };
  }
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const prazoValido = (data: string) => /^\d{4}-\d{2}-\d{2}$/.test(data) && data >= '0001-01-01'
  && new Date(data).toJSON()?.slice(0, 10) === data;
function lerCentavos(valor: FormDataEntryValue | null) {
  const texto = String(valor ?? '').trim();
  const centavos = /^\d{1,8}(?:[,.]\d{1,2})?$/.test(texto) ? Math.round(Number(texto.replace(',', '.')) * 100) : 0;
  return centavos > 0 && centavos <= 2147483647 ? centavos : 0;
}

export async function carregarEditorPedidoQuadro(id: string) {
  await exigirUsuario(PERFIS_QUADRO);
  if (!idQuadro(id)) return { erro: 'Cartão indisponível.' };
  try {
    return { dados: await lerEditorPedidoBling(prisma, await tokenBling(), id) };
  } catch (falha) {
    return { erro: falha instanceof RecebimentoBlingIndisponivel ? falha.message : 'Não foi possível carregar o pedido do Bling.' };
  }
}

export async function salvarEditorPedidoQuadro(id: string, form: FormData) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  if (!idQuadro(id) || !recebimentosBlingAtivos()) return { erro: 'Edição integrada indisponível.' };
  const ids = form.getAll('itemId');
  const skus = form.getAll('sku');
  const nomes = form.getAll('itemDescricao');
  const quantidades = form.getAll('quantidade');
  const precos = form.getAll('preco');
  const formas = form.getAll('pagamentoForma');
  const datas = form.getAll('pagamentoData');
  const valores = form.getAll('pagamentoValor');
  const contato = Number(form.get('contato'));
  const descricao = String(form.get('descricao') ?? '').trim();
  const revisao = String(form.get('revisaoPedido') ?? '');
  const confirmarRecebimentos = form.get('confirmarRecebimentos') === 'sim';
  if (!ids.length || ids.length > 50 || [skus, nomes, quantidades, precos].some(c => c.length !== ids.length)
    || !formas.length || formas.length > 50 || formas.length !== datas.length || formas.length !== valores.length
    || !Number.isSafeInteger(contato) || contato < 1 || descricao.length > 4000 || !/^[a-f0-9]{64}$/.test(revisao)) return { erro: 'Confira o comprador, os itens e as parcelas.' };
  const itens = ids.map((idItem, i) => ({ id: idItem ? Number(idItem) : undefined, sku: String(skus[i]).trim(),
    descricao: String(nomes[i]).trim(), quantidade: Number(quantidades[i]), valor: lerCentavos(precos[i]) / 100 }));
  const parcelas = formas.map((forma, i) => ({ forma: Number(forma), vencimento: String(datas[i]), valor: lerCentavos(valores[i]) / 100 }));
  if (itens.some((i, indice) => !i.descricao || i.descricao.length > 255 || i.sku.length > 60
    || (i.id === undefined ? !i.sku : !Number.isSafeInteger(i.id) || i.id < 1)
    || !Number.isFinite(i.quantidade) || i.quantidade <= 0 || i.quantidade > 100000
    || (!i.valor && !/^0(?:[.,]0{1,2})?$/.test(String(precos[indice]).trim())))
    || parcelas.some(p => !Number.isSafeInteger(p.forma) || p.forma < 1 || !prazoValido(p.vencimento) || !p.valor)) {
    return { erro: 'Confira os valores, quantidades, vencimentos e formas de pagamento.' };
  }
  let estornoIniciado = false;
  let pedidoAtualizado = false;
  try {
    const token = await tokenBling();
    await prisma.$transaction(async tx => {
      await bloquearFinanceiro(tx, id);
      if (!confirmarRecebimentos && await tx.quadroParcela.findFirst({ where: { cartaoId: id, baixa: { not: null } }, select: { id: true } })) {
        throw new RecebimentoBlingIndisponivel('Reabra o editor e confirme o estorno dos recebimentos.');
      }
      await gravarEditorPedidoBling(tx, token, id, { revisao, contato, descricao, itens, parcelas, confirmarRecebimentos },
        () => { estornoIniciado = true; });
      pedidoAtualizado = true;
      await tx.quadroAnexo.updateMany({ where: { cartaoId: id, parcelaId: { not: null } }, data: { parcelaId: null } });
      await tx.quadroParcela.deleteMany({ where: { cartaoId: id } });
      await sincronizarPlanoDoBling(tx, token, id, usuario.id, true);
      await tx.quadroCartao.update({ where: { id }, data: { descricao } });
      await aplicarEtiquetasDePagamento(tx, id);
      await tx.quadroComentario.create({ data: { cartaoId: id,
        ...dadosAtividadeQuadro(usuario, 'Editou os dados e o parcelamento do pedido no Bling.') } });
    }, { timeout: 55_000 });
    revalidatePath('/quadro');
    revalidatePath('/atendimento');
    revalidatePath(`/quadro/cartao/${id}`);
    return { erro: '' };
  } catch (falha) {
    const detalhe = falha instanceof Error ? ` ${falha.message}` : '';
    if (pedidoAtualizado) {
      return { erro: `O pedido foi salvo no Bling, mas o lançamento das contas ou a atualização do cartão ficou pendente. Reabra o editor para concluir.${detalhe}` };
    }
    if (estornoIniciado) return { erro: `O Bling iniciou o estorno, mas a atualização ficou pendente. Reabra o editor para conferir e concluir.${detalhe}` };
    if (falha instanceof RecebimentoBlingIndisponivel || falha instanceof ErroPlataforma) return { erro: falha.message };
    return { erro: 'Não foi possível confirmar a atualização. Confira o pedido no Bling antes de repetir.' };
  }
}

export async function conferirTotalFinanceiroBling(id: string) {
  await exigirUsuario(PERFIS_QUADRO);
  if (!idQuadro(id)) return { erro: 'Cartão indisponível.' };
  try {
    return { total: await totalPedidoBling(prisma, id) };
  } catch (erro) {
    return { erro: erro instanceof RecebimentoBlingIndisponivel ? erro.message : 'Não foi possível conferir o total do pedido no Bling.' };
  }
}

export async function sincronizarPedidoQuadro(id: string) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  if (!idQuadro(id)) return { erro: 'Cartão indisponível.' };
  try {
    const token = await tokenBling();
    const resultado = await prisma.$transaction(async tx => {
      await bloquearFinanceiro(tx, id);
      const dados = await sincronizarPlanoDoBling(tx, token, id, usuario.id);
      await aplicarEtiquetasDePagamento(tx, id);
      await tx.quadroComentario.create({ data: { cartaoId: id,
        ...dadosAtividadeQuadro(usuario, `Sincronizou o pedido do Bling. Parcelas: ${dados.parcelas}. Pagamentos confirmados: ${dados.confirmadas}.`) } });
      const situacao: { mensagem?: string; aviso?: string } = recebimentosBlingAtivos()
        ? await atualizarSituacaoQuitacao(tx, token, id) : {};
      return { ...dados, situacao };
    }, { timeout: 55_000 });
    revalidatePath('/quadro');
    revalidatePath('/atendimento');
    revalidatePath(`/quadro/cartao/${id}`);
    return { mensagem: `${resultado.parcelas} parcela(s) sincronizada(s). ${resultado.confirmadas} pagamento(s) confirmado(s) no Bling.${resultado.lancadasAgora ? ' Contas a receber lançadas.' : ''}${resultado.situacao.mensagem ? ' ' + resultado.situacao.mensagem : ''}`, aviso: resultado.situacao.aviso };
  } catch (erro) {
    if (erro instanceof PlanoBlingIncompleto) return { ajuste: true };
    if (erro instanceof RecebimentoBlingIndisponivel) return { erro: erro.message };
    if (erro instanceof ErroPlataforma && [401, 403].includes(erro.status)) {
      return { erro: 'Confira as permissões de Pedidos de Venda e Contas a Receber e reconecte o Bling.' };
    }
    return { erro: 'Não foi possível sincronizar o pedido com o Bling agora.' };
  }
}

export async function editarParcelasQuadro(id: string, form: FormData) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  const operacao = form.get('operacao');
  const parcela = form.get('parcela');
  if (!idQuadro(id) || (operacao !== 'adicionar' && operacao !== 'editar' && operacao !== 'excluir')
    || (operacao !== 'adicionar' && !idQuadro(parcela))) return { erro: 'Parcela indisponível.' };

  const centavos = lerCentavos(form.get('valor'));
  if (operacao !== 'excluir' && !centavos) return { erro: 'Informe um valor válido para a parcela.' };
  const vencimento = String(form.get('vencimento') ?? '');
  if (operacao === 'adicionar' && !prazoValido(vencimento)) return { erro: 'Informe uma data de vencimento válida.' };

  try {
    const erro = await prisma.$transaction(async tx => {
      await bloquearFinanceiro(tx, id);
      const cartao = await tx.quadroCartao.findUniqueOrThrow({ where: { id }, select: { titulo: true } });
      if (recebimentosBlingAtivos() && numeroPedido(cartao.titulo.split(/[-–—]/, 1)[0])) {
        return 'Use Reajustar parcelas para gravar o plano completo no Bling.';
      }
      let atividade: string;
      if (operacao === 'adicionar') {
        const ultima = await tx.quadroParcela.findFirst({ where: { cartaoId: id }, orderBy: { ordem: 'desc' }, select: { ordem: true } });
        await tx.quadroParcela.create({ data: { cartaoId: id, ordem: (ultima?.ordem ?? -1) + 1, centavos, vencimento } });
        atividade = `Adicionou uma parcela de ${moeda.format(centavos / 100)} com vencimento em ${vencimento.split('-').reverse().join('/')}.`;
      } else {
        const atual = await tx.quadroParcela.findFirst({ where: { id: String(parcela), cartaoId: id },
          select: { id: true, centavos: true, baixa: true, contaReceberBling: true, _count: { select: { comprovantes: true } } } });
        if (!atual) return 'Parcela indisponível.';
        if (operacao === 'excluir') {
          if (atual.baixa) return 'Remova o pagamento antes de excluir a parcela.';
          if (atual._count.comprovantes) return 'A parcela tem comprovantes vinculados. Peça a um administrador para removê-los antes de excluí-la.';
          await tx.quadroParcela.delete({ where: { id: atual.id } });
          atividade = `Excluiu uma parcela de ${moeda.format(atual.centavos / 100)}.`;
        } else {
          if (atual.centavos === centavos) return '';
          if (atual.contaReceberBling) return 'Estorne o recebimento no Bling e remova a baixa do cartão antes de alterar o valor.';
          if (String(atual.centavos) !== form.get('centavosAnteriores')) return 'O valor mudou em outra sessão. Reabra a edição e confira o valor atual.';
          await tx.quadroParcela.update({ where: { id: atual.id }, data: { centavos } });
          atividade = `Alterou o valor de uma parcela${atual.baixa ? ' paga' : ''} de ${moeda.format(atual.centavos / 100)} para ${moeda.format(centavos / 100)}.`;
        }
      }
      await tx.quadroCartao.update({ where: { id }, data: { parcelasEditadas: true } });
      await aplicarEtiquetasDePagamento(tx, id);
      await tx.quadroComentario.create({ data: { cartaoId: id, ...dadosAtividadeQuadro(usuario, atividade) } });
      return '';
    });
    if (!erro) {
      revalidatePath('/quadro');
      revalidatePath(`/quadro/cartao/${id}`);
    }
    return { erro };
  } catch {
    return { erro: 'Não foi possível ajustar as parcelas do cartão.' };
  }
}

export async function alterarFinanceiroQuadro(id: string, form: FormData) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  const operacao = form.get('operacao');
  if (!idQuadro(id)) return { erro: 'Cartão indisponível.' };
  const parcela = form.get('parcela');
  const anexo = form.get('anexo');
  if (!idQuadro(parcela) || (operacao !== 'baixar' && operacao !== 'enviarRecebimento' && operacao !== 'removerPagamento' && operacao !== 'vincular')
    || (operacao === 'vincular' && !idQuadro(anexo))) return { erro: 'Confira a parcela e o comprovante.' };
  if (operacao === 'removerPagamento' && usuario.role !== 'ADMIN') {
    return { erro: 'Apenas administradores podem remover pagamentos.' };
  }
  const enviarRecebimento = operacao === 'enviarRecebimento';
  const ativo = recebimentosBlingAtivos();
  if (enviarRecebimento && !ativo) return { erro: 'A sincronização de recebimentos do Bling está desativada.' };
  let situacao: { mensagem?: string; aviso?: string } = {};
  try {
    const token = ativo && (operacao === 'baixar' || enviarRecebimento) ? await tokenBling() : null;
    // Confirma o vínculo antes da baixa externa para reutilizá-lo se a resposta do Bling se perder.
    if (token && operacao === 'baixar') await prisma.$transaction(async tx => {
      await bloquearFinanceiro(tx, id);
      const registro = await tx.quadroParcela.findFirst({ where: { id: parcela, cartaoId: id, baixa: null,
        contaReceberBling: null, comprovantes: { some: { arquivoLocal: true } } } });
      if (registro) await reservarContaDeParcelaIgual(tx, token, id, registro);
    }, { timeout: 35_000 });
    const erro = await prisma.$transaction(async tx => {
      await bloquearFinanceiro(tx, id);
      const registro = await tx.quadroParcela.findFirst({ where: { id: parcela, cartaoId: id } });
      if (!registro) return 'Parcela indisponível.';
      if (operacao !== 'vincular') {
        const baixar = operacao !== 'removerPagamento';
        if (enviarRecebimento) {
          if (registro.baixa !== 'manual') return 'Apenas baixas registradas manualmente podem ser enviadas ao Bling.';
          if (registro.contaReceberBling) return '';
        } else if (Boolean(registro.baixa) === baixar) return '';
        if (baixar && !await tx.quadroAnexo.findFirst({
          where: { cartaoId: id, parcelaId: parcela, arquivoLocal: true }, select: { id: true },
        })) return 'Anexe um comprovante antes de marcar a parcela como paga.';
        if (!baixar && registro.contaReceberBling) await estornarRecebimentoBling(tx, id, registro);
        const contaReceberBling = token ? await sincronizarBaixaBling(tx, token, id, registro) : null;
        await tx.quadroParcela.update({ where: { id: parcela },
          data: { baixa: baixar ? 'manual' : null, pagoEm: baixar ? registro.pagoEm ?? new Date() : null, contaReceberBling } });
        await aplicarEtiquetasDePagamento(tx, id);
        if (token) situacao = await atualizarSituacaoQuitacao(tx, token, id);
      } else {
        const alterado = await tx.quadroAnexo.updateMany({
          where: { id: String(anexo), cartaoId: id, parcelaId: null, arquivoLocal: true },
          data: { parcelaId: parcela },
        });
        if (!alterado.count) return 'Esse anexo já foi vinculado ou está indisponível.';
      }
      const acao = operacao === 'baixar' ? 'Registrou o pagamento'
        : operacao === 'removerPagamento' ? 'Removeu o pagamento'
          : enviarRecebimento ? 'Sincronizou o pagamento com o Bling' : 'Vinculou um comprovante';
      await tx.quadroComentario.create({ data: { cartaoId: id, ...dadosAtividadeQuadro(usuario, `${acao} na parcela ${registro.ordem + 1}.`) } });
      return '';
    }, { timeout: token || operacao === 'removerPagamento' ? 55_000 : 5_000 });
    if (!erro) {
      revalidatePath('/quadro');
      revalidatePath(`/quadro/cartao/${id}`);
    }
    return { erro, ...situacao };
  } catch (erro) {
    if (erro instanceof RecebimentoBlingIndisponivel) return { erro: erro.message };
    if (erro instanceof ErroPlataforma && [401, 403].includes(erro.status)) {
      return { erro: 'Confira se o aplicativo do Bling tem permissão para acessar Contas a Receber e reconecte a integração.' };
    }
    if (operacao === 'removerPagamento' && erro instanceof ErroPlataforma && erro.status === 404) {
      return { erro: 'O Bling não encontrou a conta ou o recebimento vinculado. Confira se a conta foi excluída ou gerada novamente no pedido.' };
    }
    if (ativo && operacao !== 'vincular') {
      return { erro: 'O Bling não confirmou a operação. Confira o recebimento antes de tentar novamente.' };
    }
    return { erro: 'Não foi possível atualizar o financeiro do cartão.' };
  }
}
