import { PERFIS_ATENDIMENTO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';

export async function listarOperadoresAtendimento() {
  const usuarios = await prisma.user.findMany({
    where: { role: { in: [...PERFIS_ATENDIMENTO] } },
    select: { id: true, role: true, apelido: true, email: true, colaborador: { select: { nome: true } } },
  });
  return usuarios.map(u => ({ id: u.id, nome: u.colaborador?.nome || u.apelido || (u.role === 'RECEPCAO' ? 'Recepção' : u.email) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
