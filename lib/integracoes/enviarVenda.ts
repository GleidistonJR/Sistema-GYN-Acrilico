import 'server-only';
import { createHmac } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { bling, configuracaoBling, criptografar, descriptografar, ErroPlataforma, formasPagamento, identificarVendedorBling, tokenBling } from './bling';
import { configuracaoTrello, criarCartao, procurarCartao, urlCartao } from './trello';
import type { DadosVenda } from './dadosVenda';
import { pedidoDoCartao, telefonePedido } from './pedidosCliente.mjs';
import { quadroLocalAtivo } from '@/lib/modoQuadro';
import { chaveCartaoLocal } from '@/lib/chaveCartao';
import { normalizarTelefone } from '@/lib/atendimento/regras';
import { obterOuCriarCliente } from '@/lib/atendimento/obterOuCriarCliente';
import { dadosAtividadeQuadro } from '@/lib/atividadeQuadro';
import { conferirDestinoFormas, garantirContasDaVenda } from './lancarContasVenda';

type ProdutoBling = { id: number; nome: string; codigo: string; unidade?: string };
type Pedido = { id: number; numero: number; numeroLoja?: string; itens?: { codigo: string; descricao: string }[] };
type Contato = { id: number; nome: string; numeroDocumento: string; situacao: string };

const recusado = (erro: unknown) => erro instanceof ErroPlataforma &&
  [400, 401, 403, 404, 422, 429].includes(erro.status);
const idValido = (valor: number) => Number.isSafeInteger(valor) && valor > 0;

async function vendaConcluida(envio: { blingNumero: bigint | null; trelloUrl: string | null; quadroCartaoId: string | null }) {
  const numero = envio.blingNumero?.toString();
  if (!quadroLocalAtivo()) return { status: 200, numero, trelloUrl: envio.trelloUrl, quadroCartaoId: envio.quadroCartaoId };
  const codigo = envio.trelloUrl?.match(/^https:\/\/trello\.com\/c\/([a-z\d]{8})(?:\/|$)/i)?.[1];
  const id = envio.quadroCartaoId ?? (codigo ? (await prisma.quadroCartao.findFirst({
    where: { atalhoTrello: codigo }, select: { id: true },
  }))?.id : undefined);
  return { status: 200, numero, quadroCartaoId: id };
}

export async function retomarVenda(id: string, usuarioId: string, nomeVendedor?: string) {
  const envio = await prisma.envioVenda.findFirst({ where: { id, usuarioId } });
  if (!envio) return { status: 404, erro: 'Envio não encontrado.' };
  if (envio.etapa === 'CONCLUIDO') return vendaConcluida(envio);
  if (!envio.carga) return { status: 409, erro: 'A tentativa foi recusada. Revise os dados e prepare outra venda.' };
  return enviarVenda(descriptografar<DadosVenda>(envio.carga), usuarioId, nomeVendedor);
}

export async function enviarVenda(venda: DadosVenda, usuarioId: string, nomeVendedor?: string) {
  const config = configuracaoBling();
  const local = quadroLocalAtivo();
  const trello = local ? null : configuracaoTrello();
  if (!config || (!local && !trello)) return { status: 503, erro: 'Peça a um administrador para configurar a integração de vendas.' };

  if (!local && venda.contatosAdicionais?.length) return { status: 400, erro: 'Contatos adicionais estão disponíveis para vendas no quadro interno.' };

  const referencia = 'GYN-' + venda.id;
  const marcador = 'Referência GYN ' + referencia;
  const verificacao = createHmac('sha256', config.chave).update(JSON.stringify(venda)).digest('hex');
  const envio = await prisma.envioVenda.upsert({
    where: { id: venda.id },
    create: { id: venda.id, usuarioId, verificacao, carga: criptografar(venda), atribuirResponsavelQuadro: true },
    update: {},
  });
  if (envio.usuarioId !== usuarioId) return { status: 404, erro: 'Envio não encontrado.' };
  if (envio.verificacao !== verificacao) return { status: 409, erro: 'Os dados desta tentativa precisam permanecer iguais durante a recuperação.' };
  if (envio.etapa === 'CONCLUIDO') return vendaConcluida(envio);

  const agora = new Date();
  const bloqueadoAte = new Date(+agora + 240_000);
  const { count } = await prisma.envioVenda.updateMany({
    where: { id: venda.id, etapa: envio.etapa, OR: [{ bloqueadoAte: null }, { bloqueadoAte: { lt: agora } }] },
    data: { bloqueadoAte, carga: envio.carga || criptografar(venda) },
  });
  if (!count) return { status: 409, erro: 'Aguarde a tentativa em andamento e consulte novamente.' };

  const alterar = (data: { etapa: string; blingId?: bigint; blingNumero?: bigint; trelloUrl?: string; carga?: null }) =>
    prisma.envioVenda.update({ where: { id: venda.id }, data });
  async function concluir(cartao: Parameters<typeof pedidoDoCartao>[0]) {
    const trelloUrl = urlCartao(cartao.shortUrl);
    const pedido = pedidoDoCartao(cartao, venda.telefone);
    if (!pedido) throw new Error('Não foi possível registrar o cartão no histórico. Consulte a mesma tentativa.');
    await prisma.$transaction([
      prisma.pedidoCliente.upsert({ where: { cartao: pedido.cartao }, create: { ...pedido, numero: pedido.numero ?? numero?.toString() },
        update: { telefone: pedido.telefone, titulo: pedido.titulo, numero: pedido.numero ?? numero?.toString(), resumo: pedido.resumo } }),
      alterar({ etapa: 'CONCLUIDO', trelloUrl, carga: null }),
    ]);
    return trelloUrl;
  }

  let etapa = envio.etapa;
  let numero = envio.blingNumero;
  let blingId = envio.blingId;
  const telefone = venda.telefone ? `(${venda.telefone.slice(0, 2)}) ${venda.telefone.slice(2, -4)}-${venda.telefone.slice(-4)}` : '';
  const observacoes = venda.descricao ?? venda.itens.map(item => item.descricao).join('\n\n');
  const descricao = [observacoes, '', `Nome: ${venda.nome}`, ...(telefone ? [`Numero: ${telefone}`] : []), '', marcador].join('\n');
  async function concluirQuadro(numeroConfirmado: bigint, acesso?: string) {
    if (!blingId) throw new Error('O Bling ainda não confirmou o identificador da venda.');
    const parcelas = await garantirContasDaVenda(acesso ?? await tokenBling(), blingId.toString(), numeroConfirmado.toString(),
      etapa === 'BLING_CONTAS_LANCADAS');
    if (etapa === 'BLING_CRIADO') {
      await alterar({ etapa: 'BLING_CONTAS_LANCADAS' });
      etapa = 'BLING_CONTAS_LANCADAS';
    }
    const titulo = numeroConfirmado.toString() + ' - ' + venda.nome;
    const quadroCartaoId = await prisma.$transaction(async tx => {
      const coluna = await tx.quadroColuna.findFirst({
          where: { arquivada: false, origemTrello: process.env.TRELLO_LISTA_PEDIDOS || '__' }, select: { id: true, nome: true },
      }) ?? await tx.quadroColuna.findFirst({ where: { arquivada: false },
          orderBy: [{ posicao: 'asc' }, { id: 'asc' }], select: { id: true, nome: true } });
        const conta = await tx.user.findUniqueOrThrow({ where: { id: usuarioId },
          select: { id: true, email: true, apelido: true, colaborador: { select: { nome: true, inativadoEm: true } } } });
      const existente = etapa === 'TRELLO_INCERTO' ? await tx.quadroCartao.findFirst({
        where: { origemTrello: { not: null }, descricao: { contains: marcador } },
        select: { id: true, atalhoTrello: true, criadoEm: true, titulo: true },
      }) : null;
      if (!existente && !coluna) throw new Error('Crie uma coluna ativa no quadro para concluir o pedido.');
      const cartao = existente ?? await tx.quadroCartao.upsert({
        where: { id: venda.id },
        create: { id: venda.id, colunaId: coluna!.id, titulo, descricao: observacoes, responsavelVendaDefinido: true,
            comentarios: { create: dadosAtividadeQuadro(conta, `Criou o cartão em “${coluna!.nome}” ao lançar a venda.`) },
          responsaveisSistema: conta?.colaborador?.inativadoEm === null ? [usuarioId] : [] },
        update: {}, select: { id: true, atalhoTrello: true, criadoEm: true, titulo: true },
      });
      const chave = cartao.atalhoTrello ?? chaveCartaoLocal(cartao.id);
      const dados = { numero: numeroConfirmado.toString(), telefone: telefonePedido(venda.telefone) ?? '',
        titulo: cartao.titulo, resumo: observacoes.trim().slice(0, 240) || null };
      const contatos = [...(!existente ? [{ nome: venda.nome, telefone: normalizarTelefone(venda.telefone) }] : []),
        ...(venda.contatosAdicionais ?? [])];
      const porTelefone = new Map<string, string>();
      for (const contato of contatos) {
        if (!porTelefone.has(contato.telefone)) porTelefone.set(contato.telefone, contato.nome);
      }

      await tx.pedidoCliente.upsert({ where: { cartao: chave },
        create: { cartao: chave, criadoEm: cartao.criadoEm, ...dados, contatosGerenciados: !existente }, update: dados });
      if (porTelefone.size) {
        const ids = new Set<string>();
        const ordenados = [...porTelefone].sort(([a], [b]) => a.localeCompare(b));
        for (const [telefone, nome] of ordenados) {
          const contato = await obterOuCriarCliente(tx, nome, telefone, usuarioId);
          ids.add(contato.id);
        }
        await tx.pedidoClienteVinculo.createMany({
          data: [...ids].map(clienteId => ({ cartao: chave, clienteId })), skipDuplicates: true,
        });
      }
      await tx.quadroParcela.createMany({
        data: parcelas.map((parcela, ordem) => ({ ...parcela, cartaoId: cartao.id, ordem })),
        skipDuplicates: true,
      });
      await tx.envioVenda.update({ where: { id: venda.id }, data: { etapa: 'CONCLUIDO', quadroCartaoId: cartao.id, carga: null } });
      return cartao.id;
    });
    return { status: 200, numero: numeroConfirmado.toString(), quadroCartaoId };
  }

  try {
    if (trello && etapa === 'TRELLO_INCERTO' && numero) {
      const cartao = await procurarCartao(trello, marcador);
      if (!cartao) throw new Error('Confira no Trello se o cartão foi criado. A tentativa anterior ainda não teve confirmação.');
      const trelloUrl = await concluir(cartao);
      return { status: 200, numero: numero.toString(), trelloUrl };
    }
    if (local && numero && (etapa === 'BLING_CRIADO' || etapa === 'BLING_CONTAS_LANCADAS' || etapa === 'TRELLO_INCERTO')) {
      return await concluirQuadro(numero);
    }
    const token = await tokenBling();
    if (etapa === 'PENDENTE' || etapa === 'CONTATO_INCERTO') {
      if (descricao.length > 15_000) throw new Error('Reduza a descrição para que caiba no cartão do pedido.');
      const skus = [...new Set(venda.itens.map(item => item.sku))];
      const query = new URLSearchParams({ criterio: '2', limite: '100' });
      for (const sku of skus) query.append('codigos[]', sku);
      const cadastro = await bling<ProdutoBling[]>(token, '/produtos?' + query);
      const catalogo = new Map(skus.map(sku => {
        const matches = cadastro.filter(produto => produto.codigo === sku && idValido(produto.id));
        if (matches.length !== 1) throw new Error('Confira o SKU ativo no Bling: ' + sku + '.');
        return [sku, matches[0]];
      }));
      const vendedorId = nomeVendedor ? await identificarVendedorBling(token, nomeVendedor) : undefined;
      const formas = await formasPagamento(token);
      if (venda.parcelas.some(parcela => !formas.some(forma => forma.id === parcela.forma))) {
        throw new Error('Escolha apenas formas de recebimento ativas no Bling.');
      }
      if (local) await conferirDestinoFormas(token, venda.parcelas.map(parcela => parcela.forma));
      const contatoId = venda.usarLojaOficial ? await (async () => {
        const query = new URLSearchParams({ criterio: '1', pesquisa: 'LOJA OFICIAL', limite: '100' });
        const cadastro = await bling<Contato[]>(token, '/contatos?' + query);
        const oficiais = cadastro.filter(c => c.nome?.trim().toUpperCase() === 'LOJA OFICIAL' && ['A', 'S'].includes(c.situacao) && idValido(c.id));
        if (oficiais.length !== 1) throw new Error('Confira se há um único cadastro ativo chamado LOJA OFICIAL no Bling ou selecione outro cliente.');
        return oficiais[0].id;
      })() : venda.contatoId ? await (async () => {
        const contato = await bling<Contato>(token, '/contatos/' + venda.contatoId);
        if (contato.id !== venda.contatoId || !['A', 'S'].includes(contato.situacao) ||
            (contato.numeroDocumento ?? '').replace(/[./\s-]/g, '').toUpperCase() !== venda.documento) {
          throw new Error('Selecione o cliente novamente. O cadastro do Bling foi alterado.');
        }
        return contato.id;
      })() : await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${venda.documento}, 70518))`;
        const contatos = await bling<Contato[]>(token, '/contatos?criterio=1&numeroDocumento=' + encodeURIComponent(venda.documento));
        const encontrados = contatos.filter(contato =>
          contato.numeroDocumento?.replace(/[./\s-]/g, '').toUpperCase() === venda.documento);
        if (encontrados.length > 1) throw new Error('Há mais de um contato com este CPF/CNPJ no Bling. Revise o cadastro antes de continuar.');
        if (encontrados.length === 1) {
          if (!['A', 'S'].includes(encontrados[0].situacao) || !idValido(encontrados[0].id)) throw new Error('Reative o cadastro do cliente no Bling antes de continuar.');
          return encontrados[0].id;
        }
        if (etapa === 'CONTATO_INCERTO') throw new Error('Confira no Bling se o contato foi criado. A tentativa anterior não teve confirmação.');
        // A reserva da tentativa precisa permanecer gravada mesmo se o Bling não responder.
        await alterar({ etapa: 'CONTATO_INCERTO' });
        etapa = 'CONTATO_INCERTO';
        try {
          const contato = await bling<{ id: number }>(token, '/contatos', {
            nome: venda.nome, numeroDocumento: venda.documento, tipo: venda.documento.length === 11 ? 'F' : 'J',
            situacao: 'A', [venda.telefone.length === 11 ? 'celular' : 'telefone']: venda.telefone,
          });
          if (!idValido(contato.id)) throw new Error('O Bling não confirmou o cadastro do contato.');
          return contato.id;
        } catch (erro) {
          if (recusado(erro)) {
            await alterar({ etapa: 'PENDENTE' });
            etapa = 'PENDENTE';
          }
          throw erro;
        }
      }, { timeout: 45000 });

      await alterar({ etapa: 'BLING_INCERTO' });
      etapa = 'BLING_INCERTO';
      let pedido: Pedido;
      try {
        const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
        pedido = await bling<Pedido>(token, '/pedidos/vendas', {
          numeroLoja: referencia,
          data: hoje,
          dataPrevista: hoje,
          contato: { id: contatoId },
          ...(vendedorId ? { vendedor: { id: vendedorId } } : {}),
          observacoes,
          itens: venda.itens.map(item => {
            const produto = catalogo.get(item.sku)!;
            return {
              produto: { id: produto.id }, codigo: produto.codigo, unidade: produto.unidade || 'UN',
              descricao: item.descricao ?? produto.nome,
              quantidade: item.quantidade, valor: item.centavos / 100,
            };
          }),
          parcelas: venda.parcelas.map(parcela => ({
            dataVencimento: parcela.vencimento, valor: parcela.centavos / 100, formaPagamento: { id: parcela.forma },
          })),
        });
      } catch (erro) {
        if (recusado(erro)) {
          await alterar({ etapa: 'PENDENTE' });
          etapa = 'PENDENTE';
        }
        throw erro;
      }
      if (!idValido(pedido.id)) throw new Error('O Bling ainda não confirmou o identificador do pedido.');
      blingId = BigInt(pedido.id);
      await alterar({ etapa: 'BLING_CRIADO', blingId });
      etapa = 'BLING_CRIADO';
      if (!idValido(pedido.numero)) pedido = await bling<Pedido>(token, '/pedidos/vendas/' + pedido.id);
      if (!idValido(pedido.numero)) throw new Error('O pedido foi criado. O número do Bling ainda não está disponível.');
      numero = BigInt(pedido.numero);
      await alterar({ etapa, blingNumero: numero });
    }

    if (etapa === 'BLING_INCERTO') {
      const query = new URLSearchParams({ 'numerosLojas[]': referencia });
      const pedidos = await bling<Pedido[]>(token, '/pedidos/vendas?' + query);
      const matches = pedidos.filter(pedido => pedido.numeroLoja === referencia);
      if (matches.length !== 1 || !idValido(matches[0].id) || !idValido(matches[0].numero)) {
        throw new Error('Confira no Bling se o pedido foi criado antes de enviar novamente. Ainda não houve confirmação.');
      }
      numero = BigInt(matches[0].numero);
      blingId = BigInt(matches[0].id);
      await alterar({ etapa: 'BLING_CRIADO', blingId, blingNumero: numero });
      etapa = 'BLING_CRIADO';
    }

    let detalhes: Pedido | undefined;
    if (blingId && !numero) {
      detalhes = await bling<Pedido>(token, '/pedidos/vendas/' + blingId);
    }
    if (!numero && detalhes) {
      const pedido = detalhes;
      if (!idValido(pedido.numero)) throw new Error('O número do pedido ainda não está disponível no Bling.');
      numero = BigInt(pedido.numero);
      await alterar({ etapa, blingNumero: numero });
    }

    if (!numero) throw new Error('A confirmação do número do Bling está pendente.');
    const titulo = `${numero} - ${venda.nome}`;
    if (!trello) return await concluirQuadro(numero, token);
    if (descricao.length > 15_000) throw new Error('A descrição ficou grande demais para o Trello.');
    await alterar({ etapa: 'TRELLO_INCERTO' });
    etapa = 'TRELLO_INCERTO';
    try {
      const cartao = await criarCartao(trello, titulo, descricao);
      const trelloUrl = await concluir(cartao);
      return { status: 200, numero: numero.toString(), trelloUrl };
    } catch (erro) {
      if (recusado(erro)) {
        await alterar({ etapa: 'BLING_CRIADO' });
        etapa = 'BLING_CRIADO';
      }
      throw erro;
    }
  } catch (erro) {
    if (etapa === 'PENDENTE') await alterar({ etapa, carga: null });
    const mensagem = erro instanceof ErroPlataforma ? erro.message
      : erro instanceof Error && !(erro instanceof TypeError) && erro.name === 'Error' && erro.constructor === Error
        ? erro.message : 'A plataforma não confirmou a operação. Consulte a tentativa antes de repetir.';
    return { status: 422, erro: mensagem, numero: numero?.toString(), referencia, podeEditar: etapa === 'PENDENTE' };
  } finally {
    await prisma.envioVenda.updateMany({ where: { id: venda.id, bloqueadoAte }, data: { bloqueadoAte: null } });
  }
}
