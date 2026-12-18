import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { exigirUsuario } from '@/lib/autorizacao';
import { prisma } from '@/lib/prisma';
import PainelRegrasAutomaticas from './PainelRegrasAutomaticas';

export const metadata = { title: 'Mensagens automáticas' };

export default async function MensagensAutomaticas() {
  await exigirUsuario(['ADMIN']);
  const regras = await prisma.regraRespostaAutomatica.findMany({
    orderBy: [{ prioridade: 'desc' }, { nome: 'asc' }],
    select: { id: true, nome: true, texto: true, ativa: true, dias: true, horarioInicio: true, horarioFim: true,
      dataInicio: true, dataFim: true, prioridade: true, intervaloHoras: true },
  });
  return <main className="min-h-screen px-4 py-6 sm:px-8">
    <div className="mx-auto max-w-5xl space-y-5">
      <Link href="/atendimento" className="inline-flex items-center gap-2 text-sm text-muted hover:text-foreground"><ArrowLeft size={16} /> Voltar ao atendimento</Link>
      <PainelRegrasAutomaticas regras={regras} />
    </div>
  </main>;
}
