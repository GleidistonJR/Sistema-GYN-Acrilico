'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LIMITE_ANEXO_QUADRO } from '@/lib/quadro';
import { arquivosColados } from '@/lib/arquivosColados';
import { useAcompanharAnexo } from './EdicaoTextoCartao';

export default function EnviarAnexo({ cartao, parcela }: { cartao: string; parcela?: string }) {
  const router = useRouter();
  const acompanharAnexo = useAcompanharAnexo();
  const ocupado = useRef(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const enviarLote = useCallback(async (arquivos: File[]) => {
    ocupado.current = true;
    setEnviando(true);
    setErro('');
    const falhas: string[] = [];
    let enviados = 0;
    try {
      for (const arquivo of arquivos) {
        if (!arquivo.size || arquivo.size > LIMITE_ANEXO_QUADRO) {
          falhas.push(`${arquivo.name} — selecione um arquivo válido de até 10 MB.`);
          continue;
        }
        const dados = new FormData();
        dados.set('cartao', cartao);
        if (parcela) dados.set('parcela', parcela);
        dados.set('arquivo', arquivo);
        try {
          const resposta = await fetch('/api/quadro/anexos', { method: 'POST', body: dados });
          if (!resposta.ok) {
            const resultado = await resposta.json().catch(() => null);
            falhas.push(`${arquivo.name} — ${resultado?.erro ?? 'Não foi possível anexar o arquivo.'}`);
          } else enviados++;
        } catch {
          falhas.push(`${arquivo.name} — envio sem confirmação. Confira a lista de anexos.`);
        }
      }
    } finally {
      if (enviados) router.refresh();
      if (falhas.length) setErro(falhas.join('\n'));
      ocupado.current = false;
      setEnviando(false);
    }
    return falhas.length === 0;
  }, [cartao, parcela, router]);

  const enviar = useCallback((arquivos: File[]) => {
    if (!arquivos.length) return;
    if (ocupado.current) {
      setErro('Aguarde o envio em andamento antes de colar outro arquivo.');
      return;
    }
    acompanharAnexo(enviarLote(arquivos));
  }, [acompanharAnexo, enviarLote]);

  useEffect(() => {
    if (parcela) return;
    function colar(evento: ClipboardEvent) {
      if (evento.defaultPrevented || (evento.target instanceof Element && evento.target.closest('dialog'))) return;
      const arquivos = arquivosColados(evento.clipboardData);
      if (!arquivos.length) return;
      evento.preventDefault();
      enviar(arquivos);
    }
    function receber(evento: MessageEvent) {
      if (window.parent === window || evento.source !== window.parent || evento.origin !== window.location.origin
        || evento.data?.tipo !== 'gyn:colar-anexos' || !Array.isArray(evento.data.arquivos)) return;
      enviar(evento.data.arquivos.filter((arquivo: unknown): arquivo is File => arquivo instanceof File));
    }
    document.addEventListener('paste', colar);
    window.addEventListener('message', receber);
    return () => {
      document.removeEventListener('paste', colar);
      window.removeEventListener('message', receber);
    };
  }, [enviar, parcela]);

  return <div className="space-y-2" aria-busy={enviando} tabIndex={parcela ? 0 : undefined}
    data-colar-comprovante={parcela ? '' : undefined}
    aria-label={parcela ? 'Área para colar comprovante' : undefined}
    onPaste={parcela ? evento => {
      const arquivos = arquivosColados(evento.clipboardData);
      if (!arquivos.length) return;
      evento.preventDefault();
      enviar(arquivos);
    } : undefined}>
    <input type="file" multiple disabled={enviando} aria-label={parcela ? 'Anexar comprovante' : 'Arquivo para anexar'}
      onChange={evento => {
        const arquivos = Array.from(evento.currentTarget.files ?? []);
        evento.currentTarget.value = '';
        enviar(arquivos);
      }} className="max-w-full text-sm file:mr-2 file:rounded-lg file:border file:border-line file:bg-surface-muted file:px-3 file:py-2 file:text-foreground disabled:opacity-50" />
    <p className="text-xs text-muted">Escolha arquivos ou cole com Ctrl+V{parcela && ' nesta área'}. Até 10 MB por arquivo.</p>
    {enviando && <p role="status" className="text-sm text-muted">Anexando arquivos…</p>}
    {erro && <p role="alert" className="whitespace-pre-line text-sm text-danger-ink">{erro}</p>}
  </div>;
}
