'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { coresEtiquetasQuadro, idQuadro } from '@/lib/quadro';
import { alterarCartaoNoQuadroTrello, criarCartaoNoQuadroTrello, quadroTrelloAtivo, salvarColunaTrello } from '@/lib/integracoes/quadroTrello';

function campo(form: FormData, chave: string, limite: number, opcional = false) {
  const bruto = form.get(chave);
  const valor = typeof bruto === 'string' ? bruto.trim() : '';
  if ((!opcional && !valor) || valor.length > limite) throw new Error(`Confira o campo ${chave}.`);
  return valor;
}

function identificador(form: FormData, chave: string) {
  const valor = form.get(chave);
  if (!idQuadro(valor)) throw new Error('Identificador inválido.');
  return valor;
}

export async function atualizarQuadro(_anterior: { erro?: string }, form: FormData): Promise<{ erro?: string }> {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  const operacao = form.get('operacao');
  let cartaoId: string | undefined;
  let abrir = false;
  try {
    if (operacao === 'coluna') {
      const nome = campo(form, 'nome', 80);
      const coluna = form.get('coluna');
      if (quadroTrelloAtivo()) {
        const referencia = coluna ? 'coluna' : form.get('antes') ? 'antes' : null;
        const origem = referencia ? (await prisma.quadroColuna.findUniqueOrThrow({
          where: { id: identificador(form, referencia) }, select: { origemTrello: true },
        })).origemTrello : undefined;
        if (referencia && !origem) throw new Error('Coluna sem vínculo com o Trello.');
        await salvarColunaTrello(nome, coluna ? origem ?? undefined : undefined, coluna ? undefined : origem ?? undefined);
      } else if (coluna) await prisma.quadroColuna.update({ where: { id: identificador(form, 'coluna') }, data: { nome } });
      else await prisma.$transaction(async tx => {
        const antes = form.get('antes');
        const referencia = antes ? await tx.quadroColuna.findUniqueOrThrow({
          where: { id: identificador(form, 'antes') }, select: { posicao: true },
        }) : null;
        const posicao = referencia?.posicao ?? ((await tx.quadroColuna.aggregate({ _max: { posicao: true } }))._max.posicao ?? -1) + 1;
        if (referencia) await tx.quadroColuna.updateMany({ where: { posicao: { gte: posicao } }, data: { posicao: { increment: 1 } } });
        await tx.quadroColuna.create({ data: { nome, posicao } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } else if (operacao === 'criar') {
      const titulo = campo(form, 'título', 160);
      const colunaId = identificador(form, 'coluna');
      if (quadroTrelloAtivo()) {
        const coluna = await prisma.quadroColuna.findUniqueOrThrow({ where: { id: colunaId }, select: { origemTrello: true } });
        if (!coluna.origemTrello) throw new Error('Coluna sem vínculo com o Trello.');
        cartaoId = await criarCartaoNoQuadroTrello(coluna.origemTrello, titulo);
      } else {
        cartaoId = (await prisma.quadroCartao.create({ data: { titulo, colunaId }, select: { id: true } })).id;
      }
      abrir = true;
    } else {
      cartaoId = identificador(form, 'cartao');
      const id = cartaoId;
      const origem = quadroTrelloAtivo() ? (await prisma.quadroCartao.findUnique({
        where: { id }, select: { origemTrello: true },
      }))?.origemTrello : null;
      if (origem) await atualizarVinculado(form, id, origem, usuario.colaborador?.nome || usuario.apelido || usuario.email);
      else await prisma.$transaction(async tx => {
        const cartao = await tx.quadroCartao.findUnique({ where: { id }, select: { colunaId: true, arquivadoEm: true } });
        if (!cartao) throw new Error('Cartão indisponível.');
        if (cartao.arquivadoEm && operacao !== 'reabrir') throw new Error('Reabra o cartão para editar.');

        switch (operacao) {
          case 'editar':
            await tx.quadroCartao.update({ where: { id }, data: {
              titulo: campo(form, 'título', 160), descricao: campo(form, 'descrição', 16000, true),
            } });
            break;
          case 'mover': {
            const colunaId = identificador(form, 'coluna');
            await tx.quadroEspelho.deleteMany({ where: { cartaoId: id, colunaId } });
            await tx.quadroCartao.update({ where: { id }, data: { colunaId } });
            break;
          }
          case 'espelhar': {
            const colunaId = identificador(form, 'coluna');
            if (colunaId === cartao.colunaId) throw new Error('Escolha outra coluna para o espelho.');
            await tx.quadroEspelho.createMany({ data: [{ cartaoId: id, colunaId }], skipDuplicates: true });
            break;
          }
          case 'removerEspelho':
            await tx.quadroEspelho.deleteMany({ where: { cartaoId: id, colunaId: identificador(form, 'coluna') } });
            break;
          case 'comentar':
            await tx.quadroComentario.create({ data: { cartaoId: id, autorId: usuario.id,
              autor: (usuario.colaborador?.nome || usuario.apelido || usuario.email).slice(0, 160), texto: campo(form, 'comentário', 4000) } });
            break;
          case 'etiqueta': {
            const etiqueta = identificador(form, 'etiqueta');
            const vinculo = form.get('marcada') === '1' ? { connect: { id: etiqueta } } : { disconnect: { id: etiqueta } };
            await tx.quadroCartao.update({ where: { id }, data: { etiquetas: vinculo } });
            break;
          }
          case 'criarEtiqueta': {
            const nome = campo(form, 'nome', 80);
            const cor = campo(form, 'cor', 16);
            if (!Object.hasOwn(coresEtiquetasQuadro, cor)) throw new Error('Selecione uma cor válida.');
            const chave = nome.toLocaleLowerCase('pt-BR').slice(0, 80);
            const etiqueta = await tx.quadroEtiqueta.upsert({ where: { chave }, update: {}, create: { chave, nome, cor } });
            await tx.quadroCartao.update({ where: { id }, data: { etiquetas: { connect: { id: etiqueta.id } } } });
            break;
          }
          case 'checklist':
            await tx.quadroChecklist.create({ data: { cartaoId: id, titulo: campo(form, 'item', 200) } });
            break;
          case 'marcar':
          case 'removerItem': {
            const where = { cartaoId: id, id: identificador(form, 'item') };
            const resultado = operacao === 'marcar'
              ? await tx.quadroChecklist.updateMany({ where, data: { concluido: form.get('concluido') === '1' } })
              : await tx.quadroChecklist.deleteMany({ where });
            if (!resultado.count) throw new Error('Item indisponível.');
            break;
          }
          case 'arquivar':
          case 'reabrir':
            await tx.quadroCartao.update({ where: { id }, data: { arquivadoEm: operacao === 'arquivar' ? new Date() : null } });
            break;
          default:
            throw new Error('Operação inválida.');
        }
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    }
  } catch (erro) {
    if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2034') return { erro: 'O cartão mudou. Atualize e tente novamente.' };
    return { erro: erro instanceof Error && erro.constructor === Error ? erro.message : 'Não foi possível salvar a alteração.' };
  }
  revalidatePath('/quadro');
  if (cartaoId) revalidatePath(`/quadro/cartao/${cartaoId}`);
  if (abrir) redirect(`/quadro/cartao/${cartaoId}`);
  return {};
}

async function atualizarVinculado(form: FormData, cartaoId: string, origem: string, autor: string) {
  const tipo = form.get('operacao');
  switch (tipo) {
    case 'editar':
      await alterarCartaoNoQuadroTrello(origem, { tipo, titulo: campo(form, 'título', 160), descricao: campo(form, 'descrição', 16000, true),
        tituloAnterior: String(form.get('tituloAnterior') ?? ''), descricaoAnterior: String(form.get('descricaoAnterior') ?? '') });
      break;
    case 'mover': {
      const coluna = await prisma.quadroColuna.findUnique({ where: { id: identificador(form, 'coluna') }, select: { origemTrello: true } });
      if (!coluna?.origemTrello) throw new Error('Coluna sem vínculo com o Trello.');
      await alterarCartaoNoQuadroTrello(origem, { tipo, colunaId: coluna.origemTrello });
      break;
    }
    case 'arquivar':
    case 'reabrir':
      await alterarCartaoNoQuadroTrello(origem, { tipo });
      break;
    case 'comentar':
      await alterarCartaoNoQuadroTrello(origem, { tipo, autor, texto: campo(form, 'comentário', 4000) });
      break;
    case 'checklist':
      await alterarCartaoNoQuadroTrello(origem, { tipo, titulo: campo(form, 'item', 200) });
      break;
    case 'marcar':
    case 'removerItem': {
      const item = await prisma.quadroChecklist.findFirst({ where: { cartaoId, id: identificador(form, 'item') },
        select: { origemTrello: true, grupoTrello: true } });
      if (!item?.origemTrello || !item.grupoTrello) throw new Error('Item indisponível no Trello.');
      await alterarCartaoNoQuadroTrello(origem, { tipo, id: item.origemTrello, grupo: item.grupoTrello, concluido: form.get('concluido') === '1' });
      break;
    }
    case 'etiqueta': {
      const etiqueta = await prisma.quadroEtiqueta.findUnique({ where: { id: identificador(form, 'etiqueta') }, select: { origemTrello: true } });
      if (!etiqueta?.origemTrello) throw new Error('Etiqueta indisponível no Trello.');
      await alterarCartaoNoQuadroTrello(origem, { tipo, id: etiqueta.origemTrello, marcada: form.get('marcada') === '1' });
      break;
    }
    case 'criarEtiqueta': {
      const nome = campo(form, 'nome', 80);
      const cor = campo(form, 'cor', 16);
      if (!Object.hasOwn(coresEtiquetasQuadro, cor)) throw new Error('Selecione uma cor válida.');
      await alterarCartaoNoQuadroTrello(origem, { tipo, nome, cor });
      break;
    }
    case 'removerEspelho': {
      const espelho = await prisma.quadroEspelho.findUnique({ where: { cartaoId_colunaId: { cartaoId, colunaId: identificador(form, 'coluna') } },
        select: { origemTrello: true } });
      if (!espelho?.origemTrello) throw new Error('Espelho indisponível no Trello.');
      await alterarCartaoNoQuadroTrello(origem, { tipo, id: espelho.origemTrello });
      break;
    }
    case 'espelhar':
      throw new Error('Crie o espelho nativo pelo Trello para que apareça também no quadro.');
    default:
      throw new Error('Operação inválida.');
  }
}
