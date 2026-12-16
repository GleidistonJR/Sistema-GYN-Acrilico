import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { prisma } from '@/lib/prisma';
import { PERFIS_QUADRO, permite } from '@/lib/permissoes';
import { idQuadro, LIMITE_ANEXO_QUADRO, mimePreviaQuadro } from '@/lib/quadro';
import { obterUsuarioSessao } from '@/lib/sessao';
import { mesmaOrigem, privado } from '@/lib/whatsapp/acesso';
import { abrirAnexoTrello, anexarAoCartaoTrello } from '@/lib/integracoes/trello';
import { quadroTrelloAtivo, quadroTrelloLeitura } from '@/lib/integracoes/quadroTrello';
import { dadosAtividadeQuadro } from '@/lib/atividadeQuadro';
import { bloquearFinanceiro } from '@/lib/integracoes/financeiroQuadro';

function armazenamento() {
  const configurado = process.env.GYN_QUADRO_ANEXOS_DIR;
  if (configurado && isAbsolute(configurado)) return configurado;
  return process.env.NODE_ENV === 'production' ? null : join(homedir(), '.gyn-quadro', 'anexos');
}

const erro = (mensagem: string, status: number) => Response.json({ erro: mensagem }, { status, headers: privado });

export async function POST(request: Request) {
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_QUADRO, usuario.role) || !mesmaOrigem(request)) return erro('Acesso não autorizado.', 403);
  const tamanho = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(tamanho) || tamanho <= 0 || tamanho > LIMITE_ANEXO_QUADRO + 64 * 1024) {
    return erro('Selecione um arquivo de até 10 MB.', 413);
  }
  const form = await request.formData().catch(() => null);
  const cartaoId = form?.get('cartao');
  const parcelaId = form?.get('parcela');
  if (parcelaId != null && !idQuadro(parcelaId)) return erro('Parcela indisponível.', 400);
  const arquivo = form?.get('arquivo');
  if (!idQuadro(cartaoId) || !(arquivo instanceof File) || !arquivo.size || arquivo.size > LIMITE_ANEXO_QUADRO) {
    return erro('Selecione um arquivo válido de até 10 MB.', 400);
  }
  const cartao = await prisma.quadroCartao.findFirst({ where: { id: cartaoId, arquivadoEm: null }, select: { id: true, origemTrello: true } });
  if (!cartao) return erro('Cartão indisponível para anexos.', 404);
  if (cartao.origemTrello && quadroTrelloAtivo()) {
    if (parcelaId) return erro('Comprovantes estão disponíveis no quadro interno.', 400);
    try {
      const anexo = await anexarAoCartaoTrello(cartao.origemTrello, arquivo);
      return Response.json({ id: anexo.id }, { status: 201, headers: privado });
    } catch {
      return erro('O Trello não confirmou o envio. Confira os anexos antes de reenviar.', 502);
    }
  }
  const pasta = armazenamento();
  if (!pasta) return erro('Armazenamento de anexos ainda indisponível.', 503);
  const id = randomUUID();
  const caminho = join(pasta, id);
  const nome = arquivo.name.replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 240).trim() || 'Anexo';
  const mime = mimePreviaQuadro(arquivo.type) ? arquivo.type : 'application/octet-stream';
  try {
    await mkdir(pasta, { recursive: true, mode: 0o700 });
    const fluxo = Readable.fromWeb(arquivo.stream() as NodeReadableStream<Uint8Array>);
    await pipeline(fluxo, createWriteStream(caminho, { flags: 'wx', mode: 0o600 }));
    await prisma.$transaction(async tx => {
      if (parcelaId) {
        await bloquearFinanceiro(tx, cartaoId);
        await tx.quadroParcela.findFirstOrThrow({ where: { id: parcelaId, cartaoId }, select: { id: true } });
      }
      await tx.quadroAnexo.create({ data: { id, cartaoId, nome, mime, bytes: arquivo.size, arquivoLocal: true, parcelaId } });
      await tx.quadroComentario.create({ data: { cartaoId, ...dadosAtividadeQuadro(usuario,
        parcelaId ? `Anexou o comprovante “${nome}”.` : `Anexou “${nome}”.`) } });
    });
    return Response.json({ id }, { status: 201, headers: privado });
  } catch {
    await unlink(caminho).catch(() => {});
    return erro('Não foi possível guardar o anexo.', 503);
  }
}

export async function GET(request: Request) {
  const usuario = await obterUsuarioSessao();
  if (!permite(PERFIS_QUADRO, usuario?.role)) return erro('Acesso não autorizado.', 403);
  const busca = new URL(request.url).searchParams;
  const id = busca.get('id');
  const pasta = armazenamento();
  if (!idQuadro(id)) return erro('Anexo indisponível.', 404);
  const anexo = await prisma.quadroAnexo.findUnique({ where: { id }, include: { cartao: { select: { origemTrello: true } } } });
  if (!anexo) return erro('Anexo indisponível.', 404);
  if (!anexo.arquivoLocal && anexo.origemTrello && anexo.cartao.origemTrello && quadroTrelloLeitura() && !anexo.urlExterna && !anexo.erroImportacao) {
    try {
      const resposta = await abrirAnexoTrello(anexo.cartao.origemTrello, anexo.origemTrello, request, !busca.has('visualizar'));
      for (const [chave, valor] of Object.entries(privado)) resposta.headers.set(chave, valor);
      return resposta;
    } catch {
      return erro('Anexo indisponível no Trello.', 502);
    }
  }
  if (!pasta) return erro('Anexo indisponível.', 404);
  const caminho = join(pasta, id);
  const arquivo = await stat(caminho).catch(() => null);
  if (!arquivo?.isFile()) return erro('Anexo indisponível.', 404);
  const previa = busca.has('visualizar') && mimePreviaQuadro(anexo.mime);
  const nome = encodeURIComponent(Buffer.from(anexo.nome).toString('utf8')).replace(/['()*]/g, letra => '%' + letra.charCodeAt(0).toString(16));
  const fluxo = Readable.toWeb(createReadStream(caminho)) as ReadableStream<Uint8Array>;
  return new Response(fluxo, { headers: {
    ...privado,
    'Content-Type': previa ? anexo.mime : 'application/octet-stream',
    'Content-Disposition': `${previa ? 'inline' : 'attachment'}; filename*=UTF-8''${nome}`,
    'Content-Length': String(arquivo.size),
    'X-Content-Type-Options': 'nosniff',
  } });
}

export async function DELETE(request: Request) {
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_QUADRO, usuario.role) || !mesmaOrigem(request)) return erro('Acesso não autorizado.', 403);
  const id = new URL(request.url).searchParams.get('id');
  if (!idQuadro(id)) return erro('Anexo indisponível.', 404);
  try {
    const anexo = await prisma.$transaction(async tx => {
      const registro = await tx.quadroAnexo.findFirst({ where: { id, cartao: { arquivadoEm: null } },
        select: { nome: true, cartaoId: true, parcelaId: true, arquivoLocal: true, cartao: { select: { origemTrello: true } } } });
      if (!registro || (quadroTrelloAtivo() && registro.cartao.origemTrello)) return null;
      if (registro.parcelaId && usuario.role !== 'ADMIN') return 'protegido';
      const exclusao = await tx.quadroAnexo.deleteMany({ where: { id, cartao: { arquivadoEm: null },
        ...(usuario.role === 'ADMIN' ? {} : { parcelaId: null }) } });
      if (!exclusao.count) return null;
      await tx.quadroComentario.create({ data: { cartaoId: registro.cartaoId,
        ...dadosAtividadeQuadro(usuario, `Excluiu o anexo “${registro.nome}”.`),
      } });
      return registro;
    });
    if (anexo === 'protegido') return erro('Somente administradores podem excluir comprovantes.', 403);
    if (!anexo) return erro('Anexo indisponível para exclusão.', 404);
    const pasta = armazenamento();
    if (pasta && anexo.arquivoLocal) {
      await unlink(join(pasta, id)).catch(falha => {
        if (falha.code !== 'ENOENT') console.error('Quadro: não foi possível limpar o arquivo de um anexo excluído.', id, falha.code);
      });
    }
    return new Response(null, { status: 204, headers: privado });
  } catch {
    return erro('Não foi possível excluir o anexo.', 503);
  }
}
