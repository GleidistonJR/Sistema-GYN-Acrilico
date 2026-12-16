'use server';

import { revalidatePath } from 'next/cache';
import { exigirUsuario } from '@/lib/autorizacao';
import { dadosAtividadeQuadro } from '@/lib/atividadeQuadro';
import { aplicarEtiquetasDePagamento, bloquearFinanceiro, importarParcelasQuadro } from '@/lib/integracoes/financeiroQuadro';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { idQuadro } from '@/lib/quadro';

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
