'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Paperclip } from 'lucide-react';
import { LIMITE_ANEXO_QUADRO } from '@/lib/quadro';

export default function EnviarAnexo({ cartao }: { cartao: string }) {
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const form = evento.currentTarget;
    const dados = new FormData(form);
    const arquivo = dados.get('arquivo');
    if (!(arquivo instanceof File) || !arquivo.size || arquivo.size > LIMITE_ANEXO_QUADRO) {
      setErro('Selecione um arquivo de até 10 MB.');
      return;
    }
    setEnviando(true);
    setErro('');
    try {
      const resposta = await fetch('/api/quadro/anexos', { method: 'POST', body: dados });
      if (!resposta.ok) {
        const resultado = await resposta.json().catch(() => null);
        throw new Error(resultado?.erro ?? 'Não foi possível anexar o arquivo.');
      }
      form.reset();
      router.refresh();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível anexar o arquivo.');
    } finally {
      setEnviando(false);
    }
  }

  return <form onSubmit={enviar} className="space-y-2">
    <input type="hidden" name="cartao" value={cartao} />
    <div className="flex flex-wrap items-center gap-2">
      <input type="file" name="arquivo" required aria-label="Arquivo para anexar" className="max-w-full text-sm file:mr-2 file:rounded-lg file:border file:border-line file:bg-surface-muted file:px-3 file:py-2 file:text-foreground" />
      <button disabled={enviando} type="submit" className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm font-semibold disabled:opacity-50">
        <Paperclip size={15} aria-hidden="true" />{enviando ? 'Enviando…' : 'Anexar'}
      </button>
    </div>
    <p className="text-xs text-muted">Até 10 MB por arquivo.</p>
    {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
  </form>;
}
