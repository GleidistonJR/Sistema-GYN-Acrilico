import 'server-only';
import { ErroPlataforma } from './bling';
import { dadosPedidoDoCartao, numeroPedido, pedidoDoCartao } from './pedidosCliente.mjs';
import { createHash } from 'node:crypto';

export function configuracaoTrello() {
  const { TRELLO_API_KEY: chave, TRELLO_TOKEN: token, TRELLO_LISTA_PEDIDOS: lista } = process.env;
  return chave && token && lista && /^[a-f0-9]{24}$/i.test(lista) ? { chave, token, lista } : null;
}

type Cartao = { id?: string; name: string; desc: string; shortUrl: string };
type TrelloConfig = NonNullable<ReturnType<typeof configuracaoTrello>>;

export async function trello<T>(config: TrelloConfig, caminho: string, corpo?: object, metodo = corpo ? 'POST' : 'GET'): Promise<T> {
  const resposta = await fetch('https://api.trello.com/1' + caminho, {
    method: metodo,
    headers: {
      Authorization: `OAuth oauth_consumer_key="${config.chave}", oauth_token="${config.token}"`,
      ...(corpo instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    },
    body: corpo instanceof FormData ? corpo : corpo ? JSON.stringify(corpo) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(corpo instanceof FormData ? 35_000 : 8000),
  });
  if (!resposta.ok) throw new ErroPlataforma(resposta.status, 'Trello', corpo ? 'a criação do cartão' : 'a consulta');
  if (metodo === 'DELETE' || resposta.status === 204) {
    await resposta.body?.cancel();
    return undefined as T;
  }
  return resposta.json();
}

export async function quadroTrello(config: TrelloConfig) {
  const { idBoard, closed } = await trello<{ idBoard: string; closed: boolean }>(config, '/lists/' + config.lista + '?fields=idBoard,closed');
  if (closed || !/^[a-f0-9]{24}$/i.test(idBoard)) throw new Error('Confira se a lista de pedidos do Trello está aberta.');
  return idBoard;
}

export async function procurarCartao(config: TrelloConfig, marcador: string) {
  const quadro = await quadroTrello(config);
  const cartoes = await trello<Cartao[]>(config, '/boards/' + quadro + '/cards/all?fields=id,name,desc,shortUrl');
  return cartoes.find(cartao => cartao.desc?.split('\n').includes(marcador));
}

export function criarCartao(config: TrelloConfig, name: string, desc: string) {
  return trello<Cartao>(config, '/cards', { idList: config.lista, name, desc });
}

export function urlCartao(valor: string) {
  if (typeof valor !== 'string' || !/^https:\/\/trello\.com\/c\/[A-Za-z0-9]+(?:\/[^\s]*)?$/.test(valor)) {
    throw new Error('O Trello não retornou um link de cartão válido.');
  }
  return valor;
}

type ListaPedido = { id: string; name: string; closed: boolean };
type LocalCartao = { id: string; idList: string; shortLink: string; closed: boolean; mirrorSourceId?: string | null };
type CartaoFinanceiro = LocalCartao & { name: string };
const nomeNormalizado = (nome: string) => nome.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
type CartaoBusca = Cartao & { idBoard: string; mirrorSourceId?: string | null };
const camposBusca = 'id,idBoard,name,desc,shortUrl,mirrorSourceId';

export async function buscarPedidosNoTrello(termo: string, numero: string | null) {
  const config = configuracaoTrello();
  if (!config) return [];
  const quadro = await quadroTrello(config);
  const query = new URLSearchParams({ query: numero ?? termo, idBoards: quadro, modelTypes: 'cards', card_fields: camposBusca, cards_limit: '40' });
  const { cards } = await trello<{ cards: CartaoBusca[] }>(config, '/search?' + query);
  return cards.filter(card => card.idBoard === quadro && !card.mirrorSourceId)
    .map(dadosPedidoDoCartao).filter(pedido => pedido && (numero ? pedido.numero === numero : nomeNormalizado(pedido.titulo).includes(nomeNormalizado(termo))))
    .filter(pedido => pedido !== null);
}

export async function importarPedidoParaVinculo(atalho: string) {
  const config = configuracaoTrello();
  if (!config) return null;
  const [quadro, card] = await Promise.all([
    quadroTrello(config),
    trello<CartaoBusca>(config, `/cards/${encodeURIComponent(atalho)}?fields=${camposBusca}`),
  ]);
  if (card.idBoard !== quadro || card.mirrorSourceId) return null;
  const dados = dadosPedidoDoCartao(card);
  if (!dados || dados.cartao !== atalho) return null;
  return pedidoDoCartao(card) ?? { ...dados, telefone: '', resumo: null };
}

export async function* lotesPedidosTrello(inicio: number, fim: number) {
  const config = configuracaoTrello();
  if (!config) throw new Error('Integração do Trello indisponível.');
  const quadro = await quadroTrello(config);
  const intervalos = [{ inicio, fim }];
  while (intervalos.length) {
    const intervalo = intervalos.pop()!;
    const consulta = new URLSearchParams({
      fields: camposBusca, limit: '1000',
      since: new Date(intervalo.inicio - 1000).toISOString(), before: new Date(intervalo.fim).toISOString(),
    });
    const cartoes = await trello<CartaoBusca[]>(config, `/boards/${quadro}/cards/all?${consulta}`);
    const data = (id?: string) => id && /^[a-f0-9]{24}$/i.test(id) ? parseInt(id.slice(0, 8), 16) * 1000 : NaN;
    if (!Array.isArray(cartoes) || cartoes.some(c => !(data(c.id) >= intervalo.inicio - 1000 && data(c.id) <= intervalo.fim))) {
      throw new Error('O Trello retornou cartões fora do intervalo.');
    }
    if (cartoes.length < 1000) {
      yield cartoes.filter(c => !c.mirrorSourceId && c.idBoard === quadro && data(c.id) >= intervalo.inicio && data(c.id) < intervalo.fim);
      continue;
    }
    const meio = Math.floor((intervalo.inicio + intervalo.fim) / 2000) * 1000;
    if (meio <= intervalo.inicio) throw new Error('O intervalo excedeu o limite de cartões do Trello.');
    intervalos.push({ inicio: intervalo.inicio, fim: meio }, { inicio: meio, fim: intervalo.fim });
  }
}

const listaFinanceira = (nome: string) => /^(?:financeiro\b|antigos nao pagos$)/.test(nomeNormalizado(nome));
const listaEntrega = (nome: string) => /^entregues?(?:\s|$)/.test(nomeNormalizado(nome));
type QuadroPedidos = { quadro: string; listas: ListaPedido[]; financeiro: CartaoFinanceiro[] };
let cacheQuadro: { chave: string; expira: number; consulta: Promise<QuadroPedidos> } | undefined;

function quadroPedidos(config: TrelloConfig) {
  if (cacheQuadro?.chave === config.lista && cacheQuadro.expira > Date.now()) return cacheQuadro.consulta;
  const consulta = (async () => {
    const quadro = await quadroTrello(config);
    const listas = await trello<ListaPedido[]>(config, `/boards/${quadro}/lists?filter=all&fields=name,closed`);
    const consultas = await Promise.allSettled(listas.filter(lista => !lista.closed && listaFinanceira(lista.name))
      .map(lista => trello<CartaoFinanceiro[]>(config, `/lists/${lista.id}/cards?fields=id,idList,name,shortLink,closed,mirrorSourceId`)));
    const financeiro = consultas.flatMap(resultado => resultado.status === 'fulfilled' ? resultado.value : []);
    return { quadro, listas, financeiro };
  })();
  cacheQuadro = { chave: config.lista, expira: Date.now() + 20_000, consulta };
  void consulta.catch(() => { if (cacheQuadro?.consulta === consulta) cacheQuadro = undefined; });
  return consulta;
}

type CartaoEditavel = LocalCartao & { idBoard: string; name: string; desc: string; idLabels: string[]; cardRole?: string };
type EtiquetaQuadro = { id: string; name: string; color: string | null };
export const LIMITE_ANEXO_TRELLO = 10 * 1024 * 1024;

function revisaoCartao(cartao: CartaoEditavel) {
  return createHash('sha256').update(JSON.stringify([cartao.name, cartao.desc, cartao.idList, [...cartao.idLabels].sort(), cartao.closed])).digest('hex');
}

async function cartaoParaEdicao(codigo: string) {
  const config = configuracaoTrello();
  if (!config) throw new Error('Integração do Trello indisponível.');
  const ler = (id: string) => trello<CartaoEditavel>(config,
    `/cards/${encodeURIComponent(id)}?fields=id,idBoard,idList,shortLink,name,desc,closed,idLabels,cardRole,mirrorSourceId`);
  const [quadro, entrada] = await Promise.all([quadroPedidos(config), ler(codigo)]);
  const original = entrada.mirrorSourceId ? await ler(entrada.mirrorSourceId) : entrada;
  if (entrada.idBoard !== quadro.quadro || original.idBoard !== quadro.quadro || original.cardRole === 'mirror') {
    throw new Error('Cartão indisponível no quadro de pedidos.');
  }
  return { config, quadro, original, ler };
}

function etiquetasQuadro(config: TrelloConfig, quadro: string) {
  return trello<EtiquetaQuadro[]>(config, `/boards/${quadro}/labels?fields=name,color&limit=1000`);
}

async function espelhosAbertos(config: TrelloConfig, quadro: string, original: CartaoEditavel) {
  const dataCartao = (id: string) => parseInt(id.slice(0, 8), 16) * 1000;
  async function consultar(inicio: number, fim: number): Promise<LocalCartao[]> {
    const parametros = new URLSearchParams({
      fields: 'id,idList,closed,mirrorSourceId',
      limit: '1000',
      since: new Date(inicio - 1000).toISOString(),
      before: new Date(fim).toISOString(),
    });
    const cartoes = await trello<LocalCartao[]>(config, `/boards/${quadro}/cards/open?${parametros}`);
    if (cartoes.some(cartao => dataCartao(cartao.id) < inicio - 1000 || dataCartao(cartao.id) > fim)) {
      throw new Error('O Trello retornou cartões fora do intervalo solicitado.');
    }
    if (cartoes.length < 1000) {
      return cartoes.filter(cartao => cartao.mirrorSourceId === original.id);
    }
    const meio = Math.floor((inicio + fim) / 2000) * 1000;
    if (meio <= inicio) throw new Error('A consulta de espelhos excedeu o limite do Trello.');
    return [...await consultar(meio, fim), ...await consultar(inicio, meio)];
  }
  return consultar(dataCartao(original.id), Math.ceil(Date.now() / 1000) * 1000 + 1000);
}

export async function dadosEditorTrello(codigo: string) {
  const { config, original, quadro } = await cartaoParaEdicao(codigo);
  const [etiquetas, abertos] = await Promise.all([
    etiquetasQuadro(config, quadro.quadro),
    espelhosAbertos(config, quadro.quadro, original),
  ]);
  const espelhos = [...new Map([...abertos, ...quadro.financeiro].map(c => [c.id, c])).values()]
    .filter(c => !c.closed && c.mirrorSourceId === original.id && quadro.listas.some(lista => lista.id === c.idList && !lista.closed))
    .map(c => ({ id: c.id, listaId: c.idList, coluna: quadro.listas.find(lista => lista.id === c.idList)?.name ?? 'Financeiro' }));
  return { nome: original.name, descricao: original.desc, listaId: original.idList,
    etiquetasSelecionadas: original.idLabels, arquivado: original.closed, revisao: revisaoCartao(original),
    listas: quadro.listas.filter(lista => !lista.closed), etiquetas, espelhos };
}

export async function editarCartaoTrello(codigo: string, dados: {
  nome: string; descricao: string; listaId: string; etiquetas: string[]; revisao: string;
}) {
  const { config, original, quadro } = await cartaoParaEdicao(codigo);
  if (original.closed) throw new Error('Este cartão está arquivado.');
  if (revisaoCartao(original) !== dados.revisao) throw new Error('O cartão foi alterado no Trello. Reabra o editor antes de salvar.');
  const mudandoColuna = original.idList !== dados.listaId;
  if (mudandoColuna && !quadro.listas.some(lista => !lista.closed && lista.id === dados.listaId)) throw new Error('Selecione uma coluna aberta do quadro.');
  const adicionadas = dados.etiquetas.filter(id => !original.idLabels.includes(id));
  const removidas = original.idLabels.filter(id => !dados.etiquetas.includes(id));
  if (adicionadas.length) {
    const etiquetas = new Set((await etiquetasQuadro(config, quadro.quadro)).map(e => e.id));
    if (adicionadas.some(id => !etiquetas.has(id))) throw new Error('Uma etiqueta selecionada não está mais no quadro.');
  }
  const referencias = original.desc.split(/\r?\n/).filter(linha => /^Referência GYN [a-z\d-]+$/i.test(linha));
  const descricao = [dados.descricao, ...referencias.filter(linha => !dados.descricao.split(/\r?\n/).includes(linha))].join('\n');
  if (descricao.length > 16_000) throw new Error('A descrição excedeu o limite.');
  const caminho = `/cards/${original.id}`;
  const alteracoes = {
    ...(original.name !== dados.nome ? { name: dados.nome } : {}),
    ...(original.desc !== descricao ? { desc: descricao } : {}),
    ...(mudandoColuna ? { idList: dados.listaId } : {}),
  };
  let atualizado = original;
  if (Object.keys(alteracoes).length) atualizado = await trello<CartaoEditavel>(config, caminho, alteracoes, 'PUT');
  for (const id of adicionadas) await trello(config, `${caminho}/idLabels?${new URLSearchParams({ value: id })}`, undefined, 'POST');
  for (const id of removidas) await trello(config, `${caminho}/idLabels/${id}`, undefined, 'DELETE');
  if (adicionadas.length || removidas.length) {
    atualizado = await trello<CartaoEditavel>(config, `${caminho}?fields=name,desc,idList,idLabels,closed`);
    if (atualizado.idLabels.length !== dados.etiquetas.length || dados.etiquetas.some(id => !atualizado.idLabels.includes(id))) {
      throw new Error('As etiquetas mudaram no Trello. Reabra o editor para atualizar a seleção.');
    }
  }
  cacheQuadro = undefined;
  return { nome: atualizado.name, descricao: atualizado.desc, revisao: revisaoCartao(atualizado) };
}

export async function anexarAoCartaoTrello(codigo: string, arquivo: File) {
  const { config, original } = await cartaoParaEdicao(codigo);
  if (original.closed) throw new Error('Este cartão está arquivado.');
  const form = new FormData();
  form.set('file', arquivo, arquivo.name);
  return apresentarAnexo(await trello<AnexoTrello>(config, `/cards/${original.id}/attachments`, form));
}

type AnexoTrello = {
  id: string; name: string; fileName?: string; url: string; isUpload: boolean; mimeType?: string;
  previews?: { width: number; url: string }[];
};

function mimeDePrevia(mime?: string | null) {
  const tipo = mime?.split(';', 1)[0].trim().toLowerCase() ?? '';
  return /^(?:application\/pdf|image\/(?:png|jpeg|gif|webp|avif|bmp)|video\/(?:mp4|webm|ogg)|audio\/(?:mpeg|mp4|ogg|wav|webm|aac|flac))$/.test(tipo) ? tipo : null;
}

function apresentarAnexo(anexo: AnexoTrello) {
  return {
    id: anexo.id, nome: anexo.name || anexo.fileName || 'Anexo do Trello',
    previa: anexo.isUpload && Boolean(mimeDePrevia(anexo.mimeType)),
    miniatura: anexo.isUpload && Boolean(anexo.previews?.length),
    pdf: mimeDePrevia(anexo.mimeType) === 'application/pdf',
    link: !anexo.isUpload && /^https?:\/\//i.test(anexo.url) ? anexo.url : null,
  };
}

export async function listarAnexosTrello(codigo: string) {
  const { config, original } = await cartaoParaEdicao(codigo);
  const anexos = await trello<AnexoTrello[]>(config, `/cards/${original.id}/attachments`);
  return anexos.map(apresentarAnexo);
}

export async function abrirAnexoTrello(codigo: string, id: string, request: Request, baixar: boolean) {
  const { config, original } = await cartaoParaEdicao(codigo);
  const caminho = `/cards/${original.id}/attachments/${id}`;
  const anexo = await trello<AnexoTrello>(config, caminho);
  if (!anexo.isUpload || anexo.id !== id) return new Response(null, { status: 404 });
  const nome = anexo.fileName || anexo.name || 'anexo';
  const prefixo = `/1${caminho}/download/`;
  const url = new URL(anexo.url);
  const arquivo = url.pathname.startsWith(prefixo) ? decodeURIComponent(url.pathname.slice(prefixo.length)) : nome;
  if (!arquivo || arquivo === '.' || arquivo === '..') return new Response(null, { status: 404 });
  const miniatura = !baixar && new URL(request.url).searchParams.has('miniatura');
  let destino = prefixo + encodeURIComponent(arquivo);
  if (miniatura) {
    const caminhoPrevia = `/1${caminho}/previews/`;
    const previas = (anexo.previews ?? []).filter(p => Number.isFinite(p.width) && p.width > 0)
      .sort((a, b) => a.width - b.width);
    const previa = previas.find(p => p.width >= 144) ?? previas.at(-1);
    if (!previa) return new Response(null, { status: 404 });
    const { pathname } = new URL(previa.url);
    if (!pathname.startsWith(caminhoPrevia) || !/^[a-f0-9]{24}\/download\/[^/]+$/i.test(pathname.slice(caminhoPrevia.length))) {
      return new Response(null, { status: 404 });
    }
    destino = pathname;
  }
  const envio = new Headers({ 'Accept-Encoding': 'identity',
    Authorization: `OAuth oauth_consumer_key="${config.chave}", oauth_token="${config.token}"` });
  const range = request.headers.get('range');
  if (range && /^bytes=(?:\d{1,12}-\d{0,12}|-\d{1,12})$/.test(range)) envio.set('Range', range);
  const resposta = await fetch('https://api.trello.com' + destino, {
    headers: envio, cache: 'no-store', signal: AbortSignal.any([request.signal, AbortSignal.timeout(120_000)]),
  });
  const headers = new Headers({ 'X-Content-Type-Options': 'nosniff' });
  const mime = mimeDePrevia(resposta.headers.get('Content-Type'));
  if (!resposta.ok || !resposta.body || (!baixar && !mime) || (miniatura && !mime?.startsWith('image/'))) {
    await resposta.body?.cancel().catch(() => {});
    if (resposta.status === 416) headers.set('Content-Range', resposta.headers.get('Content-Range') ?? '');
    const status = [404, 416].includes(resposta.status) ? resposta.status : resposta.ok ? 415 : 502;
    return new Response(null, { status, headers });
  }
  headers.set('Content-Type', baixar ? 'application/octet-stream' : mime ?? 'application/octet-stream');
  const nomeCodificado = encodeURIComponent(nome.toWellFormed()).replace(/['()*]/g, letra => '%' + letra.charCodeAt(0).toString(16));
  headers.set('Content-Disposition', `${baixar ? 'attachment' : 'inline'}; filename*=UTF-8''${nomeCodificado}`);
  for (const chave of ['Content-Length', 'Content-Range', 'Accept-Ranges']) {
    const valor = resposta.headers.get(chave);
    if (valor && !resposta.headers.has('Content-Encoding')) headers.set(chave, valor);
  }
  return new Response(resposta.body, { status: resposta.status, headers });
}

export async function reabrirCartaoTrello(codigo: string, listaId: string, revisao: string) {
  const { config, original, quadro } = await cartaoParaEdicao(codigo);
  if (revisaoCartao(original) !== revisao) throw new Error('O cartão foi alterado no Trello. Reabra o editor para atualizar os dados.');
  if (!quadro.listas.some(lista => !lista.closed && lista.id === listaId)) throw new Error('Selecione uma coluna aberta para reabrir o cartão.');
  const atualizado = await trello<CartaoEditavel>(config, `/cards/${original.id}`, { closed: false, idList: listaId }, 'PUT');
  if (atualizado.closed || atualizado.idList !== listaId) throw new Error('O Trello não confirmou a reabertura na coluna selecionada.');
  cacheQuadro = undefined;
  return { revisao: revisaoCartao(atualizado), listaId: atualizado.idList, nome: atualizado.name,
    descricao: atualizado.desc, etiquetasSelecionadas: atualizado.idLabels };
}

export async function arquivarEspelhoTrello(codigo: string, espelhoId: string) {
  const { config, original, quadro, ler } = await cartaoParaEdicao(codigo);
  const espelho = await ler(espelhoId);
  if (espelho.id === original.id || espelho.idBoard !== quadro.quadro || espelho.mirrorSourceId !== original.id) {
    throw new Error('O cartão indicado não é um espelho deste pedido.');
  }
  if (!espelho.closed) await trello(config, `/cards/${espelho.id}`, { closed: true }, 'PUT');
  cacheQuadro = undefined;
}

async function consultarLocais(config: TrelloConfig, ids: string[]) {
  const unicos = [...new Set(ids)].filter(id => /^[a-z\d]{1,100}$/i.test(id));
  const lotes = Array.from({ length: Math.ceil(unicos.length / 10) }, (_, indice) => unicos.slice(indice * 10, indice * 10 + 10));
  const resultados = await Promise.all(lotes.map(async lote => {
    const campos = new URLSearchParams({ fields: 'id,idList,shortLink,closed,mirrorSourceId,labels' });
    const urls = lote.map(id => `/cards/${id}?${campos}`).join(',');
    const dados = await trello<{ 200?: LocalCartao & { labels?: EtiquetaQuadro[] } }[]>(config, '/batch?' + new URLSearchParams({ urls }));
    return dados.flatMap((resultado, i) => resultado[200]?.idList ? [[lote[i], resultado[200]] as const] : []);
  }));
  return new Map(resultados.flat());
}

export async function situacaoPedidosTrello(pedidos: { cartao: string; numero: string | null }[]) {
  const config = configuracaoTrello();
  if (!config) throw new Error('Integração do Trello indisponível.');
  const [quadro, locais] = await Promise.all([quadroPedidos(config), consultarLocais(config, pedidos.map(p => p.cartao))]);
  const fontes = await consultarLocais(config, [...locais.values()].flatMap(local => local.mirrorSourceId ? [local.mirrorSourceId] : []));
  const listas = new Map(quadro.listas.map(lista => [lista.id, lista]));

  return Object.fromEntries(pedidos.map(pedido => {
    const local = locais.get(pedido.cartao);
    const fonte = local?.mirrorSourceId ? fontes.get(local.mirrorSourceId) : local;
    const copiaFinanceira = quadro.financeiro.filter(cartao => !cartao.closed && (
      cartao.id === local?.id || cartao.mirrorSourceId === fonte?.id && !!fonte
      || pedido.numero && numeroPedido(cartao.name?.split(/[-–—]/, 1)[0]) === pedido.numero
    ));
    const resultados = new Map<string, { nome: string; cartao: string; arquivado: boolean }>();
    for (const cartao of [local, fonte, ...copiaFinanceira]) {
      if (!cartao) continue;
      const lista = listas.get(cartao.idList);
      if (lista && !resultados.has(lista.id)) {
        resultados.set(lista.id, { nome: lista.name, cartao: cartao.shortLink, arquivado: cartao.closed || lista.closed });
      }
    }
    const colunas = [...resultados.values()];
    const listaOriginal = fonte && listas.get(fonte.idList);
    const estado = listaOriginal ? (listaEntrega(listaOriginal.name) ? 'entregue' : 'andamento') : null;
    const etiquetas = fonte?.labels?.map(({ id, name, color }) => {
      const nome = nomeNormalizado(name);
      const financeiro = nome === 'financeiro - pagamento total' ? 'total' : nome === 'financeiro - entrada' ? 'entrada' : null;
      return { id, nome: name || color || 'Sem nome', financeiro };
    });
    return [pedido.cartao, { colunas, estado, etiquetas }];
  }));
}
