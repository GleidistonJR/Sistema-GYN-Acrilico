import { PrismaClient } from '@prisma/client';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, stat, statfs, unlink } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as aguardar } from 'node:timers/promises';
import { dadosPedidoDoCartao, indexarTelefonesLocais, pedidoDoCartao } from '../lib/integracoes/pedidosCliente.mjs';

const { TRELLO_API_KEY, TRELLO_TOKEN, TRELLO_LISTA_PEDIDOS, GYN_QUADRO_ANEXOS_DIR: pasta } = process.env;
const valido = id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
if (!TRELLO_API_KEY || !TRELLO_TOKEN || !valido(TRELLO_LISTA_PEDIDOS)) throw new Error('Leitura do Trello indisponível.');
const prisma = new PrismaClient();
const api = 'https://api.trello.com';
const dia = 86_400_000;
const reserva = 6 * 1024 ** 3;
const headers = { Authorization: `OAuth oauth_consumer_key="${TRELLO_API_KEY}", oauth_token="${TRELLO_TOKEN}"` };
const dataId = id => new Date(parseInt(id.slice(0, 8), 16) * 1000);

async function obter(caminho, arquivo = false, bytes = 0, intervalo) {
  for (let tentativa = 0; ; tentativa++) {
    let resposta;
    try {
      const tempo = arquivo ? Math.max(180_000, Math.ceil(bytes / (96 * 1024)) * 1000 + 60_000) : 30_000;
      const envio = intervalo ? { ...headers, Range: `bytes=${intervalo.inicio}-${intervalo.fim}` } : headers;
      resposta = await fetch(api + '/1' + caminho, { headers: envio, signal: AbortSignal.timeout(tempo) });
      if (resposta.ok) return arquivo ? resposta : await resposta.json();
      if (resposta.status !== 429 && resposta.status < 500) {
        const dados = await resposta.json().catch(() => null);
        const erro = new Error(`Trello HTTP ${resposta.status}`);
        erro.status = resposta.status;
        erro.codigo = dados?.error;
        throw erro;
      }
      await resposta.body?.cancel();
    } catch (erro) {
      if (erro.status || tentativa >= 4) throw erro;
    }
    if (tentativa >= 4) throw new Error(`Trello HTTP ${resposta?.status ?? 502}`);
    await aguardar((tentativa + 1) * 5000);
  }
}

function caminhoAnexo(cartao, anexo, nome) {
  return `/cards/${cartao}/attachments/${anexo}/download/${encodeURIComponent(nome)}`;
}

function prepararAnexo(cartao, cartaoId, anexo) {
  if (!valido(anexo.id)) return [];
  const nome = anexo.name || anexo.fileName || 'Anexo';
  const dados = {
    cartaoId, origemTrello: anexo.id, nome, mime: (anexo.mimeType || 'application/octet-stream').slice(0, 100),
    bytes: Number.isSafeInteger(anexo.bytes) && anexo.bytes >= 0 && anexo.bytes <= 2147483647 ? anexo.bytes : 0,
    criadoEm: anexo.date ? new Date(anexo.date) : dataId(anexo.id),
  };
  const url = URL.canParse(anexo.url) ? new URL(anexo.url) : null;
  if (!anexo.isUpload) {
    return url && ['https:', 'http:'].includes(url.protocol) ? [{ ...dados, urlExterna: url.href }] : [];
  }
  const prefixo = '/1' + caminhoAnexo(cartao, anexo.id, '');
  const arquivoOrigem = url?.pathname.startsWith(prefixo) ? decodeURIComponent(url.pathname.slice(prefixo.length)) : anexo.fileName || nome;
  return arquivoOrigem && arquivoOrigem !== '.' && arquivoOrigem !== '..' ? [{ ...dados, arquivoOrigem }] : [];
}

function comentario(cartaoId, acao) {
  const conteudo = acao.data?.text;
  if (!valido(acao.id) || typeof conteudo !== 'string' || !conteudo.trim()) return [];
  const assinatura = /^\[GYN: ([^\n\]]{1,120})\]\n([\s\S]*)$/.exec(conteudo);
  return [{
    cartaoId, origemTrello: acao.id, autorId: acao.idMemberCreator || 'trello',
    autor: (assinatura?.[1] || acao.memberCreator?.fullName || acao.memberCreator?.username || 'Autor do Trello').slice(0, 160),
    texto: assinatura?.[2] ?? conteudo, criadoEm: acao.date ? new Date(acao.date) : dataId(acao.id),
  }];
}

const camposAnexo = 'id,name,mimeType,isUpload,bytes,date,url';
const consultaComentarios = 'filter=commentCard,copyCommentCard&memberCreator=true&memberCreator_fields=fullName,username&limit=1000';

async function completarComentarios(cartao) {
  const acoes = [...cartao.actions];
  if (cartao.badges?.comments > acoes.length || acoes.length >= 1000) {
    acoes.length = 0;
    let antes = '';
    while (true) {
      const parte = await obter(`/cards/${cartao.id}/actions?${consultaComentarios}${antes ? '&before=' + antes : ''}`);
      acoes.push(...parte);
      if (parte.length < 1000) break;
      const ultimo = parte.at(-1)?.id;
      if (!valido(ultimo) || ultimo === antes) throw new Error('Paginação de comentários não avançou.');
      antes = ultimo;
    }
  }
  return acoes;
}

async function salvarDetalhes(cartao, local, telefones) {
  const [acoes, anexos, listas] = await Promise.all([
    completarComentarios(cartao),
    cartao.badges?.attachments > cartao.attachments.length ? obter(`/cards/${cartao.id}/attachments?fields=${camposAnexo}`) : cartao.attachments,
    cartao.badges?.checkItems > cartao.checklists.reduce((soma, lista) => soma + (lista.checkItems?.length ?? 0), 0)
      ? obter(`/cards/${cartao.id}/checklists`) : cartao.checklists,
  ]);
  const comentarios = acoes.flatMap(acao => comentario(local.id, acao));
  const checklist = listas.flatMap(lista => (lista.checkItems ?? []).filter(item => valido(item.id)).map(item => ({
    cartaoId: local.id, origemTrello: item.id, grupoTrello: valido(lista.id) ? lista.id : null, grupoNome: lista.name || null,
    titulo: item.name || 'Item', concluido: item.state === 'complete', criadoEm: dataId(item.id),
  })));
  const arquivos = anexos.flatMap(anexo => prepararAnexo(cartao.id, local.id, anexo));
  await prisma.$transaction(async tx => {
    if (comentarios.length) await tx.quadroComentario.createMany({ data: comentarios, skipDuplicates: true });
    if (checklist.length) await tx.quadroChecklist.createMany({ data: checklist, skipDuplicates: true });
    if (arquivos.length) {
      await tx.quadroAnexo.createMany({ data: arquivos, skipDuplicates: true });
      const existentes = await tx.quadroAnexo.findMany({ where: { origemTrello: { in: arquivos.map(item => item.origemTrello) },
        arquivoLocal: false, arquivoOrigem: null, urlExterna: null }, select: { origemTrello: true } });
      const idExistentes = new Set(existentes.map(item => item.origemTrello));
      for (const arquivo of arquivos.filter(item => idExistentes.has(item.origemTrello))) {
        await tx.quadroAnexo.update({ where: { origemTrello: arquivo.origemTrello },
          data: { arquivoOrigem: arquivo.arquivoOrigem, urlExterna: arquivo.urlExterna } });
      }
    }
    if (cartao.name.length > 160) await tx.quadroCartao.updateMany({
      where: { id: local.id, titulo: cartao.name.slice(0, 160) }, data: { titulo: cartao.name },
    });
    if (cartao.desc.length > 16000) await tx.quadroCartao.updateMany({
      where: { id: local.id, descricao: cartao.desc.slice(0, 16000) }, data: { descricao: cartao.desc },
    });
    if (local.atalhoTrello) {
      const original = { ...cartao, shortUrl: 'https://trello.com/c/' + local.atalhoTrello };
      const dados = dadosPedidoDoCartao(original);
      const pedido = pedidoDoCartao(original, undefined, telefones) ?? (dados?.numero ? { ...dados, telefone: '', resumo: null } : null);
      if (pedido) await tx.pedidoCliente.createMany({ data: [pedido], skipDuplicates: true });
    }
    await tx.quadroCartao.update({ where: { id: local.id }, data: { detalhesImportadosEm: new Date() } });
  });
}

async function importarPeriodo(quadro, inicio, fim, telefones) {
  const locais = await prisma.quadroCartao.findMany({
    where: { origemTrello: { not: null }, detalhesImportadosEm: null, criadoEm: { gte: new Date(inicio), lt: new Date(fim) } },
    select: { id: true, origemTrello: true, atalhoTrello: true },
  });
  if (!locais.length) return;
  const porOrigem = new Map(locais.map(item => [item.origemTrello, item]));
  const consulta = new URLSearchParams({
    fields: 'id,name,desc,badges', limit: '1000', since: new Date(inicio - 1000).toISOString(), before: new Date(fim).toISOString(),
    checklists: 'all', attachments: 'true', attachment_fields: camposAnexo, actions: 'commentCard,copyCommentCard', actions_limit: '1000',
    action_memberCreator_fields: 'fullName,username',
  });
  const cartoes = await obter(`/boards/${quadro}/cards/all?${consulta}`).catch(erro => {
    if (erro.codigo !== 'API_TOO_MANY_CARDS_REQUESTED') throw erro;
    return null;
  });
  if (!cartoes || cartoes.length >= 1000) {
    const meio = Math.floor((inicio + fim) / 2000) * 1000;
    if (meio <= inicio) throw new Error('Intervalo de importação atingiu o limite do Trello.');
    await importarPeriodo(quadro, meio, fim, telefones);
    await importarPeriodo(quadro, inicio, meio, telefones);
    return;
  }
  let importados = 0;
  for (const cartao of cartoes) {
    const local = porOrigem.get(cartao.id);
    if (!local) continue;
    if (![cartao.actions, cartao.attachments, cartao.checklists].every(Array.isArray)) throw new Error('O Trello omitiu detalhes solicitados.');
    await salvarDetalhes(cartao, local, telefones);
    importados++;
    if (importados % 20 === 0) await aguardar(500);
  }
  console.log(new Date(inicio).toISOString().slice(0, 10) + ': ' + importados + ' cartões com detalhes copiados');
  await aguardar(1300);
}

async function metadados() {
  const { idBoard } = await obter(`/lists/${TRELLO_LISTA_PEDIDOS}?fields=idBoard`);
  if (!valido(idBoard)) throw new Error('Quadro do Trello inválido.');
  const { _min } = await prisma.quadroCartao.aggregate({
    where: { origemTrello: { not: null }, detalhesImportadosEm: null }, _min: { criadoEm: true },
  });
  if (_min.criadoEm) {
    const telefones = indexarTelefonesLocais(await prisma.cliente.findMany({
      where: { telefone: { not: null } }, select: { id: true, telefone: true },
    }));
    const primeiro = Math.floor(+_min.criadoEm / dia) * dia;
    let fim = Math.ceil(Date.now() / 1000) * 1000 + 1000;
    while (fim > primeiro) {
      const data = new Date(fim - 1000);
      const inicio = Math.max(Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), 1), primeiro);
      await importarPeriodo(idBoard, inicio, fim, telefones);
      fim = inicio;
    }
  }
  const faltam = await prisma.quadroCartao.count({ where: { origemTrello: { not: null }, detalhesImportadosEm: null } });
  const [arquivos] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(bytes), 0)::text AS bytes FROM "QuadroAnexo"
    WHERE "arquivoOrigem" IS NOT NULL AND NOT "arquivoLocal" AND "erroImportacao" IS NULL
  `;
  console.log(JSON.stringify({ detalhesPendentes: faltam, bytesPendentes: arquivos.bytes }));
}

async function gravarArquivo(caminho, temporario, bytes) {
  const lote = 8 * 1024 ** 2;
  if (bytes > 4 * lote) {
    let inicio = (await stat(temporario).catch(erro => {
      if (erro.code === 'ENOENT') return null;
      throw erro;
    }))?.size ?? 0;
    if (inicio > bytes) {
      await unlink(temporario);
      inicio = 0;
    }
    while (inicio < bytes) {
      const fim = Math.min(inicio + lote, bytes) - 1;
      const resposta = await obter(caminho, true, fim - inicio + 1, { inicio, fim });
      if (resposta.status === 200) {
        await resposta.body?.cancel();
        const completa = await obter(caminho, true, bytes);
        await pipeline(Readable.fromWeb(completa.body), createWriteStream(temporario, { mode: 0o600 }));
        return;
      }
      if (resposta.status !== 206 || resposta.headers.get('content-range') !== `bytes ${inicio}-${fim}/${bytes}`) {
        await resposta.body?.cancel();
        throw new Error('Intervalo do arquivo inválido.');
      }
      await pipeline(Readable.fromWeb(resposta.body), createWriteStream(temporario, { flags: 'a', mode: 0o600 }));
      const { size } = await stat(temporario);
      if (size !== fim + 1) throw new Error('Transferência parcial do anexo.');
      inicio = size;
      await aguardar(150);
    }
    return;
  }
  const resposta = await obter(caminho, true, bytes);
  await pipeline(Readable.fromWeb(resposta.body), createWriteStream(temporario, { mode: 0o600 }));
}

async function baixar() {
  if (!pasta || !isAbsolute(pasta)) throw new Error('Volume persistente de anexos indisponível.');
  await mkdir(pasta, { recursive: true });
  let copiados = 0;
  for (;;) {
    const memoria = (await readFile('/proc/meminfo', 'utf8').catch(() => '')).match(/^MemAvailable:\s+(\d+)/m);
    if (memoria && Number(memoria[1]) < 512000) {
      await aguardar(20000);
      continue;
    }
    const anexos = await prisma.quadroAnexo.findMany({
      where: { arquivoLocal: false, arquivoOrigem: { not: null }, erroImportacao: null },
      orderBy: [{ criadoEm: 'desc' }, { id: 'asc' }], take: 30,
      include: { cartao: { select: { origemTrello: true } } },
    });
    if (!anexos.length) break;
    for (const anexo of anexos) {
      const cartao = anexo.cartao.origemTrello;
      if (!valido(cartao) || !valido(anexo.origemTrello)) throw new Error('Identificador de anexo inválido.');
      const disco = await statfs(pasta);
      if (disco.bavail * disco.bsize < reserva + anexo.bytes) throw new Error('Pausa por espaço livre no volume de anexos.');
      const destino = join(pasta, anexo.id);
      const temporario = destino + '.importando';
      try {
        await gravarArquivo(caminhoAnexo(cartao, anexo.origemTrello, anexo.arquivoOrigem), temporario, anexo.bytes);
        const { size } = await stat(temporario);
        if (!size || (anexo.bytes && anexo.bytes !== size)) {
          const erro = new Error('O tamanho do arquivo não confere com o Trello.');
          erro.status = 422;
          throw erro;
        }
        await rename(temporario, destino);
        await prisma.quadroAnexo.update({ where: { id: anexo.id }, data: { arquivoLocal: true, bytes: size } });
        copiados++;
      } catch (erro) {
        const indisponivel = [404, 410, 422].includes(erro.status);
        if (indisponivel || anexo.bytes <= 32 * 1024 ** 2) await unlink(temporario).catch(() => {});
        if (!indisponivel) throw erro;
        await prisma.quadroAnexo.update({ where: { id: anexo.id }, data: { erroImportacao: erro.status } });
      }
      await aguardar(150);
    }
    console.log(`${copiados} arquivos copiados nesta execução`);
  }
  console.log(JSON.stringify({ copiados, indisponiveis: await prisma.quadroAnexo.count({ where: { erroImportacao: { not: null } } }) }));
}

try {
  if (process.argv.includes('--arquivos')) await baixar();
  else await metadados();
} finally {
  await prisma.$disconnect();
}
