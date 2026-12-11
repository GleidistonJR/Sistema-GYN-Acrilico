'use client';

import { useRef, useState } from 'react';
import { MessageCircle, UserRound } from 'lucide-react';
import { alterarAtendimento } from '../../actions';
import { exibirTelefone } from '@/lib/atendimento/regras';

export default function ContatoCompartilhado({ nome, telefones, abrir }: {
  nome: string; telefones: string[]; abrir: (id: string) => void;
}) {
  const ocupada = useRef(false);
  const [emAbertura, setEmAbertura] = useState<string | null>(null);
  const [erro, setErro] = useState('');

  async function abrirConversa(telefone: string) {
    if (ocupada.current) return;
    ocupada.current = true;
    setEmAbertura(telefone);
    setErro('');
    try {
      const form = new FormData();
      form.set('acao', 'criarCliente');
      form.set('nome', nome);
      form.set('telefone', telefone);
      const resposta = await alterarAtendimento({ sucesso: false, mensagem: '' }, form);
      if (!resposta.sucesso || !resposta.clienteCriadoId) throw new Error(resposta.mensagem || 'Não foi possível abrir a conversa.');
      abrir(resposta.clienteCriadoId);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível abrir a conversa.');
    } finally {
      ocupada.current = false;
      setEmAbertura(null);
    }
  }

  return <div className="min-w-0 space-y-2 rounded-xl border border-line bg-surface-muted p-3">
    <div className="flex items-center gap-2">
      <UserRound size={20} aria-hidden="true" className="shrink-0 text-success-ink" />
      <p className="min-w-0 break-words text-sm font-semibold [overflow-wrap:anywhere]">{nome}</p>
    </div>
    {telefones.map(telefone => <button key={telefone} type="button" disabled={!!emAbertura} onClick={() => void abrirConversa(telefone)}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-sm text-success-ink hover:bg-surface disabled:opacity-60">
      <MessageCircle size={17} aria-hidden="true" className="shrink-0" />
      <span><span className="block font-semibold">{emAbertura === telefone ? 'Abrindo conversa…' : 'Abrir conversa'}</span>
        <span className="block text-xs text-secondary">{exibirTelefone(telefone)}</span></span>
    </button>)}
    {!telefones.length && <p className="text-xs text-muted">Sem número de WhatsApp utilizável.</p>}
    {erro && <p role="alert" className="text-xs text-danger-ink">{erro}</p>}
  </div>;
}
