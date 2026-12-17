'use client';

import { useState, useTransition } from 'react';
import CampoFoto from '../../../components/CampoFoto';
import { salvarFotoColaborador } from '../actions';

export default function FotoPerfil({ id, url }: { id: number; url: string | null }) {
  const [salva, setSalva] = useState(url);
  const [foto, setFoto] = useState<string | null>();
  const [processando, setProcessando] = useState(false);
  const [pendente, iniciar] = useTransition();
  const [status, setStatus] = useState<{ erro?: string; mensagem?: string }>({});

  return <div className="mt-4 space-y-2">
    <CampoFoto origem={salva} rotulo="Foto do colaborador" valor={foto} onChange={valor => { setFoto(valor); setStatus({}); }}
      onProcessando={setProcessando} desabilitado={pendente} />
    <button type="button" disabled={foto === undefined || processando || pendente}
      className="min-h-9 rounded-lg border border-line px-3 py-1 text-sm font-semibold text-info-ink hover:bg-surface-muted disabled:opacity-50"
      onClick={() => {
        if (foto === undefined) return;
        iniciar(async () => {
          try {
            const resultado = await salvarFotoColaborador(id, foto);
            if (resultado.erro || resultado.url === undefined) {
              setStatus({ erro: resultado.erro ?? 'Não foi possível salvar a foto.' });
              return;
            }
            setSalva(resultado.url);
            setFoto(undefined);
            setStatus({ mensagem: resultado.url ? 'Foto salva.' : 'Foto removida.' });
          } catch {
            setStatus({ erro: 'Não foi possível salvar a foto.' });
          }
        });
      }}>{pendente ? 'Salvando…' : 'Salvar foto'}</button>
    {status.erro && <p role="alert" className="text-sm text-danger-ink">{status.erro}</p>}
    {status.mensagem && <p role="status" className="text-sm text-success-ink">{status.mensagem}</p>}
  </div>;
}
