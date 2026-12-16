'use server';

import { revalidatePath } from 'next/cache';
import { exigirUsuario } from '@/lib/autorizacao';
import { dadosAtividadeQuadro } from '@/lib/atividadeQuadro';
import { aplicarEtiquetasDePagamento, bloquearFinanceiro, importarParcelasQuadro } from '@/lib/integracoes/financeiroQuadro';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { idQuadro } from '@/lib/quadro';

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export async function editarParcelasQuadro(id: string, form: FormData) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  const operacao = form.get('operacao');
  const parcela = form.get('parcela');
  if (!idQuadro(id) || (operacao !== 'adicionar' && operacao !== 'editar' && operacao !== 'excluir')
    || (operacao !== 'adicionar' && !idQuadro(parcela))) return { erro: 'Parcela indisponível.' };

  const valor = String(form.get('valor') ?? '').trim();
  const centavos = /^\d{1,8}(?:[,.]\d{1,2})?$/.test(valor) ? Math.round(Number(valor.replace(',', '.')) * 100) : 0;
  if (operacao !== 'excluir' && (centavos < 1 || centavos > 2147483647)) return { erro: 'Informe um valor válido para a parcela.' };
  const vencimento = String(form.get('vencimento') ?? '');
  if (operacao === 'adicionar' && (!/^\d{4}-\d{2}-\d{2}$/.test(vencimento) || vencimento < '0001-01-01'
    || new Date(vencimento).toJSON()?.slice(0, 10) !== vencimento)) return { erro: 'Informe uma data de vencimento válida.' };

  try {
    const erro = await prisma.$transaction(async tx => {
      await bloquearFinanceiro(tx, id);
      let atividade: string;
      if (operacao === 'adicionar') {
        const ultima = await tx.quadroParcela.findFirst({ where: { cartaoId: id }, orderBy: { ordem: 'desc' }, select: { ordem: true } });
        await tx.quadroParcela.create({ data: { cartaoId: id, ordem: (ultima?.ordem ?? -1) + 1, centavos, vencimento } });
        atividade = `Adicionou uma parcela de ${moeda.format(centavos / 100)} com vencimento em ${vencimento.split('-').reverse().join('/')}.`;
      } else {
        const atual = await tx.quadroParcela.findFirst({ where: { id: String(parcela), cartaoId: id },
          select: { id: true, centavos: true, baixa: true, _count: { select: { comprovantes: true } } } });
        if (!atual) return 'Parcela indisponível.';
        if (operacao === 'excluir') {
          if (atual.baixa) return 'Remova o pagamento antes de excluir a parcela.';
          if (atual._count.comprovantes) return 'A parcela tem comprovantes vinculados. Peça a um administrador para removê-los antes de excluí-la.';
          await tx.quadroParcela.delete({ where: { id: atual.id } });
          atividade = `Excluiu uma parcela de ${moeda.format(atual.centavos / 100)}.`;
        } else {
          if (atual.centavos === centavos) return '';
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
  if (operacao === 'importar') {
    try {
      if (!await importarParcelasQuadro(id)) return { erro: 'Nenhuma parcela encontrada para este cartão no Bling.' };
      revalidatePath(`/quadro/cartao/${id}`);
      return { erro: '' };
    } catch {
      return { erro: 'Não foi possível importar as parcelas do Bling agora.' };
    }
  }
  const parcela = form.get('parcela');
  const anexo = form.get('anexo');
  if (!idQuadro(parcela) || (operacao !== 'baixar' && operacao !== 'removerPagamento' && operacao !== 'vincular')
    || (operacao === 'vincular' && !idQuadro(anexo))) return { erro: 'Confira a parcela e o comprovante.' };
  if (operacao === 'removerPagamento' && usuario.role !== 'ADMIN') {
    return { erro: 'Apenas administradores podem remover pagamentos.' };
  }
  try {
    const erro = await prisma.$transaction(async tx => {
      await bloquearFinanceiro(tx, id);
      const registro = await tx.quadroParcela.findFirst({ where: { id: parcela, cartaoId: id }, select: { ordem: true, baixa: true } });
      if (!registro) return 'Parcela indisponível.';
      if (operacao !== 'vincular') {
        const baixar = operacao === 'baixar';
        if (Boolean(registro.baixa) === baixar) return '';
        if (baixar && !await tx.quadroAnexo.findFirst({
          where: { cartaoId: id, parcelaId: parcela, arquivoLocal: true }, select: { id: true },
        })) return 'Anexe um comprovante antes de marcar a parcela como paga.';
        await tx.quadroParcela.update({ where: { id: parcela },
          data: { baixa: baixar ? 'manual' : null, pagoEm: baixar ? new Date() : null } });
        await aplicarEtiquetasDePagamento(tx, id);
      } else {
        const alterado = await tx.quadroAnexo.updateMany({
          where: { id: String(anexo), cartaoId: id, parcelaId: null, arquivoLocal: true },
          data: { parcelaId: parcela },
        });
        if (!alterado.count) return 'Esse anexo já foi vinculado ou está indisponível.';
      }
      const acao = operacao === 'baixar' ? 'Registrou o pagamento'
        : operacao === 'removerPagamento' ? 'Removeu o pagamento' : 'Vinculou um comprovante';
      await tx.quadroComentario.create({ data: { cartaoId: id, ...dadosAtividadeQuadro(usuario, `${acao} na parcela ${registro.ordem + 1}.`) } });
      return '';
    });
    if (!erro) {
      revalidatePath('/quadro');
      revalidatePath(`/quadro/cartao/${id}`);
    }
    return { erro };
  } catch {
    return { erro: 'Não foi possível atualizar o financeiro do cartão.' };
  }
}
