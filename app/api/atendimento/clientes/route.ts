import { permite, PERFIS_ATENDIMENTO } from '@/lib/permissoes';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { obterUsuarioSessao } from '@/lib/sessao';
import { mesmaOrigem, privado } from '@/lib/whatsapp/acesso';

export async function GET(request: Request) {
  const usuario = await obterUsuarioSessao();
  if (!usuario || !permite(PERFIS_ATENDIMENTO, usuario.role)) return Response.json({ erro: 'Acesso não autorizado.' }, { status: 401, headers: privado });
  const params = new URL(request.url).searchParams;
  const busca = (params.get('busca') || '').slice(0, 120);
  const etiqueta = (params.get('etiqueta') || '').slice(0, 100);
  const pagina = Math.max(1, Math.min(10000, Math.floor(Number(params.get('pagina')) || 1)));
  const fila = params.get('fila') || 'meus';
  const responsavel = fila === 'todos' ? (params.get('responsavel') || '').slice(0, 100) : '';
  const cumulativo = params.has('carteira');
  const carteiras = params.getAll('carteira').filter(id => id && id.length <= 100);
  const etiquetasSelecionadas = params.getAll('etiqueta').filter(id => id && id.length <= 100);
  const exibirFixadosSempre = params.get('fixados') === '1';
  const ordenarFixadosNaCarteira = !exibirFixadosSempre
    && (cumulativo ? carteiras.length === 1 && carteiras[0] === 'meus' : fila === 'meus');
  const posicao = Prisma.sql`array_position((SELECT "clientesFixados" FROM "User" WHERE id = ${usuario.id}), c.id)`;
  const scopeLegado = fila === 'fila' ? Prisma.sql`c."responsavelId" IS NULL`
    : responsavel ? Prisma.sql`c."responsavelId" = ${responsavel}`
    : fila === 'todos' ? Prisma.sql`TRUE` : Prisma.sql`c."responsavelId" = ${usuario.id}`;
  const pattern = '%' + busca.replace(/[\\%_]/g, '\\$&') + '%';
  const telefoneBusca = /^[\d\s+().-]+$/.test(busca) ? busca.replace(/\D/g, '') : '';
  const search = busca ? Prisma.sql`AND (c.nome ILIKE ${pattern} OR c.telefone LIKE ${telefoneBusca ? '%' + telefoneBusca + '%' : pattern})` : Prisma.empty;
  const tag = etiqueta ? Prisma.sql`AND EXISTS (SELECT 1 FROM "ClienteEtiqueta" e WHERE e."clienteId" = c.id AND e."etiquetaId" = ${etiqueta})` : Prisma.empty;
  const responsaveis = carteiras.map(id => id === 'meus' ? usuario.id : id);
  const origens = [];
  if (responsaveis.length) origens.push(Prisma.sql`c."responsavelId" IN (${Prisma.join(responsaveis)})`);
  if (etiquetasSelecionadas.length) origens.push(Prisma.sql`EXISTS (
    SELECT 1 FROM "ClienteEtiqueta" e WHERE e."clienteId" = c.id AND e."etiquetaId" IN (${Prisma.join(etiquetasSelecionadas)})
  )`);
  const scope = !cumulativo ? Prisma.sql`${scopeLegado} ${tag}`
    : carteiras.includes('todos') ? Prisma.sql`TRUE`
    : origens.length ? Prisma.sql`(${Prisma.join(origens, ' OR ')})` : Prisma.sql`FALSE`;
  const visivel = Prisma.sql`(c."conversaExcluidaEm" IS NULL OR c."ultimaMensagemEm" IS NOT NULL)`;
  const [clientes, etiquetas] = await Promise.all([
    prisma.$queryRaw<Array<{ id: string; nome: string; telefone: string | null; responsavelId: string | null; naoLida: boolean; responsavelNome: string | null; fixado: boolean }>>(Prisma.sql`
    WITH fixados AS (
      ${exibirFixadosSempre ? Prisma.sql`
        SELECT c.id, ${posicao} AS ordem
        FROM "Cliente" c
        WHERE ${visivel} AND c.id IN (
          SELECT unnest("clientesFixados") FROM "User" WHERE id = ${usuario.id}
        )
      ` : Prisma.sql`SELECT NULL::text AS id, NULL::int AS ordem WHERE FALSE`}
    ), pagina AS (
      SELECT c.id, ${ordenarFixadosNaCarteira ? posicao : Prisma.sql`NULL::int`} AS ordem
      FROM "Cliente" c
      WHERE ${visivel} AND ${scope} ${search}
        AND NOT EXISTS (SELECT 1 FROM fixados f WHERE f.id = c.id)
      ORDER BY ordem ASC NULLS LAST, c."ultimaMensagemEm" DESC NULLS LAST, c.nome, c.id
      LIMIT 51 OFFSET ${(pagina - 1) * 50}
    ), lista AS (
      SELECT id, ordem FROM fixados
      UNION ALL
      SELECT id, ordem FROM pagina
    )
    SELECT c.id, c.nome, c.telefone, c."responsavelId",
      lista.ordem IS NOT NULL AS fixado,
      COALESCE(NULLIF(u.apelido, ''), co.nome, CASE WHEN u.role = 'RECEPCAO' THEN 'Recepção' END, u.email) AS "responsavelNome",
      (c."versaoEntrada" > GREATEST(COALESCE(l.versao, 0), c."versaoEntradaExcluida")) AS "naoLida"
    FROM lista JOIN "Cliente" c ON c.id = lista.id
    LEFT JOIN "LeituraConversa" l ON l."clienteId" = c.id AND l."userId" = ${usuario.id}
    LEFT JOIN "User" u ON u.id = c."responsavelId"
    LEFT JOIN "Colaborador" co ON co."userId" = u.id
    ORDER BY lista.ordem ASC NULLS LAST, c."ultimaMensagemEm" DESC NULLS LAST, c.nome, c.id
    `),
    prisma.etiqueta.findMany({ orderBy: { nome: 'asc' }, select: { id: true, nome: true } }),
  ]);
  const quantidadeFixados = exibirFixadosSempre ? clientes.filter(cliente => cliente.fixado).length : 0;
  const limite = quantidadeFixados + 50;
  return Response.json({ clientes: clientes.slice(0, limite), temMais: clientes.length > limite, etiquetas }, { headers: privado });
}

export async function PATCH(request: Request) {
  const usuario = await obterUsuarioSessao();
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: privado });
  if (!usuario || !permite(PERFIS_ATENDIMENTO, usuario.role) || !mesmaOrigem(request)) {
    return json({ erro: 'Acesso não autorizado.' }, 403);
  }
  const dados = await request.json().catch(() => null);
  const { id, acao, alvo } = dados ?? {};
  const valido = (valor: unknown): valor is string => typeof valor === 'string' && valor.length > 0 && valor.length <= 100;
  if (!valido(id) || !['fixar', 'desafixar', 'antes', 'depois'].includes(acao)
    || ((acao === 'antes' || acao === 'depois') && (!valido(alvo) || alvo === id))) {
    return json({ erro: 'Posição inválida.' }, 400);
  }

  const salvo = await prisma.$transaction(async tx => {
    const [operador] = await tx.$queryRaw<Array<{ clientesFixados: string[] }>>`
      SELECT "clientesFixados" FROM "User" WHERE id = ${usuario.id} FOR UPDATE`;
    if (!operador) return false;
    if (acao !== 'desafixar') {
      const ids = acao === 'antes' || acao === 'depois' ? [id, alvo] : [id];
      const total = await tx.cliente.count({
        where: { id: { in: ids }, OR: [{ conversaExcluidaEm: null }, { ultimaMensagemEm: { not: null } }] },
      });
      if (total !== ids.length) return false;
    }
    const fixados = operador.clientesFixados.filter(clienteId => clienteId !== id);
    if (acao === 'fixar') fixados.unshift(id);
    if (acao === 'antes' || acao === 'depois') {
      const indice = fixados.indexOf(alvo);
      fixados.splice(indice < 0 ? fixados.length : indice + Number(acao === 'depois'), 0, id);
    }
    await tx.user.update({ where: { id: usuario.id }, data: { clientesFixados: fixados } });
    return true;
  });
  return salvo ? json({ ok: true }) : json({ erro: 'Conversa indisponível.' }, 404);
}
