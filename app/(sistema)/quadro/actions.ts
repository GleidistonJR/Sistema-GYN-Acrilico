'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { coresEtiquetasQuadro, idQuadro, ordemColunaQuadro } from '@/lib/quadro';
import { alterarCartaoNoQuadroTrello, alterarResponsavelQuadroTrello, criarCartaoNoQuadroTrello, listarMembrosQuadroTrello, quadroTrelloAtivo, reordenarColunaTrello, salvarColunaTrello, salvarTextoTrello } from '@/lib/integracoes/quadroTrello';
import { listarVendedoresQuadro, membroDoVendedor, responsaveisSistemaQuadro } from '@/lib/vendedoresQuadro';
import { chaveCartaoLocal } from '@/lib/chaveCartao';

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

export async function lembrarColunaRecolhida(id: string, recolhida: boolean) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  if (!idQuadro(id) || typeof recolhida !== 'boolean') return { erro: 'Coluna inválida.' };
  try {
    if (recolhida) {
      await prisma.$executeRaw`
        UPDATE "User" SET "quadroColunasRecolhidas" = array_append("quadroColunasRecolhidas", ${id})
        WHERE id = ${usuario.id} AND NOT (${id} = ANY("quadroColunasRecolhidas"))
          AND EXISTS (SELECT 1 FROM "QuadroColuna" WHERE id = ${id}::uuid)
      `;
    } else await prisma.$executeRaw`
      UPDATE "User" SET "quadroColunasRecolhidas" = array_remove("quadroColunasRecolhidas", ${id})
      WHERE id = ${usuario.id} AND ${id} = ANY("quadroColunasRecolhidas")
    `;
    return {};
  } catch {
    return { erro: 'Não foi possível guardar a preferência da coluna.' };
  }
}

export async function ordenarColunaQuadro(id: string, ordem: string) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  if (!idQuadro(id) || !ordemColunaQuadro(ordem)) return { erro: 'Opção de ordenação inválida.' };
  try {
    const atualizada = await prisma.$executeRaw`
      UPDATE "User"
      SET "quadroOrdenacaoColunas" = jsonb_set("quadroOrdenacaoColunas", ARRAY[${id}]::text[], to_jsonb(${ordem}::text))
      WHERE id = ${usuario.id} AND EXISTS (SELECT 1 FROM "QuadroColuna" WHERE id = ${id}::uuid)
    `;
    if (!atualizada) return { erro: 'Coluna indisponível.' };
    revalidatePath('/quadro');
    return {};
  } catch {
    return { erro: 'Não foi possível guardar a ordem da coluna.' };
  }
}

export async function alterarResponsavelQuadro(id: string, membro: string, adicionar: boolean): Promise<{ erro?: string }> {
  await exigirUsuario(PERFIS_QUADRO);
  if (!idQuadro(id) || typeof membro !== 'string' || !membro || membro.length > 160 || typeof adicionar !== 'boolean') {
    return { erro: 'Confira o responsável selecionado.' };
  }
  try {
    const cartao = await prisma.quadroCartao.findUnique({ where: { id }, select: {
      origemTrello: true, arquivadoEm: true, responsavelIds: true, responsaveisTrello: true, responsaveisSistema: true,
    } });
    if (!cartao || cartao.arquivadoEm) return { erro: 'Cartão indisponível para edição.' };
    const origem = quadroTrelloAtivo() ? cartao.origemTrello : null;
    if (membro.startsWith('sistema:')) {
      const vendedorId = membro.slice('sistema:'.length);
      const opcoes = adicionar ? await listarVendedoresQuadro() : await responsaveisSistemaQuadro(cartao.responsaveisSistema);
      const vendedor = opcoes.find(pessoa => pessoa.id === membro);
      if (!vendedor) return { erro: 'Vendedor indisponível.' };
      if (origem) {
        const membros = adicionar ? await listarMembrosQuadroTrello()
          : cartao.responsavelIds.map((id, i) => ({ id, nome: cartao.responsaveisTrello[i] }));
        const correspondente = membroDoVendedor(vendedor, membros);
        if (correspondente) {
          await alterarResponsavelQuadroTrello(origem, correspondente.id, adicionar);
          if (adicionar) {
            revalidatePath('/quadro');
            revalidatePath(`/quadro/cartao/${id}`);
            return {};
          }
        }
      }
      await prisma.$executeRaw`
        UPDATE "QuadroCartao" SET "responsaveisSistema" = CASE
          WHEN NOT ${adicionar} THEN array_remove("responsaveisSistema", ${vendedorId})
          WHEN ${vendedorId} = ANY("responsaveisSistema") THEN "responsaveisSistema"
          ELSE array_append("responsaveisSistema", ${vendedorId}) END
        WHERE id = ${id}::uuid AND "arquivadoEm" IS NULL
      `;
    } else {
      if (adicionar || !cartao.responsavelIds.includes(membro)) return { erro: 'Responsável indisponível.' };
      if (origem) await alterarResponsavelQuadroTrello(origem, membro, false);
      else await prisma.$executeRaw`
        UPDATE "QuadroCartao" q SET "responsavelIds" = array_remove(q."responsavelIds", ${membro}),
          "responsaveisTrello" = ARRAY(SELECT nome FROM unnest(q."responsaveisTrello") WITH ORDINALITY n(nome, pos)
            WHERE q."responsavelIds"[pos::int] IS DISTINCT FROM ${membro} ORDER BY pos)
        WHERE q.id = ${id}::uuid AND "arquivadoEm" IS NULL
      `;
    }
    revalidatePath('/quadro');
    revalidatePath(`/quadro/cartao/${id}`);
    return {};
  } catch {
    return { erro: 'Não foi possível atualizar os responsáveis. Atualize o cartão e tente novamente.' };
  }
}

export async function salvarTextoCartao(id: string, tipo: 'titulo' | 'descricao', anterior: string, rascunho: string): Promise<{ texto?: string; erro?: string }> {
  await exigirUsuario(PERFIS_QUADRO);
  if (!idQuadro(id) || (tipo !== 'titulo' && tipo !== 'descricao') || typeof anterior !== 'string' || typeof rascunho !== 'string') {
    return { erro: 'Alteração inválida.' };
  }
  const texto = tipo === 'titulo' ? rascunho.trim() : rascunho;
  const limite = tipo === 'titulo' ? 160 : 16000;
  if (texto.length > limite || anterior.length > limite || (tipo === 'titulo' && !texto)) return { erro: 'Confira o texto do cartão.' };
  try {
    const cartao = await prisma.quadroCartao.findUnique({ where: { id }, select: { arquivadoEm: true, origemTrello: true, atalhoTrello: true } });
    if (!cartao || cartao.arquivadoEm) return { erro: 'Cartão indisponível para edição.' };
    let confirmado = texto;
    if (cartao.origemTrello && quadroTrelloAtivo()) confirmado = await salvarTextoTrello(cartao.origemTrello, tipo, anterior, texto);
    else {
      const registro = await prisma.$transaction(async tx => {
        const alterado = await tx.quadroCartao.updateMany({
          where: { id, arquivadoEm: null, [tipo]: anterior }, data: { [tipo]: texto },
        });
        if (alterado.count && tipo === 'titulo') await tx.pedidoCliente.updateMany({
          where: { cartao: cartao.atalhoTrello ?? chaveCartaoLocal(id) }, data: { titulo: texto },
        });
        return alterado;
      });
      if (!registro.count) return { erro: 'O texto mudou. Atualize o cartão antes de salvar.' };
    }
    revalidatePath('/quadro');
    return { texto: confirmado };
  } catch (erro) {
    return { erro: erro instanceof Error && erro.constructor === Error ? erro.message : 'Não foi possível salvar o texto.' };
  }
}

export async function atualizarQuadro(_anterior: { erro?: string }, form: FormData): Promise<{ erro?: string; cartaoCriado?: string }> {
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
    } else if (operacao === 'reordenarColuna') {
      const id = identificador(form, 'coluna');
      const antes = form.has('antes') ? identificador(form, 'antes') : undefined;
      if (id === antes) return {};
      if (quadroTrelloAtivo()) {
        const registros = await prisma.quadroColuna.findMany({
          where: { id: { in: antes ? [id, antes] : [id] }, arquivada: false }, select: { id: true, origemTrello: true },
        });
        const origem = registros.find(coluna => coluna.id === id)?.origemTrello;
        const destino = registros.find(coluna => coluna.id === antes)?.origemTrello;
        if (!origem || (antes && !destino)) throw new Error('Coluna sem vínculo com o Trello.');
        await reordenarColunaTrello(origem, destino ?? undefined);
      } else await prisma.$transaction(async tx => {
        const colunas = await tx.quadroColuna.findMany({ where: { arquivada: false },
          orderBy: [{ posicao: 'asc' }, { criadaEm: 'asc' }, { id: 'asc' }], select: { id: true, posicao: true } });
        const movida = colunas.find(coluna => coluna.id === id);
        if (!movida) throw new Error('Coluna indisponível.');
        const demais = colunas.filter(coluna => coluna.id !== id);
        const posicao = antes ? demais.findIndex(coluna => coluna.id === antes) : demais.length;
        if (posicao < 0) throw new Error('A coluna de destino mudou. Tente novamente.');
        demais.splice(posicao, 0, movida);
        for (const [index, coluna] of demais.entries()) {
          if (coluna.posicao !== index) await tx.quadroColuna.update({ where: { id: coluna.id }, data: { posicao: index } });
        }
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
          case 'entrega':
            await tx.quadroCartao.update({ where: { id }, data: { entregaEm: lerDataEntrega(form) } });
            break;
          case 'mover': {
            const colunaId = identificador(form, 'coluna');
            if (!await tx.quadroColuna.findFirst({ where: { id: colunaId, arquivada: false }, select: { id: true } })) throw new Error('Coluna indisponível.');
            await tx.quadroEspelho.deleteMany({ where: { cartaoId: id, colunaId } });
            await tx.quadroCartao.update({ where: { id }, data: { colunaId } });
            break;
          }
          case 'moverEspelho': {
            const colunaId = identificador(form, 'coluna');
            const anterior = identificador(form, 'origem');
            const destinos = await tx.quadroColuna.findFirst({ where: { id: colunaId, arquivada: false }, select: { id: true } });
            if (!destinos || colunaId === cartao.colunaId || await tx.quadroEspelho.findUnique({
              where: { cartaoId_colunaId: { cartaoId: id, colunaId } }, select: { cartaoId: true },
            })) throw new Error('A nova coluna está indisponível ou já contém este cartão.');
            const alterado = await tx.quadroEspelho.updateMany({ where: { cartaoId: id, colunaId: anterior }, data: { colunaId } });
            if (!alterado.count) throw new Error('Espelho indisponível.');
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
            const where = { cartaoId: id, id: identificador(form, 'item'), removidoEm: null };
            const resultado = operacao === 'marcar'
              ? await tx.quadroChecklist.updateMany({ where, data: { concluido: form.get('concluido') === '1' } })
              : await tx.quadroChecklist.updateMany({ where, data: { removidoEm: new Date() } });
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
  return abrir ? { cartaoCriado: cartaoId } : {};
}

function lerDataEntrega(form: FormData) {
  const valor = form.get('entrega');
  if (valor === '') return null;
  if (typeof valor !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(valor)) throw new Error('Informe uma data de entrega válida.');
  const data = new Date(`${valor}T23:59:00-03:00`);
  const calendario = new Date(`${valor}T00:00:00Z`);
  if (!Number.isFinite(+calendario) || calendario.toISOString().slice(0, 10) !== valor) throw new Error('Informe uma data de entrega válida.');
  return data;
}

async function atualizarVinculado(form: FormData, cartaoId: string, origem: string, autor: string) {
  const tipo = form.get('operacao');
  switch (tipo) {
    case 'entrega':
      await alterarCartaoNoQuadroTrello(origem, { tipo, data: lerDataEntrega(form) });
      break;
    case 'mover':
    case 'moverEspelho': {
      const colunaId = identificador(form, 'coluna');
      const coluna = await prisma.quadroColuna.findFirst({ where: { id: colunaId, arquivada: false }, select: { origemTrello: true } });
      if (!coluna?.origemTrello) throw new Error('Coluna sem vínculo com o Trello.');
      if (tipo === 'moverEspelho') {
        const [espelho, atual, duplicado] = await Promise.all([
          prisma.quadroEspelho.findUnique({
            where: { cartaoId_colunaId: { cartaoId, colunaId: identificador(form, 'origem') } }, select: { origemTrello: true },
          }),
          prisma.quadroCartao.findUnique({ where: { id: cartaoId }, select: { colunaId: true } }),
          prisma.quadroEspelho.findUnique({ where: { cartaoId_colunaId: { cartaoId, colunaId } }, select: { cartaoId: true } }),
        ]);
        if (!espelho?.origemTrello || !atual || atual.colunaId === colunaId || duplicado) throw new Error('O espelho está indisponível ou a coluna já contém este cartão.');
        await alterarCartaoNoQuadroTrello(origem, { tipo, id: espelho.origemTrello, colunaId: coluna.origemTrello });
        await prisma.quadroEspelho.updateMany({ where: { origemTrello: espelho.origemTrello }, data: { colunaId } });
      } else await alterarCartaoNoQuadroTrello(origem, { tipo, colunaId: coluna.origemTrello });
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
