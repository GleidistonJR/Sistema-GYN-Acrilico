'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_ATENDIMENTO, PERFIS_QUADRO, permite } from '@/lib/permissoes';
import { normalizarTelefone, validarTexto } from '@/lib/atendimento/regras';
import { contatoAtivo, contatosDoCartao, dadosContato } from '@/lib/atendimento/contatosCartao';
import { obterOuCriarCliente } from '@/lib/atendimento/obterOuCriarCliente';
import { chaveCartaoLocal } from '@/lib/chaveCartao';
import { numeroPedido } from '@/lib/integracoes/pedidosCliente.mjs';
import { prisma } from '@/lib/prisma';
import { idQuadro } from '@/lib/quadro';
import { dadosAtividadeQuadro } from '@/lib/atividadeQuadro';

export async function alterarContatosPedido(id: string, form: FormData) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  if (!permite(PERFIS_ATENDIMENTO, usuario.role) || !idQuadro(id)) return { erro: 'Cartão indisponível.' };

  const operacao = form.get('operacao');
  if (operacao !== 'vincular' && operacao !== 'remover' && operacao !== 'cadastrar' && operacao !== 'renomear') return { erro: 'Operação inválida.' };
  const remover = operacao === 'remover';
  let novo: { nome: string; telefone: string } | undefined;
  let nome: string | undefined;
  try {
    if (operacao === 'renomear') nome = validarTexto(form.get('nome'), 120);
    if (operacao === 'cadastrar') novo = {
      nome: validarTexto(form.get('nome'), 120), telefone: normalizarTelefone(form.get('telefone')),
    };
  } catch (erro) {
    return { erro: erro instanceof Error ? erro.message : 'Confira o nome e o telefone.' };
  }
  const clienteId = form.get('cliente');
  if (!novo && (typeof clienteId !== 'string' || !clienteId || clienteId.length > 100)) return { erro: 'Contato inválido.' };

  const salvar = () => prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "QuadroCartao" WHERE id = ${id}::uuid FOR UPDATE`;
    const cartao = await tx.quadroCartao.findUnique({ where: { id }, select: {
      id: true, atalhoTrello: true, titulo: true, descricao: true, criadoEm: true,
    } });
    if (!cartao) return { erro: 'Cartão indisponível.' };
    const chave = cartao.atalhoTrello ?? chaveCartaoLocal(id);
    if (nome !== undefined) {
      const contatos = await contatosDoCartao(cartao, tx);
      const contato = contatos.find(item => item.id === clienteId);
      if (!contato) return { erro: 'Contato indisponível neste pedido.' };
      if (contato.nome === nome) return { erro: '' };
      const atualizado = await tx.cliente.updateMany({ where: { id: String(clienteId), ...contatoAtivo }, data: { nome } });
      if (atualizado.count) await tx.quadroComentario.create({ data: {
        cartaoId: id, ...dadosAtividadeQuadro(usuario, 'Alterou o nome de um contato do pedido.'),
      } });
      return { erro: atualizado.count ? '' : 'Contato indisponível.' };
    }
    const pedido = await tx.pedidoCliente.findUnique({ where: { cartao: chave }, select: { contatosGerenciados: true } });
    const anteriores = pedido?.contatosGerenciados ? [] : await contatosDoCartao(cartao, tx);
    const destino = novo ? (await obterOuCriarCliente(tx, novo.nome, novo.telefone, usuario.id)).id : String(clienteId);
    const contato = await tx.cliente.findFirst({ where: { id: destino, ...contatoAtivo }, select: dadosContato });
    if (!contato) return { erro: 'Contato indisponível.' };

    await tx.pedidoCliente.upsert({
      where: { cartao: chave },
      create: {
        cartao: chave, telefone: '', titulo: cartao.titulo, criadoEm: cartao.criadoEm,
        numero: numeroPedido(cartao.titulo.split(/[-–—]/, 1)[0]), contatosGerenciados: true,
      },
      update: { contatosGerenciados: true },
    });
    const ids = [...new Set([...anteriores.map(item => item.id), ...(remover ? [] : [destino])])];
    if (ids.length) await tx.pedidoClienteVinculo.createMany({
      data: ids.map(clienteId => ({ cartao: chave, clienteId })), skipDuplicates: true,
    });
    if (remover) await tx.pedidoClienteVinculo.deleteMany({ where: { cartao: chave, clienteId: destino } });
    return { erro: '' };
  });

  try {
    let resultado;
    try { resultado = await salvar(); }
    catch (erro) {
      if (!(erro instanceof Prisma.PrismaClientKnownRequestError) || erro.code !== 'P2002') throw erro;
      resultado = await salvar();
    }
    if (!resultado.erro) {
      revalidatePath(`/quadro/cartao/${id}`);
      if (operacao === 'renomear') {
        revalidatePath('/atendimento');
        revalidatePath('/quadro/cartao/[id]', 'page');
      }
    }
    return resultado;
  } catch (erro) {
    console.error('Falha ao gerenciar contatos do pedido', erro);
    return { erro: 'Não foi possível salvar o vínculo. Tente novamente.' };
  }
}
