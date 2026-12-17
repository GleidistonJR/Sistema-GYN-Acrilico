import 'server-only';
import { prisma } from '@/lib/prisma';
import { chaveCartaoLocal } from '@/lib/chaveCartao';

export async function versaoCartaoQuadro(id: string) {
  const [registro] = await prisma.$queryRaw<{ versao: string }[]>`
    SELECT md5(jsonb_build_array(
      q.xmin::text, coluna.nome,
      (SELECT jsonb_agg(jsonb_build_array(p.id, p.xmin::text) ORDER BY p.ordem)
        FROM "QuadroParcela" p WHERE p."cartaoId" = q.id),
      (SELECT jsonb_agg(jsonb_build_array(c.id, c.xmin::text) ORDER BY c.id)
        FROM "QuadroComentario" c WHERE c."cartaoId" = q.id),
      (SELECT jsonb_agg(jsonb_build_array(c.id, c.xmin::text) ORDER BY c.id)
        FROM "QuadroChecklist" c WHERE c."cartaoId" = q.id AND c."removidoEm" IS NULL),
      (SELECT jsonb_agg(jsonb_build_array(a.id, a.xmin::text) ORDER BY a.id)
        FROM "QuadroAnexo" a WHERE a."cartaoId" = q.id),
      (SELECT jsonb_agg(jsonb_build_array(e."colunaId", l.nome) ORDER BY e."colunaId")
        FROM "QuadroEspelho" e JOIN "QuadroColuna" l ON l.id = e."colunaId" WHERE e."cartaoId" = q.id),
      (SELECT jsonb_agg(jsonb_build_array(e.id, e.xmin::text) ORDER BY e.id)
        FROM "_QuadroCartaoToQuadroEtiqueta" rel JOIN "QuadroEtiqueta" e ON e.id = rel."B" WHERE rel."A" = q.id),
      pedido.telefone, pedido."contatosGerenciados",
      (SELECT jsonb_agg(jsonb_build_array(c.id, c.nome, c.telefone) ORDER BY c.id)
        FROM "PedidoClienteVinculo" v JOIN "Cliente" c ON c.id = v."clienteId"
        WHERE v.cartao = pedido.cartao AND (c."conversaExcluidaEm" IS NULL OR c."ultimaMensagemEm" IS NOT NULL))
    )::text) AS versao
    FROM "QuadroCartao" q
    JOIN "QuadroColuna" coluna ON coluna.id = q."colunaId"
    LEFT JOIN "PedidoCliente" pedido ON pedido.cartao = COALESCE(q."atalhoTrello", ${chaveCartaoLocal(id)})
    WHERE q.id = ${id}::uuid AND q."excluidoEm" IS NULL
  `;
  return registro?.versao ?? null;
}
