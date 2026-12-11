import 'server-only';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { ANEXO_ORCAMENTO, type OrcamentoEditavel } from './orcamentoEditavel';

function chavePdf() {
  const segredo = process.env.ORCAMENTO_PDF_CHAVE || process.env.BLING_CHAVE_LOCAL;
  if (!segredo || segredo.length < 32) throw new Error('A chave de importação de orçamentos precisa ser configurada.');
  return createHmac('sha256', segredo).update(ANEXO_ORCAMENTO).digest();
}

export function protegerOrcamento(dados: OrcamentoEditavel) {
  const iv = randomBytes(12);
  const cifra = createCipheriv('aes-256-gcm', chavePdf(), iv);
  const conteudo = Buffer.concat([cifra.update(JSON.stringify(dados), 'utf8'), cifra.final()]);
  return Buffer.concat([iv, cifra.getAuthTag(), conteudo]);
}

export function abrirOrcamentoProtegido(dados: Buffer): OrcamentoEditavel {
  if (dados.length <= 28) throw new Error('Orçamento editável inválido.');
  const cifra = createDecipheriv('aes-256-gcm', chavePdf(), dados.subarray(0, 12));
  cifra.setAuthTag(dados.subarray(12, 28));
  return JSON.parse(Buffer.concat([cifra.update(dados.subarray(28)), cifra.final()]).toString('utf8'));
}
