import type { Metadata, Viewport } from 'next';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_ATENDIMENTO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { listarOperadoresAtendimento } from '@/lib/atendimento/operadores';
import PainelAtendimento from './PainelAtendimento';
import { apelidoEfetivo } from '@/lib/whatsapp/assinatura.mjs';

export const metadata: Metadata = { title: 'Atendimento' };
export const viewport: Viewport = { interactiveWidget: 'resizes-content' };

export default async function Atendimento({ searchParams }: {
  searchParams: Promise<{ fila?: string; cliente?: string; carteira?: string | string[]; etiqueta?: string | string[]; responsavel?: string; modo?: string }>;
}) {
  const usuario = await exigirUsuario(PERFIS_ATENDIMENTO);
  const params = await searchParams;
  const fila = params.fila === 'todos' || params.fila === 'fila' || (!params.fila && usuario.role === 'RECEPCAO')
    ? 'todos' : 'meus';
  const [etiquetas, operadores] = await Promise.all([
    prisma.etiqueta.findMany({ orderBy: { nome: 'asc' } }),
    listarOperadoresAtendimento(),
  ]);
  const responsaveis = operadores.filter(operador => operador.id !== usuario.id);
  const responsavelInicial = responsaveis.find(operador => operador.id === params.responsavel)?.id;
  const carteirasIniciais = [params.carteira ?? responsavelInicial ?? fila].flat()
    .filter(id => id === 'meus' || id === 'todos' || responsaveis.some(pessoa => pessoa.id === id));
  const etiquetasSelecionadas = [params.etiqueta ?? ''].flat()
    .filter(id => etiquetas.some(etiqueta => etiqueta.id === id));
  return <PainelAtendimento usuario={{ id: usuario.id, role: usuario.role, apelido: apelidoEfetivo(usuario) }} etiquetas={etiquetas} responsaveis={responsaveis} carteirasIniciais={carteirasIniciais} clienteInicial={params.cliente?.slice(0, 100)} etiquetasSelecionadas={etiquetasSelecionadas} modoInicial={params.modo === 'cruzar' ? 'cruzar' : 'somar'} />;
}
