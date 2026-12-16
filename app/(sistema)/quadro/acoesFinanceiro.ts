'use server';

import { revalidatePath } from 'next/cache';
import { exigirUsuario } from '@/lib/autorizacao';
import { dadosAtividadeQuadro } from '@/lib/atividadeQuadro';
import { aplicarEtiquetasDePagamento, bloquearFinanceiro } from '@/lib/integracoes/financeiroQuadro';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { idQuadro } from '@/lib/quadro';
import { numeroPedido } from '@/lib/integracoes/pedidosCliente.mjs';
import { ErroPlataforma, formasPagamento, tokenBling } from '@/lib/integracoes/bling';
import { conferirDestinoFormas } from '@/lib/integracoes/lancarContasVenda';
import { estornarRecebimentoBling, PlanoBlingIncompleto, RecebimentoBlingIndisponivel, recebimentosBlingAtivos, sincronizarBaixaBling, sincronizarPlanoDoBling, substituirPlanoBling, totalPedidoBling } from '@/lib/integracoes/recebimentosBling';

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const prazoValido = (data: string) => /^\d{4}-\d{2}-\d{2}$/.test(data) && data >= '0001-01-01'
  && new Date(data).toJSON()?.slice(0, 10) === data;
function lerCentavos(valor: FormDataEntryValue | null) {
  const texto = String(valor ?? '').trim();
  const centavos = /^\d{1,8}(?:[,.]\d{1,2})?$/.test(texto) ? Math.round(Number(texto.replace(',', '.')) * 100) : 0;
  return centavos > 0 && centavos <= 2147483647 ? centavos : 0;
}

export async function reparcelarNoBling(id: string, form: FormData) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  if (!idQuadro(id) || !recebimentosBlingAtivos()) return { erro: 'Reajuste integrado indisponível.' };
  const valores = form.getAll('valor');
  const vencimentos = form.getAll('vencimento');
  const formas = form.getAll('forma');
  const inicial = form.get('inicial') === '1';
  if (!valores.length || valores.length > 50 || valores.length !== vencimentos.length || valores.length !== formas.length) {
    return { erro: 'Informe de 1 a 50 parcelas completas.' };
  }
  const plano = valores.map((valor, i) => ({ centavos: lerCentavos(valor), vencimento: String(vencimentos[i]), formaBling: String(formas[i]) }));
  if (plano.some(p => !p.centavos || !prazoValido(p.vencimento) || !/^[1-9]\d{0,14}$/.test(p.formaBling))) {
    return { erro: 'Confira o valor, a forma e o vencimento de cada parcela.' };
  }
  try {
    const token = await tokenBling();
    const erro = await prisma.$transaction(async tx => {
      await bloquearFinanceiro(tx, id);
      const atuais = await tx.quadroParcela.findMany({ where: { cartaoId: id },
        orderBy: [{ vencimento: 'asc' }, { ordem: 'asc' }], include: { _count: { select: { comprovantes: true } } } });
      const revisao = atuais.map(p => [p.id, p.centavos, p.vencimento, p.formaBling]);
      if (JSON.stringify(revisao) !== form.get('revisao')) return 'As parcelas mudaram em outra sessão. Reabra o reajuste para conferir.';
      if (atuais.some(p => p.baixa || p.contaReceberBling || p._count.comprovantes)) {
        return 'O reajuste exige parcelas em aberto e sem comprovantes vinculados.';
      }
      if (!inicial && plano.some(p => !atuais.some(a => a.formaBling === p.formaBling))) return 'Selecione uma forma de pagamento já usada neste pedido.';
      await conferirDestinoFormas(token, plano.map(p => Number(p.formaBling)));
      await substituirPlanoBling(tx, token, id, atuais, plano, inicial);
      await sincronizarPlanoDoBling(tx, token, id, usuario.id);
      await tx.quadroCartao.update({ where: { id }, data: { parcelasEditadas: true } });
      await aplicarEtiquetasDePagamento(tx, id);
      await tx.quadroComentario.create({ data: { cartaoId: id,
        ...dadosAtividadeQuadro(usuario, `Reajustou o plano de ${atuais.length} para ${plano.length} parcela(s) e confirmou no Bling.`) } });
      return '';
    }, { timeout: 55_000 });
    if (!erro) {
      revalidatePath('/quadro');
      revalidatePath(`/quadro/cartao/${id}`);
    }
    return { erro };
  } catch (erro) {
    if (erro instanceof RecebimentoBlingIndisponivel) return { erro: erro.message };
    if (erro instanceof ErroPlataforma && [400, 401, 403, 422].includes(erro.status)) return { erro: erro.message };
    return { erro: 'O reajuste não foi confirmado. Confira o plano atual no Bling antes de repetir.' };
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
      return dados;
    }, { timeout: 55_000 });
    revalidatePath('/quadro');
    revalidatePath('/atendimento');
    revalidatePath(`/quadro/cartao/${id}`);
    return { mensagem: `${resultado.parcelas} parcela(s) sincronizada(s). ${resultado.confirmadas} pagamento(s) confirmado(s) no Bling.${resultado.lancadasAgora ? ' Contas a receber lançadas.' : ''}` };
  } catch (erro) {
    if (erro instanceof PlanoBlingIncompleto) {
      try {
        const formas = await formasPagamento(await tokenBling());
        return { ajuste: { total: erro.total, vencimento: erro.vencimento,
          formas: formas.map(({ id, descricao }) => ({ id, descricao })) } };
      } catch {
        return { erro: 'O pedido precisa de parcelas, mas não foi possível consultar as formas de pagamento do Bling.' };
      }
    }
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
  try {
    const token = ativo && (operacao === 'baixar' || enviarRecebimento) ? await tokenBling() : null;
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
        if (token && await tx.quadroParcela.count({ where: { cartaoId: id, vencimento: registro.vencimento,
          centavos: registro.centavos, formaBling: registro.formaBling } }) !== 1) {
          return 'Há parcelas iguais no cartão. Confira o vínculo no Bling antes de registrar a baixa.';
        }
        if (!baixar && registro.contaReceberBling) await estornarRecebimentoBling(tx, id, registro);
        const contaReceberBling = token ? await sincronizarBaixaBling(tx, token, id, registro) : null;
        await tx.quadroParcela.update({ where: { id: parcela },
          data: { baixa: baixar ? 'manual' : null, pagoEm: baixar ? registro.pagoEm ?? new Date() : null, contaReceberBling } });
        await aplicarEtiquetasDePagamento(tx, id);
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
    return { erro };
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
