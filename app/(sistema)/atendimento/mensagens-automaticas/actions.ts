'use server';

import { revalidatePath } from 'next/cache';
import { exigirUsuario } from '@/lib/autorizacao';
import { prisma } from '@/lib/prisma';

const rota = '/atendimento/mensagens-automaticas';
const horaValida = (hora: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hora);
const dataValida = (data: string) => !data || /^\d{4}-\d{2}-\d{2}$/.test(data) && data >= '0001-01-01'
  && new Date(data).toJSON()?.slice(0, 10) === data;

export async function salvarRegraAutomatica(id: string | null, form: FormData) {
  const usuario = await exigirUsuario(['ADMIN']);
  const nome = String(form.get('nome') ?? '').trim();
  const texto = String(form.get('texto') ?? '').trim();
  const dias = [...new Set(form.getAll('dia').map(Number))];
  const horarioInicio = String(form.get('horarioInicio') ?? '');
  const horarioFim = String(form.get('horarioFim') ?? '');
  const dataInicio = String(form.get('dataInicio') ?? '');
  const dataFim = String(form.get('dataFim') ?? '');
  const prioridade = Number(form.get('prioridade'));
  const intervaloHoras = Number(form.get('intervaloHoras'));
  if (!nome || nome.length > 100 || !texto || texto.length > 4000 || !dias.length
    || dias.some(dia => !Number.isInteger(dia) || dia < 0 || dia > 6)
    || !horaValida(horarioInicio) || !horaValida(horarioFim)
    || !dataValida(dataInicio) || !dataValida(dataFim) || (dataInicio && dataFim && dataInicio > dataFim)
    || !Number.isInteger(prioridade) || prioridade < 0 || prioridade > 100
    || !Number.isInteger(intervaloHoras) || intervaloHoras < 1 || intervaloHoras > 168) return { erro: 'Confira os campos da mensagem, datas e horários.' };
  try {
    const dados = { nome, texto, dias, horarioInicio, horarioFim, dataInicio: dataInicio || null, dataFim: dataFim || null,
      prioridade, intervaloHoras, ativa: form.get('ativa') === 'on', usuarioId: usuario.id };
    if (id) await prisma.$transaction(async tx => {
      await tx.regraRespostaAutomatica.update({ where: { id }, data: dados });
      await tx.mensagemWhatsApp.updateMany({ where: { regraAutomaticaId: id, status: 'PENDENTE' },
        data: { status: 'FALHOU', erro: 'Resposta automática cancelada após a alteração da regra.' } });
    });
    else await prisma.regraRespostaAutomatica.create({ data: dados });
    revalidatePath(rota);
    return { erro: '' };
  } catch { return { erro: 'Não foi possível salvar a regra.' }; }
}

export async function ativarRegraAutomatica(id: string, ativa: boolean) {
  const usuario = await exigirUsuario(['ADMIN']);
  if (typeof id !== 'string' || !id || typeof ativa !== 'boolean') return { erro: 'Regra inválida.' };
  try {
    await prisma.$transaction(async tx => {
      await tx.regraRespostaAutomatica.update({ where: { id }, data: { ativa, usuarioId: usuario.id } });
      if (!ativa) await tx.mensagemWhatsApp.updateMany({ where: { regraAutomaticaId: id, status: 'PENDENTE' },
        data: { status: 'FALHOU', erro: 'Resposta automática cancelada ao desativar a regra.' } });
    });
    revalidatePath(rota);
    return { erro: '' };
  } catch { return { erro: 'Não foi possível atualizar a regra.' }; }
}
