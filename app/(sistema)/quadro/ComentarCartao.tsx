'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { FormularioQuadro } from './FormularioQuadro';

function CampoComentario({ texto, digitar }: { texto: string; digitar: (texto: string) => void }) {
  const { pending } = useFormStatus();
  return <textarea name="comentário" aria-label="Novo comentário" placeholder={pending ? 'Enviando…' : 'Escrever comentário'}
    title="Enter envia · Shift + Enter quebra linha" enterKeyHint="send" rows={1} required maxLength={4000} value={texto} readOnly={pending}
    onChange={evento => digitar(evento.currentTarget.value)}
    onKeyDown={evento => {
      if (evento.key !== 'Enter' || evento.shiftKey || evento.nativeEvent.isComposing) return;
      evento.preventDefault();
      if (!pending && texto.trim()) evento.currentTarget.form?.requestSubmit();
    }}
    className={`w-full max-h-40 resize-none rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm [field-sizing:content] ${texto ? 'min-h-20' : 'min-h-9'}`} />;
}

export default function ComentarCartao({ cartao }: { cartao: string }) {
  const [texto, setTexto] = useState('');
  return <FormularioQuadro operacao="comentar" cartao={cartao} aoSalvar={() => setTexto('')}>
    <CampoComentario texto={texto} digitar={setTexto} />
  </FormularioQuadro>;
}
