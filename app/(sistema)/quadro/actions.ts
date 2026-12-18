'use server';

import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { revalidatePath } from 'next/cache';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { colunaConcluidoQuadro, colunaDeConclusaoQuadro, corHexEtiquetaQuadro, coresEtiquetasQuadro, idQuadro, manterColunaAoConcluirQuadro, ordemColunaQuadro, rotuloEntregaQuadro } from '@/lib/quadro';
import { alterarCartaoNoQuadroTrello, alterarResponsavelQuadroTrello, criarCartaoNoQuadroTrello, listarMembrosQuadroTrello, quadroTrelloAtivo, reordenarColunaTrello, salvarColunaTrello, salvarTextoTrello } from '@/lib/integracoes/quadroTrello';
import { listarVendedoresQuadro, membroDoVendedor, responsaveisSistemaQuadro } from '@/lib/vendedoresQuadro';
import { chaveCartaoLocal } from '@/lib/chaveCartao';
import { dadosAtividadeQuadro } from '@/lib/atividadeQuadro';
import { idsOrdenadosDaColuna } from '@/lib/cartoesQuadro';
import { etiquetaEntrada, etiquetaTotal, tipoEtiquetaFinanceira } from '@/lib/etiquetasFinanceiras';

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
  if (!idQuadro(id) || !ordemColunaQuadro(ordem) || ordem === 'manual') return { erro: 'Opção de ordenação inválida.' };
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
  const usuario = await exigirUsuario(PERFIS_QUADRO);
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
      await prisma.$transaction(async tx => {
        const alterado = await tx.$executeRaw`
          UPDATE "QuadroCartao" SET "responsaveisSistema" = CASE
            WHEN ${adicionar} THEN array_append("responsaveisSistema", ${vendedorId})
            ELSE array_remove("responsaveisSistema", ${vendedorId}) END
          WHERE id = ${id}::uuid AND "arquivadoEm" IS NULL AND
            (${vendedorId} = ANY("responsaveisSistema")) <> ${adicionar}
        `;
        if (alterado) await tx.quadroComentario.create({ data: { cartaoId: id,
          ...dadosAtividadeQuadro(usuario, adicionar ? `Adicionou “${vendedor.nome}” aos responsáveis.` : `Removeu “${vendedor.nome}” dos responsáveis.`),
        } });
      });
    } else {
      if (adicionar || !cartao.responsavelIds.includes(membro)) return { erro: 'Responsável indisponível.' };
      if (origem) await alterarResponsavelQuadroTrello(origem, membro, false);
      else await prisma.$transaction(async tx => {
        const alterado = await tx.$executeRaw`
          UPDATE "QuadroCartao" q SET "responsavelIds" = array_remove(q."responsavelIds", ${membro}),
            "responsaveisTrello" = ARRAY(SELECT nome FROM unnest(q."responsaveisTrello") WITH ORDINALITY n(nome, pos)
              WHERE q."responsavelIds"[pos::int] IS DISTINCT FROM ${membro} ORDER BY pos)
          WHERE q.id = ${id}::uuid AND "arquivadoEm" IS NULL AND ${membro} = ANY(q."responsavelIds")
        `;
        const nome = cartao.responsaveisTrello[cartao.responsavelIds.indexOf(membro)];
        if (alterado) await tx.quadroComentario.create({ data: { cartaoId: id,
          ...dadosAtividadeQuadro(usuario, nome ? `Removeu “${nome}” dos responsáveis.` : 'Removeu um responsável.'),
        } });
      });
    }
    revalidatePath('/quadro');
    revalidatePath(`/quadro/cartao/${id}`);
    return {};
  } catch {
    return { erro: 'Não foi possível atualizar os responsáveis. Atualize o cartão e tente novamente.' };
  }
}

export async function excluirCartaoQuadro(id: string, senha: string): Promise<{ erro?: string }> {
  const usuario = await exigirUsuario(['ADMIN']);
  if (!idQuadro(id)) return { erro: 'Cartão inválido.' };
  if (typeof senha !== 'string' || !senha || senha.length > 256) return { erro: 'Informe sua senha.' };
  try {
    const conta = await prisma.user.findFirst({ where: { id: usuario.id, role: 'ADMIN' }, select: { password: true } });
    if (!conta || !await bcrypt.compare(senha, conta.password)) return { erro: 'Senha incorreta.' };
    await prisma.$transaction(async tx => {
      const cartao = await tx.quadroCartao.findUnique({ where: { id },
        select: { excluidoEm: true, arquivadoEm: true, atalhoTrello: true } });
      if (!cartao) throw new Error('Cartão indisponível.');
      if (cartao.excluidoEm) return;
      const agora = new Date();
      await tx.quadroCartao.update({ where: { id }, data: { excluidoEm: agora, arquivadoEm: cartao.arquivadoEm ?? agora } });
      await tx.pedidoCliente.updateMany({ where: { cartao: { in: [chaveCartaoLocal(id), ...(cartao.atalhoTrello ? [cartao.atalhoTrello] : [])] } },
        data: { excluidoEm: agora } });
      await tx.quadroComentario.create({ data: { cartaoId: id, ...dadosAtividadeQuadro(usuario, 'Excluiu o cartão.') } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    revalidatePath('/quadro');
    revalidatePath(`/quadro/cartao/${id}`);
    revalidatePath('/atendimento');
    return {};
  } catch {
    return { erro: 'Não foi possível excluir o cartão. Atualize e tente novamente.' };
  }
}

export async function salvarTextoCartao(id: string, tipo: 'titulo' | 'descricao', anterior: string, rascunho: string): Promise<{ texto?: string; erro?: string }> {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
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
        if (alterado.count && texto !== anterior) await tx.quadroComentario.create({
          data: { cartaoId: id, ...dadosAtividadeQuadro(usuario, tipo === 'titulo' ? 'Alterou o título do cartão.' : 'Editou a descrição.') },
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
  if (usuario.role !== 'ADMIN' && (operacao === 'reordenarColuna' || operacao === 'excluirColuna'
    || (operacao === 'coluna' && Boolean(form.get('coluna'))))) {
    return { erro: 'Apenas administradores podem renomear, mover ou excluir colunas.' };
  }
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
    } else if (operacao === 'excluirColuna') {
      const id = identificador(form, 'coluna');
      await prisma.$transaction(async tx => {
        const alterada = await tx.quadroColuna.updateMany({ where: {
          id, arquivada: false,
          cartoes: { none: { arquivadoEm: null, excluidoEm: null } },
          espelhos: { none: { cartao: { arquivadoEm: null, excluidoEm: null } } },
        }, data: { arquivada: true } });
        if (alterada.count) return;
        const coluna = await tx.quadroColuna.findUnique({ where: { id }, select: { arquivada: true } });
        if (!coluna) throw new Error('Coluna indisponível.');
        if (!coluna.arquivada) throw new Error('Mova os cartões e espelhos ativos para outra coluna antes de excluir.');
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } else if (operacao === 'reordenarCartao') {
      const coluna = identificador(form, 'coluna');
      const cartao = identificador(form, 'cartao');
      const referencia = identificador(form, 'referencia');
      const lado = form.get('lado');
      if (cartao === referencia || (lado !== 'antes' && lado !== 'depois')) return { erro: 'Posição inválida.' };
      await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${usuario.id} FOR UPDATE`;
        const atual = await idsOrdenadosDaColuna(tx, usuario.id, coluna);
        const origem = atual.indexOf(cartao);
        if (origem < 0) throw new Error('O cartão não está mais nesta coluna.');
        const ordem = atual.filter(id => id !== cartao);
        const destino = ordem.indexOf(referencia);
        if (destino < 0) throw new Error('A posição do cartão mudou. Tente novamente.');
        const posicao = destino + Number(lado === 'depois');
        if (posicao === origem) return;
        ordem.splice(posicao, 0, cartao);
        const posicoes = Object.fromEntries(ordem.map((id, indice) => [id, indice]));
        await tx.$executeRaw`
          UPDATE "User" SET "quadroOrdenacaoColunas" =
            jsonb_set("quadroOrdenacaoColunas", ARRAY[${coluna}]::text[], ${JSON.stringify(posicoes)}::jsonb)
          WHERE id = ${usuario.id}
        `;
      });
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
        const coluna = await prisma.quadroColuna.findFirst({ where: { id: colunaId, arquivada: false }, select: { nome: true } });
        if (!coluna) throw new Error('Coluna indisponível.');
        cartaoId = (await prisma.quadroCartao.create({
          data: { titulo, colunaId, concluido: colunaDeConclusaoQuadro(coluna.nome),
            comentarios: { create: dadosAtividadeQuadro(usuario, `Criou o cartão em “${coluna.nome}”.`) } },
          select: { id: true },
        })).id;
      }
      abrir = true;
    } else {
      cartaoId = identificador(form, 'cartao');
      const id = cartaoId;
      const origem = quadroTrelloAtivo() ? (await prisma.quadroCartao.findUnique({
        where: { id }, select: { origemTrello: true },
      }))?.origemTrello : null;
      if (origem && operacao !== 'conclusao') await atualizarVinculado(form, id, origem, usuario.colaborador?.nome || usuario.apelido || usuario.email, usuario.role === 'ADMIN');
      else await prisma.$transaction(async tx => {
        if (operacao === 'espelhar') await tx.$queryRaw`SELECT id FROM "QuadroCartao" WHERE id = ${id}::uuid FOR UPDATE`;
        const cartao = await tx.quadroCartao.findUnique({ where: { id }, select: {
          colunaId: true, excluidoEm: true, arquivadoEm: true, entregaEm: true, coluna: { select: { nome: true } },
        } });
        if (!cartao || cartao.excluidoEm) throw new Error('Cartão indisponível.');
        if (cartao.arquivadoEm && operacao !== 'reabrir') throw new Error('Reabra o cartão para editar.');

        const nomeColunaOriginal = cartao.coluna.nome;
        const registrar = (texto: string) => tx.quadroComentario.create({ data: { cartaoId: id, ...dadosAtividadeQuadro(usuario, texto) } });
        async function marcarConclusao(concluido: boolean) {
          const alterado = await tx.quadroCartao.updateMany({
            where: { id, arquivadoEm: null, concluido: !concluido }, data: { concluido },
          });
          if (alterado.count) await registrar(concluido ? 'Marcou o cartão como concluído.' : 'Removeu a conclusão do cartão.');
        }
        async function moverOriginal(destino: { id: string; nome: string }) {
          await tx.quadroEspelho.deleteMany({ where: { cartaoId: id, colunaId: destino.id } });
          await tx.quadroCartao.update({ where: { id }, data: { colunaId: destino.id } });
          await registrar(`Moveu o cartão de “${nomeColunaOriginal}” para “${destino.nome}”.`);
        }
        switch (operacao) {
          case 'conclusao': {
            const valor = form.get('concluido');
            if (valor !== '0' && valor !== '1') throw new Error('Confira a situação do cartão.');
            if (valor === '1' && !manterColunaAoConcluirQuadro(nomeColunaOriginal)) {
              const colunas = await tx.quadroColuna.findMany({
                where: { arquivada: false }, select: { id: true, nome: true },
                orderBy: [{ posicao: 'asc' }, { id: 'asc' }],
              });
              const destino = colunas.find(coluna => colunaConcluidoQuadro(coluna.nome));
              if (!destino) throw new Error('A coluna Concluído está indisponível.');
              await moverOriginal(destino);
            }
            await marcarConclusao(valor === '1');
            break;
          }
          case 'entrega': {
            const entregaEm = lerDataEntrega(form);
            if (entregaEm?.getTime() === cartao.entregaEm?.getTime()) break;
            await tx.quadroCartao.update({ where: { id }, data: { entregaEm } });
            await registrar(entregaEm ? `Definiu a entrega para ${rotuloEntregaQuadro.format(entregaEm)}.` : 'Removeu a data de entrega.');
            break;
          }
          case 'mover': {
            const colunaId = identificador(form, 'coluna');
            if (colunaId === cartao.colunaId) break;
            const destino = await tx.quadroColuna.findFirst({ where: { id: colunaId, arquivada: false }, select: { id: true, nome: true } });
            if (!destino) throw new Error('Coluna indisponível.');
            await moverOriginal(destino);
            if (colunaDeConclusaoQuadro(destino.nome)) await marcarConclusao(true);
            break;
          }
          case 'moverEspelho': {
            const colunaId = identificador(form, 'coluna');
            const anterior = identificador(form, 'origem');
            if (anterior === colunaId) break;
            const destinos = await tx.quadroColuna.findFirst({ where: { id: colunaId, arquivada: false }, select: { nome: true } });
            if (!destinos || colunaId === cartao.colunaId || await tx.quadroEspelho.findUnique({
              where: { cartaoId_colunaId: { cartaoId: id, colunaId } }, select: { cartaoId: true },
            })) throw new Error('A nova coluna está indisponível ou já contém este cartão.');
            const alterado = await tx.quadroEspelho.updateMany({ where: { cartaoId: id, colunaId: anterior }, data: { colunaId } });
            if (!alterado.count) throw new Error('Espelho indisponível.');
            await registrar(`Moveu um espelho para “${destinos.nome}”.`);
            if (colunaDeConclusaoQuadro(destinos.nome)) await marcarConclusao(true);
            break;
          }
          case 'espelhar': {
            const colunaId = identificador(form, 'coluna');
            if (colunaId === cartao.colunaId) throw new Error('Escolha outra coluna para o espelho.');
            const destino = await tx.quadroColuna.findFirst({ where: { id: colunaId, arquivada: false }, select: { nome: true } });
            if (!destino) throw new Error('Coluna indisponível.');
            const criado = await tx.quadroEspelho.createMany({ data: [{ cartaoId: id, colunaId }], skipDuplicates: true });
            if (criado.count) await registrar(`Criou um espelho em “${destino.nome}”.`);
            break;
          }
          case 'removerEspelho': {
            const colunaId = identificador(form, 'coluna');
            const removido = await tx.quadroEspelho.deleteMany({ where: { cartaoId: id, colunaId } });
            if (removido.count) {
              const coluna = await tx.quadroColuna.findUniqueOrThrow({ where: { id: colunaId }, select: { nome: true } });
              await registrar(`Removeu o espelho de “${coluna.nome}”.`);
            }
            break;
          }
          case 'comentar':
            await tx.quadroComentario.create({ data: { cartaoId: id, autorId: usuario.id,
              autor: (usuario.colaborador?.nome || usuario.apelido || usuario.email).slice(0, 160), texto: campo(form, 'comentário', 4000) } });
            break;
          case 'excluirComentario': {
            const removido = await tx.quadroComentario.deleteMany({
              where: { id: identificador(form, 'comentario'), cartaoId: id, atividade: false },
            });
            if (!removido.count) throw new Error('Comentário indisponível para exclusão.');
            await registrar('Excluiu um comentário.');
            break;
          }
          case 'etiqueta': {
            const etiqueta = identificador(form, 'etiqueta');
            const marcada = form.get('marcada') === '1';
            const registro = await tx.quadroEtiqueta.findUniqueOrThrow({ where: { id: etiqueta },
              select: { chave: true, nome: true, _count: { select: { cartoes: { where: { id } } } } } });
            if (usuario.role !== 'ADMIN' && tipoEtiquetaFinanceira(registro)) throw new Error('Atualize esta etiqueta pelo Financeiro.');
            if (Boolean(registro._count.cartoes) === marcada) break;
            const vinculo = marcada ? { connect: { id: etiqueta } } : { disconnect: { id: etiqueta } };
            await tx.quadroCartao.update({ where: { id }, data: { etiquetas: vinculo } });
            await registrar(marcada ? `Aplicou a etiqueta “${registro.nome}”.` : `Removeu a etiqueta “${registro.nome}”.`);
            break;
          }
          case 'criarEtiqueta': {
            const nome = campo(form, 'nome', 80);
            const cor = campo(form, 'cor', 16).toLowerCase();
            if (!corHexEtiquetaQuadro.test(cor) && !Object.hasOwn(coresEtiquetasQuadro, cor)) throw new Error('Informe uma cor hexadecimal válida.');
            const chave = nome.toLocaleLowerCase('pt-BR').slice(0, 80);
            if (usuario.role !== 'ADMIN' && tipoEtiquetaFinanceira({ chave, nome })) throw new Error('Atualize esta etiqueta pelo Financeiro.');
            const etiqueta = await tx.quadroEtiqueta.upsert({ where: { chave }, update: {}, create: { chave, nome, cor } });
            await tx.quadroCartao.update({ where: { id }, data: { etiquetas: { connect: { id: etiqueta.id } } } });
            await registrar(`Aplicou a etiqueta “${etiqueta.nome}”.`);
            break;
          }
          case 'editarEtiqueta': {
            const etiqueta = identificador(form, 'etiqueta');
            const nome = campo(form, 'nome', 80);
            const cor = campo(form, 'cor', 16).toLowerCase();
            if (!corHexEtiquetaQuadro.test(cor) && !Object.hasOwn(coresEtiquetasQuadro, cor)) throw new Error('Informe uma cor hexadecimal válida.');
            const anterior = await tx.quadroEtiqueta.findUnique({ where: { id: etiqueta }, select: { chave: true, nome: true, cor: true } });
            if (!anterior) throw new Error('Etiqueta indisponível.');
            if (anterior.nome !== form.get('nomeAnterior') || anterior.cor !== form.get('corAnterior')) {
              throw new Error('Esta etiqueta foi alterada em outra sessão. Reabra a edição para atualizar.');
            }
            if (anterior.nome === nome && anterior.cor === cor) break;
            const tipoFinanceiro = tipoEtiquetaFinanceira(anterior);
            if (tipoFinanceiro && usuario.role !== 'ADMIN' && nome !== anterior.nome) {
              throw new Error('Apenas administradores podem renomear esta etiqueta financeira.');
            }
            const chave = nome.toLocaleLowerCase('pt-BR');
            if ((chave === etiquetaEntrada && tipoFinanceiro !== 'entrada') || (chave === etiquetaTotal && tipoFinanceiro !== 'total')) {
              throw new Error('Este nome está reservado para o financeiro.');
            }
            const renomeada = chave !== anterior.nome.toLocaleLowerCase('pt-BR');
            if (renomeada && await tx.quadroEtiqueta.findFirst({
              where: { id: { not: etiqueta }, nome: { equals: nome, mode: 'insensitive' } }, select: { id: true },
            })) throw new Error('Já existe uma etiqueta com esse nome.');
            const chaveFinanceira = tipoFinanceiro === 'entrada' ? etiquetaEntrada : etiquetaTotal;
            const gravada = await tx.quadroEtiqueta.updateMany({ where: { id: etiqueta, nome: anterior.nome, cor: anterior.cor, chave: anterior.chave },
              data: { nome, cor, ...(renomeada ? { chave: tipoFinanceiro ? chaveFinanceira : chave } : {}) } });
            if (!gravada.count) throw new Error('Esta etiqueta foi alterada em outra sessão. Reabra a edição para atualizar.');
            await registrar(anterior.nome === nome ? `Mudou a cor da etiqueta “${nome}”.` : `Editou a etiqueta “${anterior.nome}” para “${nome}”.`);
            break;
          }
          case 'checklist': {
            const titulo = campo(form, 'item', 200);
            await tx.quadroChecklist.create({ data: { cartaoId: id, titulo } });
            await registrar(`Adicionou ao checklist “${titulo}”.`);
            break;
          }
          case 'ordenarChecklist': {
            const item = identificador(form, 'item');
            const referencia = identificador(form, 'referencia');
            const lado = form.get('lado');
            if (item === referencia || (lado !== 'antes' && lado !== 'depois')) throw new Error('Posição inválida.');
            const itens = await tx.quadroChecklist.findMany({
              where: { cartaoId: id, removidoEm: null },
              orderBy: [{ posicao: { sort: 'asc', nulls: 'last' } }, { criadoEm: 'asc' }, { id: 'asc' }],
              select: { id: true, titulo: true, posicao: true },
            });
            const origem = itens.findIndex(registro => registro.id === item);
            if (origem < 0) throw new Error('Item indisponível.');
            const [movido] = itens.splice(origem, 1);
            const vizinho = itens.findIndex(registro => registro.id === referencia);
            if (vizinho < 0) throw new Error('A posição mudou. Tente novamente.');
            const destino = vizinho + Number(lado === 'depois');
            if (destino === origem) break;
            itens.splice(destino, 0, movido);
            for (const [posicao, registro] of itens.entries()) {
              if (registro.posicao !== posicao) await tx.quadroChecklist.update({ where: { id: registro.id }, data: { posicao } });
            }
            await registrar(`Reordenou “${movido.titulo}” no checklist.`);
            break;
          }
          case 'marcar':
          case 'removerItem': {
            const where = { cartaoId: id, id: identificador(form, 'item'), removidoEm: null };
            const item = await tx.quadroChecklist.findFirst({ where, select: { titulo: true, concluido: true } });
            if (!item) throw new Error('Item indisponível.');
            const concluido = form.get('concluido') === '1';
            if (operacao === 'marcar' && item.concluido === concluido) break;
            const resultado = operacao === 'marcar'
              ? await tx.quadroChecklist.updateMany({ where, data: { concluido } })
              : await tx.quadroChecklist.updateMany({ where, data: { removidoEm: new Date() } });
            if (!resultado.count) throw new Error('Item indisponível.');
            const acao = operacao === 'removerItem' ? 'Removeu do checklist' : concluido ? 'Concluiu no checklist' : 'Desmarcou no checklist';
            await registrar(`${acao} “${item.titulo}”.`);
            break;
          }
          case 'arquivar':
          case 'reabrir':
            if (operacao === 'reabrir' && !cartao.arquivadoEm) break;
            await tx.quadroCartao.update({ where: { id }, data: { arquivadoEm: operacao === 'arquivar' ? new Date() : null } });
            await registrar(operacao === 'arquivar' ? 'Arquivou o cartão.' : 'Reabriu o cartão.');
            break;
          default:
            throw new Error('Operação inválida.');
        }
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    }
  } catch (erro) {
    if (operacao === 'editarEtiqueta' && erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002') {
      return { erro: 'Já existe uma etiqueta com esse nome.' };
    }
    if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2034') return { erro: 'O cartão mudou. Atualize e tente novamente.' };
    return { erro: erro instanceof Error && erro.constructor === Error ? erro.message : 'Não foi possível salvar a alteração.' };
  }
  revalidatePath('/quadro');
  if (cartaoId) revalidatePath(`/quadro/cartao/${cartaoId}`);
  if (operacao === 'editarEtiqueta') revalidatePath('/quadro/cartao/[id]', 'page');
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

async function atualizarVinculado(form: FormData, cartaoId: string, origem: string, autor: string, administrador: boolean) {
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
      const etiqueta = await prisma.quadroEtiqueta.findUnique({ where: { id: identificador(form, 'etiqueta') },
        select: { origemTrello: true, chave: true, nome: true } });
      if (!etiqueta?.origemTrello) throw new Error('Etiqueta indisponível no Trello.');
      if (!administrador && tipoEtiquetaFinanceira(etiqueta)) throw new Error('Atualize esta etiqueta pelo Financeiro.');
      await alterarCartaoNoQuadroTrello(origem, { tipo, id: etiqueta.origemTrello, marcada: form.get('marcada') === '1' });
      break;
    }
    case 'criarEtiqueta': {
      const nome = campo(form, 'nome', 80);
      if (!administrador && tipoEtiquetaFinanceira({ chave: '', nome })) throw new Error('Atualize esta etiqueta pelo Financeiro.');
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
