import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { arquivarEspelhoTrello, configuracaoTrello, dadosEditorTrello, quadroTrello, trello } from './trello';
import { coresEtiquetasQuadro, type ResponsavelQuadro } from '@/lib/quadro';
import { indexarTelefonesLocais, pedidoDoCartao } from '@/lib/integracoes/pedidosCliente.mjs';
import { quadroLocalAtivo } from '@/lib/modoQuadro';

const idValido = (id: unknown): id is string => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
const camposCartao = 'id,idBoard,idList,name,desc,closed,labels,mirrorSourceId,shortLink,dateLastActivity,due,idMembers';
type Origem = NonNullable<ReturnType<typeof configuracaoTrello>>;
type Lista = { id: string; name: string; pos: number; closed: boolean };
type Etiqueta = { id: string; name: string; color: string | null };
type Cartao = { id: string; idBoard: string; idList: string; name: string; desc: string; closed: boolean;
  labels: Etiqueta[]; mirrorSourceId?: string; shortLink: string; dateLastActivity?: string; due?: string | null; idMembers: string[] };
type Membro = { id: string; fullName?: string; username?: string };
type Comentario = { id: string; date: string; idMemberCreator: string; data: { text?: string }; memberCreator?: { fullName?: string; username?: string } };
type Checklist = { id: string; checkItems: { id: string; name: string; state: string }[] };
type Anexo = { id: string; name: string; mimeType?: string; bytes?: number; date: string; isUpload: boolean };
const dataCartao = (id: string) => new Date(parseInt(id.slice(0, 8), 16) * 1000);
const chaveEtiqueta = (nome: string) => nome.trim().toLocaleLowerCase('pt-BR').slice(0, 80);

export function quadroTrelloAtivo() {
  return quadroTrelloLeitura() && !quadroLocalAtivo();
}

export function quadroTrelloLeitura() {
  return process.env.GYN_QUADRO_TRELLO_ATIVO === '1';
}

function configQuadro() {
  const config = configuracaoTrello();
  if (!quadroTrelloLeitura() || !config) throw new Error('Integração do quadro com o Trello indisponível.');
  return config;
}

async function importarListas(listas: Lista[]) {
  await prisma.$transaction(listas.map((lista, i) => prisma.quadroColuna.upsert({
    where: { origemTrello: lista.id }, create: { origemTrello: lista.id, nome: lista.name.slice(0, 80), posicao: i, arquivada: lista.closed },
    update: { nome: lista.name.slice(0, 80), posicao: i, arquivada: lista.closed },
  })));
  return new Map((await prisma.quadroColuna.findMany({ where: { origemTrello: { not: null } },
    select: { id: true, origemTrello: true } })).map(c => [c.origemTrello!, c.id]));
}

async function salvarEtiqueta(tx: Prisma.TransactionClient, etiqueta: Etiqueta) {
  const nome = etiqueta.name?.trim().slice(0, 80) || `Etiqueta ${etiqueta.color ?? 'cinza'}`.slice(0, 80);
  const simples = etiqueta.color?.split('_')[0] ?? 'gray';
  const cor = Object.hasOwn(coresEtiquetasQuadro, simples) ? simples : 'gray';
  const existente = await tx.quadroEtiqueta.findUnique({ where: { origemTrello: etiqueta.id }, select: { id: true, chave: true } });
  const chave = existente?.chave ?? chaveEtiqueta(nome);
  const colidente = !existente && await tx.quadroEtiqueta.findUnique({ where: { chave }, select: { origemTrello: true } });
  const chaveUnica = colidente && colidente.origemTrello && colidente.origemTrello !== etiqueta.id ? etiqueta.id : chave;
  return tx.quadroEtiqueta.upsert({ where: { chave: chaveUnica },
    create: { nome, chave: chaveUnica, cor, origemTrello: etiqueta.id },
    update: { nome, cor, origemTrello: etiqueta.id }, select: { id: true },
  });
}

async function lerMembros(config: Origem, caminho: string): Promise<ResponsavelQuadro[]> {
  const membros = await trello<Membro[]>(config, `${caminho}/members?fields=fullName,username`);
  return membros.map(m => ({ id: m.id, nome: m.fullName?.trim() || m.username?.trim() || 'Membro do Trello' }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.id.localeCompare(b.id));
}

function dadosResponsaveis(ids: string[], membros: ResponsavelQuadro[]) {
  const nomes = new Map(membros.map(membro => [membro.id, membro.nome]));
  const ordenados = ids.map(id => ({ id, nome: nomes.get(id) ?? 'Membro do Trello' }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.id.localeCompare(b.id));
  return { responsavelIds: ordenados.map(item => item.id), responsaveisTrello: ordenados.map(item => item.nome) };
}

async function vendedoresDasVendas(cartoes: Cartao[]) {
  const referencias = cartoes.flatMap(cartao => {
    const id = cartao.desc?.match(/^Referência GYN GYN-([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\s*$/im)?.[1];
    return id ? [{ id, cartao }] : [];
  });
  if (!referencias.length) return new Map<string, string>();
  const vendas = await prisma.envioVenda.findMany({
    where: { id: { in: referencias.map(r => r.id) }, etapa: 'CONCLUIDO', atribuirResponsavelQuadro: true },
    select: { id: true, usuarioId: true, trelloUrl: true },
  });
  const idsAtivos = new Set((await prisma.user.findMany({
    where: { id: { in: vendas.map(v => v.usuarioId) }, role: { in: ['ADMIN', 'USER'] }, colaborador: { inativadoEm: null } },
    select: { id: true },
  })).map(usuario => usuario.id));
  const porVenda = new Map(vendas.map(venda => [venda.id, venda]));
  return new Map(referencias.flatMap(({ id, cartao }) => {
    const venda = porVenda.get(id);
    return venda?.trelloUrl?.split('/')[4] === cartao.shortLink && idsAtivos.has(venda.usuarioId)
      ? [[cartao.id, venda.usuarioId] as const] : [];
  }));
}

async function preencherResponsavelVenda(tx: Prisma.TransactionClient, id: string, vendedorId: string) {
  await tx.$executeRaw`
    UPDATE "QuadroCartao" SET "responsavelVendaDefinido" = TRUE,
      "responsaveisSistema" = CASE WHEN ${vendedorId} = ANY("responsaveisSistema")
        THEN "responsaveisSistema" ELSE array_append("responsaveisSistema", ${vendedorId}) END
    WHERE id = ${id}::uuid AND NOT "responsavelVendaDefinido"
  `;
}

export async function listarMembrosQuadroTrello() {
  const config = configQuadro();
  return lerMembros(config, `/boards/${await quadroTrello(config)}`);
}

export async function alterarResponsavelQuadroTrello(codigo: string, membro: string, adicionar: boolean) {
  if (!idValido(membro)) throw new Error('Membro inválido.');
  const { config, quadro, cartao } = await buscarCartaoQuadroTrello(codigo);
  if (cartao.closed) throw new Error('Reabra o cartão para editar.');
  const base = `/cards/${cartao.id}`;
  const presente = cartao.idMembers.includes(membro);
  if (adicionar && !presente) {
    const permitidos = await lerMembros(config, `/boards/${quadro}`);
    if (!permitidos.some(item => item.id === membro)) throw new Error('O membro não está disponível neste quadro.');
    await trello(config, `${base}/idMembers?${new URLSearchParams({ value: membro })}`, undefined, 'POST');
  } else if (!adicionar && presente) {
    await trello(config, `${base}/idMembers/${membro}`, undefined, 'DELETE');
  }
  invalidarQuadroTrello();
  const membros = await lerMembros(config, base);
  await prisma.quadroCartao.update({ where: { origemTrello: cartao.id },
    data: dadosResponsaveis(membros.map(item => item.id), membros) });
  if (membros.some(item => item.id === membro) !== adicionar) throw new Error('O Trello não confirmou a alteração.');
}

async function salvarCartao(tx: Prisma.TransactionClient, cartao: Cartao, colunaId: string, etiquetas: { id: string }[], responsaveis?: ReturnType<typeof dadosResponsaveis>) {
  const dados = { titulo: cartao.name.slice(0, 160), descricao: (cartao.desc ?? '').slice(0, 16000), colunaId, atalhoTrello: cartao.shortLink,
    entregaEm: cartao.due ? new Date(cartao.due) : null,
    arquivadoEm: cartao.closed ? new Date(cartao.dateLastActivity ?? dataCartao(cartao.id)) : null };
  const local = await tx.quadroCartao.upsert({
    where: { origemTrello: cartao.id },
    create: { ...dados, ...responsaveis,
      origemTrello: cartao.id, criadoEm: dataCartao(cartao.id), etiquetas: { connect: etiquetas } },
    update: { ...dados, ...responsaveis, etiquetas: { set: etiquetas } }, select: { id: true, colunaId: true },
  });
  return local;
}

async function consultarCartoes(config: Origem, quadro: string, a: number, b: number): Promise<Cartao[]> {
  const query = new URLSearchParams({ fields: camposCartao, limit: '1000',
    since: new Date(a - 1000).toISOString(), before: new Date(b).toISOString() });
  const cartoes = await trello<Cartao[]>(config, `/boards/${quadro}/cards/all?${query}`);
  if (cartoes.length < 1000) return cartoes.filter(c => c.idBoard === quadro && +dataCartao(c.id) >= a && +dataCartao(c.id) < b);
  const meio = Math.floor((a + b) / 2000) * 1000;
  if (meio <= a) throw new Error('Intervalo de cartões excedeu o limite do Trello.');
  return [...await consultarCartoes(config, quadro, a, meio), ...await consultarCartoes(config, quadro, meio, b)];
}

let consultaAtual: { promessa: Promise<number>; expira: number } | undefined;

function inicioMes() {
  const mes = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' }).format(new Date()).slice(0, 7);
  return +new Date(mes + '-01T00:00:00-03:00');
}

export function atualizarQuadroDoMes() {
  if (!quadroTrelloAtivo()) return Promise.resolve(0);
  if (consultaAtual && consultaAtual.expira > Date.now()) return consultaAtual.promessa;
  const promessa = sincronizarMes();
  consultaAtual = { promessa, expira: Date.now() + 45_000 };
  void promessa.catch(() => { if (consultaAtual?.promessa === promessa) consultaAtual = undefined; });
  return promessa;
}

async function sincronizarMes() {
  return sincronizarIntervalo(inicioMes(), Math.ceil(Date.now() / 1000) * 1000 + 1000);
}

export async function importarHistoricoQuadroTrello(inicio: number, fim: number) {
  return sincronizarIntervalo(inicio, fim, true);
}

async function sincronizarIntervalo(inicio: number, fim: number, historico = false) {
  const config = configQuadro();
  const quadro = await quadroTrello(config);
  const [listas, etiquetasRemotas, cartoes] = await Promise.all([
    trello<Lista[]>(config, `/boards/${quadro}/lists?filter=all&fields=name,pos,closed`),
    trello<Etiqueta[]>(config, `/boards/${quadro}/labels?fields=name,color&limit=1000`),
    consultarCartoes(config, quadro, inicio, fim),
  ]);
  const colunas = await importarListas(listas.sort((a, b) => a.pos - b.pos));
  const etiquetas = new Map();
  await prisma.$transaction(async tx => {
    for (const etiqueta of etiquetasRemotas) etiquetas.set(etiqueta.id, await salvarEtiqueta(tx, etiqueta));
  }, { timeout: 30_000 });
  const originais = cartoes.filter(cartao => !cartao.mirrorSourceId && colunas.has(cartao.idList));
  const locais = new Map((await prisma.quadroCartao.findMany({
    where: { origemTrello: { in: originais.map(c => c.id) } }, select: {
      id: true, origemTrello: true, atalhoTrello: true, titulo: true, descricao: true, colunaId: true, arquivadoEm: true,
      responsavelIds: true, responsaveisTrello: true, responsavelVendaDefinido: true, entregaEm: true,
      etiquetas: { select: { origemTrello: true } },
    },
  })).map(c => [c.origemTrello, c]));
  const [membros, vendedores] = await Promise.all([
    lerMembros(config, `/boards/${quadro}`).catch(() => null),
    vendedoresDasVendas(originais.filter(cartao => !locais.get(cartao.id)?.responsavelVendaDefinido)),
  ]);
  for (let i = 0; i < originais.length; i += 20) {
    const lote = originais.slice(i, i + 20);
    await prisma.$transaction(async tx => {
      for (const cartao of lote) {
        const atual = locais.get(cartao.id);
        const idsEtiquetas = new Set(cartao.labels.map(e => e.id));
        const colunaOriginal = colunas.get(cartao.idList)!;
        const ids = cartao.idMembers ?? [];
        const nomesAtuais = atual?.responsavelIds.map((id, i) => ({ id, nome: atual.responsaveisTrello[i] })) ?? [];
        const responsaveis = membros ? dadosResponsaveis(ids, [...nomesAtuais, ...membros]) : undefined;
        const responsaveisMudaram = responsaveis && (!atual || atual.responsavelIds.length !== ids.length
          || responsaveis.responsavelIds.some((id, i) => atual.responsavelIds[i] !== id || atual.responsaveisTrello[i] !== responsaveis.responsaveisTrello[i]));
        const semMudanca = atual && atual.titulo === cartao.name.slice(0, 160) && atual.descricao === (cartao.desc ?? '').slice(0, 16000)
          && !responsaveisMudaram && (atual.entregaEm?.toISOString() ?? null) === (cartao.due ? new Date(cartao.due).toISOString() : null)
          && atual.colunaId === colunaOriginal && atual.atalhoTrello === cartao.shortLink && Boolean(atual.arquivadoEm) === cartao.closed
          && atual.etiquetas.length === idsEtiquetas.size && atual.etiquetas.every(e => e.origemTrello && idsEtiquetas.has(e.origemTrello));
        const local = semMudanca ? atual : await salvarCartao(tx, cartao, colunaOriginal, cartao.labels.flatMap(e => etiquetas.get(e.id) ?? []), responsaveis);
        const vendedorId = vendedores.get(cartao.id);
        if (vendedorId) await preencherResponsavelVenda(tx, local.id, vendedorId);
      }
    }, { timeout: 30_000 });
  }
  await sincronizarEspelhos(cartoes, colunas, inicio, fim);
  if (historico && originais.length) {
    const clientes = await prisma.cliente.findMany({ where: { telefone: { not: null } }, select: { id: true, telefone: true } });
    const telefones = indexarTelefonesLocais(clientes);
    const pedidos = originais.flatMap(cartao => pedidoDoCartao({ ...cartao, shortUrl: `https://trello.com/c/${cartao.shortLink}` }, undefined, telefones) ?? []);
    for (let i = 0; i < pedidos.length; i += 100) {
      await prisma.pedidoCliente.createMany({ data: pedidos.slice(i, i + 100), skipDuplicates: true });
    }
  }
  return originais.length;
}

async function sincronizarEspelhos(cartoes: Cartao[], colunas: Map<string, string>, inicio: number, fim: number) {
  const ativos = cartoes.filter(cartao => idValido(cartao.mirrorSourceId) && !cartao.closed && colunas.has(cartao.idList));
  const porId = new Map(ativos.map(cartao => [cartao.id, cartao]));
  const [originais, anteriores] = await Promise.all([
    prisma.quadroCartao.findMany({ where: { origemTrello: { in: [...new Set(ativos.map(cartao => cartao.mirrorSourceId!))] } },
      select: { origemTrello: true, id: true, colunaId: true } }),
    prisma.quadroEspelho.findMany({ where: { origemTrello: {
      gte: Math.floor(inicio / 1000).toString(16).padStart(8, '0'),
      lt: Math.floor(fim / 1000).toString(16).padStart(8, '0'),
    } }, select: { cartaoId: true, colunaId: true, origemTrello: true } }),
  ]);
  const porOriginal = new Map(originais.map(cartao => [cartao.origemTrello, cartao]));
  const remover = anteriores.filter(item => {
    const atual = porId.get(item.origemTrello!);
    const original = atual && porOriginal.get(atual.mirrorSourceId!);
    return !atual || !original || item.cartaoId !== original.id || item.colunaId !== colunas.get(atual.idList);
  });
  for (let i = 0; i < remover.length; i += 20) {
    await prisma.quadroEspelho.deleteMany({ where: { OR: remover.slice(i, i + 20) } });
  }
  const mantidos = new Set(anteriores.filter(item => !remover.includes(item)).map(item => item.origemTrello));
  const incluir = ativos.filter(espelho => !mantidos.has(espelho.id));
  for (let i = 0; i < incluir.length; i += 20) {
    await prisma.$transaction(async tx => {
      for (const espelho of incluir.slice(i, i + 20)) {
        const original = porOriginal.get(espelho.mirrorSourceId!);
        const colunaId = colunas.get(espelho.idList)!;
        if (!original || colunaId === original.colunaId) continue;
        await tx.quadroEspelho.upsert({ where: { cartaoId_colunaId: { cartaoId: original.id, colunaId } },
          create: { cartaoId: original.id, colunaId, origemTrello: espelho.id }, update: { origemTrello: espelho.id } });
      }
    });
  }
}

export async function buscarCartaoQuadroTrello(codigo: string) {
  const config = configQuadro();
  if (!/^[a-f\d]{24}$|^[a-z\d]{8}$/i.test(codigo)) throw new Error('Cartão indisponível.');
  const [quadro, inicial] = await Promise.all([
    quadroTrello(config), trello<Cartao>(config, `/cards/${codigo}?fields=${camposCartao}`),
  ]);
  const cartao = idValido(inicial.mirrorSourceId)
    ? await trello<Cartao>(config, `/cards/${inicial.mirrorSourceId}?fields=${camposCartao}`)
    : inicial;
  if (inicial.idBoard !== quadro || cartao.idBoard !== quadro || !idValido(cartao.id)) throw new Error('Cartão fora do quadro de pedidos.');
  return { config, quadro, cartao };
}

export async function atualizarDetalhesQuadroTrello(codigo: string) {
  const { config, quadro, cartao } = await buscarCartaoQuadroTrello(codigo);
  const base = `/cards/${cartao.id}`;
  const existente = await prisma.quadroCartao.findUnique({ where: { origemTrello: cartao.id }, select: { responsavelVendaDefinido: true } });
  const [comentarios, listas, checklists, anexos, espelhosAntigos, membros, vendedores] = await Promise.all([
    trello<Comentario[]>(config, base + '/actions?filter=commentCard&limit=100&memberCreator=true&memberCreator_fields=fullName,username'),
    trello<Lista[]>(config, `/boards/${quadro}/lists?filter=all&fields=name,pos,closed`),
    trello<Checklist[]>(config, base + '/checklists'),
    trello<Anexo[]>(config, base + '/attachments?fields=name,mimeType,bytes,date,isUpload'),
    +dataCartao(cartao.id) < inicioMes() ? dadosEditorTrello(cartao.id).then(dados => dados.espelhos, () => null) : null,
    lerMembros(config, base).catch(() => null),
    existente?.responsavelVendaDefinido ? undefined : vendedoresDasVendas([cartao]),
  ]);
  const colunas = await importarListas(listas.sort((a, b) => a.pos - b.pos));
  const colunaId = colunas.get(cartao.idList);
  if (!colunaId) throw new Error('Coluna do cartão indisponível.');
  return prisma.$transaction(async tx => {
    const etiquetas = [];
    for (const etiqueta of cartao.labels) etiquetas.push(await salvarEtiqueta(tx, etiqueta));
    const local = await salvarCartao(tx, cartao, colunaId, etiquetas, membros ? dadosResponsaveis(membros.map(m => m.id), membros) : undefined);
    const vendedorId = vendedores?.get(cartao.id);
    if (vendedorId) await preencherResponsavelVenda(tx, local.id, vendedorId);
    if (espelhosAntigos) {
      await tx.quadroEspelho.deleteMany({ where: { cartaoId: local.id, origemTrello: { not: null, notIn: espelhosAntigos.map(e => e.id) } } });
      for (const espelho of espelhosAntigos) {
        const colunaEspelho = colunas.get(espelho.listaId);
        if (!colunaEspelho || colunaEspelho === colunaId) continue;
        await tx.quadroEspelho.deleteMany({ where: { origemTrello: espelho.id, colunaId: { not: colunaEspelho } } });
        await tx.quadroEspelho.upsert({ where: { cartaoId_colunaId: { cartaoId: local.id, colunaId: colunaEspelho } },
          create: { cartaoId: local.id, colunaId: colunaEspelho, origemTrello: espelho.id }, update: { origemTrello: espelho.id } });
      }
    }
    for (const comentario of comentarios) {
      const texto = comentario.data.text?.trim();
      if (!texto) continue;
      const assinatura = /^\[GYN: ([^\n\]]{1,120})\]\n([\s\S]+)$/.exec(texto);
      const autor = (assinatura?.[1] ?? comentario.memberCreator?.fullName ?? comentario.memberCreator?.username ?? 'Autor do Trello').slice(0, 160);
      const dados = { autor, texto: (assinatura?.[2] ?? texto).slice(0, 4000) };
      await tx.quadroComentario.upsert({ where: { origemTrello: comentario.id },
        create: { ...dados, origemTrello: comentario.id, cartaoId: local.id, criadoEm: new Date(comentario.date), autorId: comentario.idMemberCreator },
        update: dados });
    }
    const itens = checklists.flatMap(grupo => grupo.checkItems.map(item => ({ ...item, grupo: grupo.id })));
    await tx.quadroChecklist.deleteMany({ where: { cartaoId: local.id, origemTrello: { not: null, notIn: itens.map(item => item.id) } } });
    for (const item of itens) {
      const dados = { titulo: item.name.slice(0, 200), concluido: item.state === 'complete', grupoTrello: item.grupo };
      await tx.quadroChecklist.upsert({ where: { origemTrello: item.id },
        create: { ...dados, origemTrello: item.id, cartaoId: local.id }, update: dados });
    }
    const arquivos = anexos.filter(a => a.isUpload);
    await tx.quadroAnexo.deleteMany({ where: { cartaoId: local.id, origemTrello: { not: null, notIn: arquivos.map(a => a.id) } } });
    for (const anexo of arquivos) {
      const dados = { nome: anexo.name.slice(0, 240), mime: (anexo.mimeType ?? 'application/octet-stream').slice(0, 100), bytes: anexo.bytes ?? 0 };
      await tx.quadroAnexo.upsert({ where: { origemTrello: anexo.id },
        create: { ...dados, origemTrello: anexo.id, cartaoId: local.id, criadoEm: new Date(anexo.date) }, update: dados });
    }
    return local.id;
  }, { timeout: 30_000 });
}

export async function registrarVendaNoQuadroTrello(codigo: string) {
  if (!quadroTrelloAtivo()) return;
  invalidarQuadroTrello();
  await atualizarDetalhesQuadroTrello(codigo);
}

export function invalidarQuadroTrello() {
  consultaAtual = undefined;
}

export async function salvarColunaTrello(nome: string, id?: string, antes?: string) {
  const config = configQuadro();
  const quadro = await quadroTrello(config);
  if (id) {
    const coluna = await trello<Lista & { idBoard: string }>(config, `/lists/${id}?fields=idBoard`);
    if (coluna.idBoard !== quadro) throw new Error('Coluna fora do quadro de pedidos.');
    await trello(config, `/lists/${id}`, { name: nome }, 'PUT');
  } else {
    const listas = await trello<Lista[]>(config, `/boards/${quadro}/lists?filter=open&fields=name,pos`);
    listas.sort((a, b) => a.pos - b.pos);
    const posicao = antes ? listas.findIndex(c => c.id === antes) : -1;
    const pos = posicao < 0 ? 'bottom' : posicao === 0 ? 'top' : (listas[posicao - 1].pos + listas[posicao].pos) / 2;
    await trello(config, `/boards/${quadro}/lists`, { name: nome, pos });
  }
  invalidarQuadroTrello();
  await atualizarQuadroDoMes();
}

export async function reordenarColunaTrello(id: string, antes?: string) {
  const config = configQuadro();
  const quadro = await quadroTrello(config);
  const listas = await trello<Lista[]>(config, `/boards/${quadro}/lists?filter=open&fields=pos`);
  if (!listas.some(lista => lista.id === id)) throw new Error('Coluna indisponível.');
  const demais = listas.filter(lista => lista.id !== id).sort((a, b) => a.pos - b.pos);
  const indice = antes ? demais.findIndex(lista => lista.id === antes) : demais.length;
  if (indice < 0) throw new Error('A coluna de destino mudou. Tente novamente.');
  const pos = indice === 0 ? 'top' : indice === demais.length ? 'bottom' : (demais[indice - 1].pos + demais[indice].pos) / 2;
  await trello(config, `/lists/${id}`, { pos }, 'PUT');
  invalidarQuadroTrello();
  await atualizarQuadroDoMes();
}

export async function criarCartaoNoQuadroTrello(colunaId: string, titulo: string) {
  const config = configQuadro();
  const quadro = await quadroTrello(config);
  const coluna = await trello<Lista & { idBoard: string }>(config, `/lists/${colunaId}?fields=idBoard,closed`);
  if (coluna.idBoard !== quadro || coluna.closed) throw new Error('Coluna indisponível.');
  const cartao = await trello<Cartao>(config, '/cards', { idList: colunaId, name: titulo });
  invalidarQuadroTrello();
  return atualizarDetalhesQuadroTrello(cartao.id);
}

export async function salvarTextoTrello(codigo: string, tipo: 'titulo' | 'descricao', anterior: string, texto: string) {
  const { config, cartao } = await buscarCartaoQuadroTrello(codigo);
  if (cartao.closed) throw new Error('Reabra o cartão para editar.');
  const campo = tipo === 'titulo' ? 'name' : 'desc';
  const atual = cartao[campo] ?? '';
  const linhas = texto.split(/\r?\n/);
  const enviado = campo === 'desc'
    ? [texto, ...atual.split(/\r?\n/).filter(linha => /^Referência GYN [a-z\d-]+$/i.test(linha) && !linhas.includes(linha))].join('\n')
    : texto;
  if (atual !== anterior && atual !== enviado) throw new Error('O texto mudou no Trello. Atualize o cartão antes de salvar.');
  if (enviado.length > 16000) throw new Error('Encurte a descrição para preservar a referência do pedido.');
  const atualizado = atual === enviado ? cartao : await trello<Cartao>(config, `/cards/${cartao.id}`, { [campo]: enviado }, 'PUT');
  const confirmado = atualizado[campo];
  if (typeof confirmado !== 'string') throw new Error('O Trello não confirmou o texto do cartão.');
  await prisma.$transaction([
    prisma.quadroCartao.update({ where: { origemTrello: cartao.id }, data: { [tipo]: confirmado } }),
    prisma.pedidoCliente.updateMany({ where: { cartao: cartao.shortLink }, data: tipo === 'titulo'
      ? { titulo: confirmado }
      : { resumo: confirmado.split(/\r?\n/).find(linha => linha.trim() && !/^(?:Nome:|N[uú]mero:|Referência GYN )/i.test(linha))?.slice(0, 240) ?? null } }),
  ]);
  invalidarQuadroTrello();
  return confirmado;
}

type Mudanca =
  | { tipo: 'mover'; colunaId: string }
  | { tipo: 'moverEspelho'; id: string; colunaId: string }
  | { tipo: 'arquivar' | 'reabrir' }
  | { tipo: 'entrega'; data: Date | null }
  | { tipo: 'comentar'; texto: string; autor: string }
  | { tipo: 'checklist'; titulo: string }
  | { tipo: 'marcar'; id: string; grupo: string; concluido: boolean }
  | { tipo: 'removerItem'; id: string; grupo: string }
  | { tipo: 'etiqueta'; id: string; marcada: boolean }
  | { tipo: 'criarEtiqueta'; nome: string; cor: string }
  | { tipo: 'removerEspelho'; id: string };

export async function alterarCartaoNoQuadroTrello(codigo: string, mudanca: Mudanca) {
  const { config, quadro, cartao } = await buscarCartaoQuadroTrello(codigo);
  if (cartao.closed && mudanca.tipo !== 'reabrir') throw new Error('Reabra o cartão para editar.');
  const base = `/cards/${cartao.id}`;
  switch (mudanca.tipo) {
    case 'entrega': {
      const atualizado = await trello<Cartao>(config, base, { due: mudanca.data?.toISOString() ?? null }, 'PUT');
      const entregaEm = atualizado.due ? new Date(atualizado.due) : null;
      invalidarQuadroTrello();
      await prisma.quadroCartao.update({ where: { origemTrello: cartao.id }, data: { entregaEm } });
      if ((entregaEm?.getTime() ?? null) !== (mudanca.data?.getTime() ?? null)) throw new Error('O Trello não confirmou a data de entrega selecionada.');
      return;
    }
    case 'mover':
    case 'moverEspelho': {
      const destino = await trello<Lista & { idBoard: string }>(config, `/lists/${mudanca.colunaId}?fields=closed,idBoard`);
      if (destino.closed || destino.idBoard !== quadro) throw new Error('Coluna indisponível.');
      if (mudanca.tipo === 'moverEspelho') {
        const espelho = await trello<Cartao>(config, `/cards/${mudanca.id}?fields=idBoard,mirrorSourceId,closed`);
        if (espelho.closed || espelho.idBoard !== quadro || espelho.mirrorSourceId !== cartao.id) throw new Error('Espelho indisponível.');
        await trello(config, `/cards/${mudanca.id}`, { idList: mudanca.colunaId }, 'PUT');
      } else await trello(config, base, { idList: mudanca.colunaId }, 'PUT');
      break;
    }
    case 'arquivar':
    case 'reabrir':
      await trello(config, base, { closed: mudanca.tipo === 'arquivar' }, 'PUT');
      break;
    case 'comentar':
      await trello(config, base + '/actions/comments', {
        text: `[GYN: ${mudanca.autor.replace(/[\]\r\n]/g, '').slice(0, 120)}]\n${mudanca.texto}`,
      });
      break;
    case 'checklist': {
      const grupos = await trello<{ id: string; name: string }[]>(config, base + '/checklists');
      const grupo = grupos.find(g => g.name === 'Checklist') ?? grupos[0]
        ?? await trello<{ id: string }>(config, base + '/checklists', { name: 'Checklist' });
      await trello(config, `/checklists/${grupo.id}/checkItems`, { name: mudanca.titulo });
      break;
    }
    case 'marcar':
      await trello(config, `${base}/checkItem/${mudanca.id}`, { state: mudanca.concluido ? 'complete' : 'incomplete' }, 'PUT');
      break;
    case 'removerItem':
      await trello(config, `${base}/checklist/${mudanca.grupo}/checkItem/${mudanca.id}`, undefined, 'DELETE');
      break;
    case 'etiqueta':
      if (mudanca.marcada && !cartao.labels.some(e => e.id === mudanca.id)) {
        await trello(config, `${base}/idLabels?${new URLSearchParams({ value: mudanca.id })}`, undefined, 'POST');
      } else if (!mudanca.marcada && cartao.labels.some(e => e.id === mudanca.id)) {
        await trello(config, `${base}/idLabels/${mudanca.id}`, undefined, 'DELETE');
      }
      break;
    case 'criarEtiqueta': {
      const etiquetas = await trello<Etiqueta[]>(config, `/boards/${quadro}/labels?fields=name,color&limit=1000`);
      const existente = etiquetas.find(e => chaveEtiqueta(e.name ?? '') === chaveEtiqueta(mudanca.nome));
      if (existente) {
        if (!cartao.labels.some(e => e.id === existente.id)) {
          await trello(config, `${base}/idLabels?${new URLSearchParams({ value: existente.id })}`, undefined, 'POST');
        }
      } else await trello(config, base + '/labels', { name: mudanca.nome, color: mudanca.cor === 'gray' ? 'black' : mudanca.cor });
      break;
    }
    case 'removerEspelho':
      await arquivarEspelhoTrello(cartao.id, mudanca.id);
      await prisma.quadroEspelho.deleteMany({ where: { origemTrello: mudanca.id } });
      break;
  }
  invalidarQuadroTrello();
  await atualizarDetalhesQuadroTrello(cartao.id);
}
