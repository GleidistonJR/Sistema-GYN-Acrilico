import 'server-only';
import { prisma } from '@/lib/prisma';
import type { ResponsavelQuadro } from '@/lib/quadro';
import { urlFotoColaborador } from '@/lib/fotoColaborador';

const perfilEquipe = ['ADMIN', 'USER'];
const campos = { id: true, apelido: true, colaborador: { select: { id: true, nome: true, foto: { select: { atualizadoEm: true } } } } } as const;
type Pessoa = { id: string; apelido: string | null; colaborador: { id: number; nome: string; foto: { atualizadoEm: Date } | null } | null };

function responsavel(pessoa: Pessoa) {
  const colaborador = pessoa.colaborador;
  return { id: `sistema:${pessoa.id}`, nome: colaborador?.nome ?? pessoa.apelido ?? 'Vendedor', apelido: pessoa.apelido,
    fotoUrl: colaborador?.foto ? urlFotoColaborador(colaborador.id, colaborador.foto.atualizadoEm) : undefined };
}

export async function listarVendedoresQuadro() {
  const equipe = await prisma.user.findMany({
    where: { role: { in: perfilEquipe }, colaborador: { inativadoEm: null } }, select: campos,
  });
  return equipe.map(responsavel).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

export async function responsaveisSistemaQuadro(ids: string[]) {
  const pessoas = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: campos }) : [];
  return pessoas.map(responsavel).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

const normalizar = (nome: string) => nome.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').match(/[\p{L}\d]+/gu)?.join(' ') ?? '';

export function membroDoVendedor(vendedor: ResponsavelQuadro & { apelido?: string | null }, membros: ResponsavelQuadro[]) {
  const nomes = [vendedor.nome, vendedor.apelido].flatMap(nome => nome ? [normalizar(nome)] : []);
  const exatos = membros.filter(membro => nomes.includes(normalizar(membro.nome)));
  if (exatos.length) return exatos.length === 1 ? exatos[0] : undefined;
  const aproximados = membros.filter(membro => {
    const partes = normalizar(membro.nome).split(' ');
    return partes.length >= 2 && nomes.some(nome => {
      const palavras = nome.split(' ');
      return palavras.length >= 2 && partes[0] === palavras[0]
        && (partes.every(parte => palavras.includes(parte)) || palavras.every(parte => partes.includes(parte)));
    });
  });
  return aproximados.length === 1 ? aproximados[0] : undefined;
}

export function responsaveisVisiveisQuadro(cartao: { responsaveisSistema: string[]; responsavelIds: string[]; responsaveisTrello: string[] },
  vendedores: Awaited<ReturnType<typeof responsaveisSistemaQuadro>>, equipe: Awaited<ReturnType<typeof listarVendedoresQuadro>> = []): ResponsavelQuadro[] {
  const ids = new Set(cartao.responsaveisSistema.map(id => `sistema:${id}`));
  const locais = vendedores.filter(vendedor => ids.has(vendedor.id));
  const remotos = cartao.responsaveisTrello.map((nome, i) => ({ id: cartao.responsavelIds[i] ?? `cache-${i}`, nome }));
  const duplicados = new Set(locais.flatMap(local => membroDoVendedor(local, remotos)?.id ?? []));
  const correspondencias = equipe.map(pessoa => ({ pessoa, membro: membroDoVendedor(pessoa, remotos)?.id }));
  return [...locais, ...remotos.filter(remoto => !duplicados.has(remoto.id)).map(remoto => {
    const candidatos = correspondencias.filter(({ membro }) => membro === remoto.id);
    return { ...remoto, fotoUrl: candidatos.length === 1 ? candidatos[0].pessoa.fotoUrl : undefined };
  })];
}
