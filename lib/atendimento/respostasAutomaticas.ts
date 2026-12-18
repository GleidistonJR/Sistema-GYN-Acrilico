import { prisma } from '../prisma';
import type { RegraRespostaAutomatica } from '@prisma/client';
import { horarioDaResposta } from './agendaResposta';

const intervalo = 5_000;
const tipos = ['chat', 'image', 'video', 'audio', 'ptt', 'document', 'sticker', 'location', 'vcard', 'multi_vcard'];

export async function processarRespostasAutomaticas() {
  const momento = new Date();
  const limite = new Date(momento.getTime() - 120_000);
  const regras = (await prisma.regraRespostaAutomatica.findMany({
    where: { ativa: true }, orderBy: [{ prioridade: 'desc' }, { atualizadoEm: 'desc' }, { id: 'asc' }],
  })).filter(regra => horarioDaResposta(regra, momento));
  if (!regras.length) return 0;
  const estado = await prisma.estadoServicoWhatsApp.findFirst({
    where: { id: 'empresa', status: 'conectado', atualizadoEm: { gt: new Date(momento.getTime() - 90_000) } },
    select: { numero: true },
  });
  if (!estado?.numero) return 0;
  const conta = estado.numero;
  const administradores = new Set((await prisma.user.findMany({
    where: { role: 'ADMIN', id: { in: regras.map(regra => regra.usuarioId) }, colaborador: { inativadoEm: null } }, select: { id: true },
  })).map(usuario => usuario.id));
  const mensagens = await prisma.mensagemWhatsApp.findMany({
    where: { conta, direcao: 'ENTRADA', status: 'RECEBIDA', externaId: { not: null }, tipo: { in: tipos },
      respostaAutomaticaProcessadaEm: null, enviadoEm: { gte: limite, lte: momento }, createdAt: { gte: limite } },
    orderBy: [{ enviadoEm: 'asc' }, { id: 'asc' }], take: 30,
    select: { id: true, clienteId: true, enviadoEm: true },
  });
  let total = 0;
  for (const mensagem of mensagens) {
    const escolhida = regras.find(regra => administradores.has(regra.usuarioId) && regra.atualizadoEm <= mensagem.enviadoEm
      && horarioDaResposta(regra, mensagem.enviadoEm));
    const enviada = await prisma.$transaction(async tx => {
      const [regra] = escolhida ? await tx.$queryRaw<RegraRespostaAutomatica[]>`
        SELECT * FROM "RegraRespostaAutomatica" WHERE id = ${escolhida.id} FOR SHARE
      ` : [];
      const [cliente] = await tx.$queryRaw<{ id: string; conversaExcluidaEm: Date | null; respostasAutomaticasAtivas: boolean; respostasAutomaticasAlteradasEm: Date | null }[]>`
        SELECT id, "conversaExcluidaEm", "respostasAutomaticasAtivas", "respostasAutomaticasAlteradasEm" FROM "Cliente" WHERE id = ${mensagem.clienteId} FOR UPDATE
      `;
      if (!cliente) return false;
      const atual = await tx.mensagemWhatsApp.updateMany({
        where: { id: mensagem.id, respostaAutomaticaProcessadaEm: null, status: 'RECEBIDA' },
        data: { respostaAutomaticaProcessadaEm: momento },
      });
      if (!atual.count || (cliente.conversaExcluidaEm && mensagem.enviadoEm <= cliente.conversaExcluidaEm)) return false;
      if (!cliente.respostasAutomaticasAtivas || (cliente.respostasAutomaticasAlteradasEm && mensagem.enviadoEm <= cliente.respostasAutomaticasAlteradasEm)) return false;
      if (!escolhida || !regra?.ativa || regra.atualizadoEm.getTime() !== escolhida.atualizadoEm.getTime()) return false;
      if (await tx.mensagemWhatsApp.findFirst({
        where: { conta, clienteId: cliente.id, direcao: 'SAIDA', status: { notIn: ['APAGADA', 'FALHOU'] },
          enviadoEm: { gte: new Date(momento.getTime() - regra.intervaloHoras * 3_600_000) }, OR: [
          { regraAutomaticaId: null, enviadoEm: { gte: mensagem.enviadoEm } },
          { regraAutomaticaId: regra.id },
          { regraAutomaticaId: { not: null }, enviadoEm: { gte: new Date(momento.getTime() - 300_000) } },
        ] }, select: { id: true },
      })) return false;
      await tx.mensagemWhatsApp.create({ data: {
        clienteId: cliente.id, conta, autorId: regra.usuarioId, regraAutomaticaId: regra.id,
        texto: regra.texto, direcao: 'SAIDA', tipo: 'chat', status: 'PENDENTE', enviadoEm: momento,
      } });
      await tx.cliente.updateMany({ where: { id: cliente.id, OR: [{ ultimaMensagemEm: null }, { ultimaMensagemEm: { lt: momento } }] },
        data: { ultimaMensagemEm: momento } });
      return true;
    }, { timeout: 8_000 });
    if (enviada) total++;
  }
  return total;
}

export function iniciarRespostasAutomaticas() {
  let rodando = false;
  async function executar() {
    if (rodando) return;
    rodando = true;
    try {
      await processarRespostasAutomaticas();
    } catch (erro) {
      console.error('Falha ao processar respostas automáticas.', erro instanceof Error ? erro.name : 'Erro');
    } finally { rodando = false; }
  }
  setInterval(() => void executar(), intervalo).unref();
}
