import { bling, ErroPlataforma, tokenBling } from '@/lib/integracoes/bling';
import { permite, PERFIS_COMERCIAIS } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { obterUsuarioSessao } from '@/lib/sessao';
import { mesmaOrigem, privado } from '@/lib/whatsapp/acesso';

type Contato = { id: number; nome: string; situacao: string; numeroDocumento?: string; celular?: string; telefone?: string };
const json = (dados: object, status = 200) => Response.json(dados, { status, headers: privado });
const documentoNormalizado = (valor: string) => valor.replace(/[./\s-]/g, '').toUpperCase();

function validarCadastro(dados: Record<string, unknown>) {
  function texto(campo: string, rotulo: string, limite: number, obrigatorio = true) {
    const valor = typeof dados[campo] === 'string' ? dados[campo].trim() : '';
    if ((obrigatorio && !valor) || valor.length > limite) throw new Error(`Confira ${rotulo}.`);
    return valor;
  }
  const tipo = dados.tipo;
  if (tipo !== 'F' && tipo !== 'J') throw new Error('Selecione o tipo de pessoa.');
  const numeroDocumento = documentoNormalizado(texto('documento', tipo === 'F' ? 'o CPF' : 'o CNPJ', 24));
  if (!(tipo === 'F' ? /^\d{11}$/ : /^[A-Z0-9]{12}\d{2}$/).test(numeroDocumento)) {
    throw new Error(tipo === 'F' ? 'Informe um CPF válido.' : 'Informe um CNPJ válido.');
  }
  const telefone = texto('telefone', 'o telefone', 24).replace(/[+\s().-]/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (!/^[1-9]\d{9,10}$/.test(telefone)) throw new Error('Informe um telefone com DDD.');
  const cep = texto('cep', 'o CEP', 9).replace('-', '');
  if (!/^\d{8}$/.test(cep)) throw new Error('Informe um CEP de 8 dígitos.');
  const uf = texto('uf', 'a UF', 2).toUpperCase();
  if (!/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(uf)) {
    throw new Error('Informe uma UF válida.');
  }
  const email = texto('email', 'o e-mail', 120, false);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Informe um e-mail válido.');
  const indicadorIe = Number(dados.indicadorIe);
  if (![1, 2, 9].includes(indicadorIe)) throw new Error('Confira se o cliente é contribuinte de ICMS.');
  const ie = indicadorIe === 1 ? texto('ie', 'a inscrição estadual', 25) : undefined;
  return {
    telefone,
    corpo: {
      nome: texto('nome', 'o nome do cliente', 120), tipo, situacao: 'A', numeroDocumento,
      [telefone.length === 11 ? 'celular' : 'telefone']: telefone,
      email: email || undefined, indicadorIe, ie,
      informacoesContato: texto('informacoesContato', 'as informações de contato', 250, false) || undefined,
      endereco: { geral: {
        cep, uf, endereco: texto('endereco', 'o logradouro', 120), numero: texto('numero', 'o número', 15),
        complemento: texto('complemento', 'o complemento', 80, false),
        bairro: texto('bairro', 'o bairro', 80), municipio: texto('municipio', 'a cidade', 80),
      } },
    },
  };
}

export async function POST(request: Request) {
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_COMERCIAIS, usuario.role) || !mesmaOrigem(request)) return json({ erro: 'Acesso não autorizado.' }, 403);
  if (Number(request.headers.get('content-length')) > 8192) return json({ erro: 'Cadastro muito grande.' }, 413);
  let cadastro;
  try {
    const texto = await request.text();
    if (texto.length > 8192) return json({ erro: 'Cadastro muito grande.' }, 413);
    const dados = JSON.parse(texto);
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return json({ erro: 'Cadastro inválido.' }, 400);
    cadastro = validarCadastro(dados);
  } catch (erro) {
    return json({ erro: erro instanceof Error && !(erro instanceof SyntaxError) ? erro.message : 'Cadastro inválido.' }, 400);
  }

  const { corpo, telefone } = cadastro;
  try {
    const token = await tokenBling();
    return await prisma.$transaction(async tx => {
      // Usa a mesma trava do fluxo legado de criação de contato ao gerar a venda.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${corpo.numeroDocumento}, 70518))`;
      const consulta = new URLSearchParams({ criterio: '1', numeroDocumento: corpo.numeroDocumento });
      const contatos = await bling<Contato[]>(token, '/contatos?' + consulta);
      const existentes = contatos.filter(c => documentoNormalizado(c.numeroDocumento ?? '') === corpo.numeroDocumento);
      if (existentes.length > 1) return json({ erro: 'Há mais de um cadastro com esse documento. Selecione o cliente pela busca.' }, 409);
      const existente = existentes[0];
      if (existente) {
        if (!['A', 'S'].includes(existente.situacao)) return json({ erro: 'O cadastro está inativo. Reative o cliente no Bling.' }, 409);
        return json({
          cliente: { id: existente.id, nome: existente.nome, documento: corpo.numeroDocumento, telefone: existente.celular || existente.telefone || telefone },
          existente: true,
        });
      }
      const criado = await bling<{ id: number }>(token, '/contatos', corpo);
      if (!Number.isSafeInteger(criado?.id) || criado.id <= 0) throw new Error('Cadastro sem confirmação.');
      return json({ cliente: { id: criado.id, nome: corpo.nome, documento: corpo.numeroDocumento, telefone } }, 201);
    }, { timeout: 45_000 });
  } catch (erro) {
    if (erro instanceof ErroPlataforma && [400, 401, 403, 422, 429].includes(erro.status)) {
      return json({ erro: erro.message }, erro.status === 400 || erro.status === 422 ? 422 : 502);
    }
    return json({ erro: 'O Bling não confirmou o cadastro. Busque pelo CPF ou CNPJ antes de tentar novamente.' }, 502);
  }
}
