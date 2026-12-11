import { permite, PERFIS_COMERCIAIS } from '@/lib/permissoes';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { obterUsuarioSessao } from '@/lib/sessao';
import { itensParaPdf, LIMITE_IMAGEM_ORCAMENTO, validarOrcamentoFormal } from '@/lib/orcamentoFormal';
import { gerarOrcamentoPdf } from '@/lib/gerarOrcamentoPdf';
import { LIMITE_ORCAMENTO_EDITAVEL, validarItensEditaveis } from '@/lib/orcamentoEditavel';
import { abrirOrcamentoProtegido, protegerOrcamento } from '@/lib/orcamentoPdfProtegido';
import { itensConsolidados } from '@/app/(sistema)/orcamentos/utils/gruposOrcamento';
import { mesmaOrigem, privado } from '@/lib/whatsapp/acesso';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_COMERCIAIS, usuario.role)) return Response.json({ erro: 'Faça login novamente para gerar o PDF.' }, { status: 401 });
  const multipart = request.headers.get('content-type')?.startsWith('multipart/form-data');
  if (Number(request.headers.get('content-length')) > (multipart ? LIMITE_IMAGEM_ORCAMENTO + LIMITE_ORCAMENTO_EDITAVEL + 10_000 : LIMITE_ORCAMENTO_EDITAVEL)) {
    return Response.json({ erro: 'Orçamento ou imagem muito grande.' }, { status: 413 });
  }
  let dados;
  let editavel: Uint8Array | undefined;
  let imagem: Uint8Array | undefined;
  try {
    const form = multipart ? await request.formData() : undefined;
    const corpo = form ? form.get('orcamento') : await request.text();
    if (typeof corpo !== 'string' || Buffer.byteLength(corpo) > LIMITE_ORCAMENTO_EDITAVEL) throw new Error('Confira os dados do orçamento.');
    const entradaPdf = JSON.parse(corpo);
    const originais = entradaPdf?.editavel === undefined ? null : validarItensEditaveis(entradaPdf.editavel);
    dados = validarOrcamentoFormal(originais
      ? { ...entradaPdf, itens: itensParaPdf(itensConsolidados(originais.itens, originais.grupos)) }
      : entradaPdf);
    if (originais) {
      const { itens: _itens, ...formulario } = dados;
      void _itens;
      editavel = protegerOrcamento({ ...originais, formulario });
    }
    const anexo = form?.get('imagem');
    if (anexo != null) {
      if (typeof anexo === 'string' || !anexo.size || anexo.size > LIMITE_IMAGEM_ORCAMENTO) throw new Error('Selecione uma imagem de até 5 MB.');
      try {
        const entrada = sharp(Buffer.from(await anexo.arrayBuffer()), { limitInputPixels: 24_000_000 });
        const { format } = await entrada.metadata();
        if (!format || !['jpeg', 'png', 'webp'].includes(format)) throw new Error();
        imagem = await entrada.rotate().resize(1000, 1000, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 86 }).toBuffer();
      } catch {
        throw new Error('Não foi possível abrir a imagem. Use um arquivo PNG, JPG ou WebP válido.');
      }
    }
  } catch (error) {
    return Response.json({ erro: error instanceof SyntaxError ? 'Dados do orçamento inválidos.' : error instanceof Error ? error.message : 'Confira os dados do orçamento.' }, { status: 400 });
  }
  try {
    const logo = await readFile(path.join(process.cwd(), 'public', 'logo-gyn-acrilico.png'));
    const arquivo = await gerarOrcamentoPdf(dados, logo, imagem, editavel);
    const referencia = dados.referencia.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]/g, '-');
    return new Response(new Uint8Array(arquivo), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="orcamento-${referencia}.pdf"`, 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('Erro ao gerar orçamento em PDF:', error);
    return Response.json({ erro: 'Não foi possível gerar o PDF. Tente novamente.' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_COMERCIAIS, usuario.role) || !mesmaOrigem(request)) {
    return Response.json({ erro: 'Faça login novamente para importar o orçamento.' }, { status: 403, headers: privado });
  }
  try {
    if (Number(request.headers.get('content-length')) > LIMITE_ORCAMENTO_EDITAVEL * 2) throw new Error();
    const dados = Buffer.from(await request.arrayBuffer());
    if (dados.length > LIMITE_ORCAMENTO_EDITAVEL * 2) throw new Error();
    return Response.json(abrirOrcamentoProtegido(dados), { headers: privado });
  } catch {
    return Response.json({ erro: 'Não foi possível abrir os dados editáveis deste PDF.' }, { status: 400, headers: privado });
  }
}
