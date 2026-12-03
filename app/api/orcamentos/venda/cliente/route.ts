import { bling, ErroPlataforma, tokenBling } from '@/lib/integracoes/bling';
import { permite, PERFIS_COMERCIAIS } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { obterUsuarioSessao } from '@/lib/sessao';
import { mesmaOrigem, privado } from '@/lib/whatsapp/acesso';

type Contato = { id: number; nome: string; situacao: string; numeroDocumento?: string; celular?: string; telefone?: string };
const json = (dados: object, status = 200) => Response.json(dados, { status, headers: privado });
const documentoNormalizado = (valor: string) => valor.replace(/[./\s-]/g, '').toUpperCase();
const documentoCompleto = /^(?:\d{11}|[A-Z0-9]{12}\d{2})$/;

async function contatosPorDocumento(token: string, documento: string) {
  const consulta = new URLSearchParams({ criterio: '1', numeroDocumento: documento });
  const contatos = await bling<Contato[]>(token, '/contatos?' + consulta);
  return contatos.filter(c => documentoNormalizado(c.numeroDocumento ?? '') === documento);
}

function contatoDaVenda(contato: Contato, documento: string, telefone = '') {
  return { id: contato.id, nome: contato.nome, documento, telefone: contato.celular || contato.telefone || telefone };
}

function verificarCadastros(contatos: Contato[]) {
  if (contatos.length > 1) return 'Há mais de um cadastro com esse documento. Selecione o cliente pela busca.';
  if (contatos[0] && !['A', 'S'].includes(contatos[0].situacao)) return 'O cadastro está inativo. Reative o cliente no Bling.';
}

async function consultarDocumento(valor: unknown) {
  const documento = typeof valor === 'string' ? documentoNormalizado(valor) : '';
  if (!documentoCompleto.test(documento)) return json({ erro: 'Informe um CPF ou CNPJ completo.' }, 400);
  try {
    const contatos = await contatosPorDocumento(await tokenBling(), documento);
    const erro = verificarCadastros(contatos);
    if (erro) return json({ erro }, 409);
    if (contatos[0]) return json({ cliente: contatoDaVenda(contatos[0], documento) });
  } catch {
    return json({ erro: 'Não foi possível verificar o cadastro no Bling.' }, 502);
  }
  if (documento.length === 11) return json({});
  try {
    const resposta = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${documento}`, { signal: AbortSignal.timeout(6500) });
    if (!resposta.ok) return json({ aviso: 'Preenchimento por CNPJ indisponível. Preencha os dados manualmente.' });
    const c = await resposta.json();
    return json({ campos: {
      nome: c.razao_social, telefone: c.ddd_telefone_1, email: c.email, cep: String(c.cep ?? ''),
      endereco: [c.descricao_tipo_de_logradouro, c.logradouro].filter(Boolean).join(' '),
      numero: c.numero, complemento: c.complemento, bairro: c.bairro, municipio: c.municipio, uf: c.uf,
    } });
  } catch {
    return json({ aviso: 'Preenchimento por CNPJ indisponível. Preencha os dados manualmente.' });
  }
}

async function consultarCep(cep: unknown) {
  if (typeof cep !== 'string' || !/^\d{8}$/.test(cep)) return json({ erro: 'Informe um CEP de 8 dígitos.' }, 400);
  try {
    const resposta = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(5000) });
    if (!resposta.ok) throw new Error('CEP indisponível.');
    const endereco = await resposta.json();
    if (endereco.erro) return json({ erro: 'CEP não encontrado.' }, 404);
    return json({ campos: { endereco: endereco.logradouro, bairro: endereco.bairro, municipio: endereco.localidade, uf: endereco.uf } });
  } catch {
    return json({ erro: 'Não foi possível consultar o CEP. Preencha o endereço manualmente.' }, 502);
  }
}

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
      informacoesContato: [
        dados.enderecoEmpresa === true ? 'Endereço da loja usado para cadastro. Cliente não informou endereço próprio.' : '',
        texto('informacoesContato', 'as informações de contato', 250, false),
      ].filter(Boolean).join(' ').slice(0, 250) || undefined,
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
    if (dados.consulta === 'documento') return consultarDocumento(dados.documento);
    if (dados.consulta === 'cep') return consultarCep(dados.cep);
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
      const existentes = await contatosPorDocumento(token, corpo.numeroDocumento);
      const erro = verificarCadastros(existentes);
      if (erro) return json({ erro }, 409);
      const existente = existentes[0];
      if (existente) {
        return json({ cliente: contatoDaVenda(existente, corpo.numeroDocumento, telefone), existente: true });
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
