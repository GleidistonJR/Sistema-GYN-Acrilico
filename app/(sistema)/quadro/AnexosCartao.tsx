'use client';

import { useRef, useState } from 'react';
import { Download, ExternalLink, Eye, File, ImageIcon, Trash2, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { mimePreviaQuadro } from '@/lib/quadro';
import { useCliqueForaModal } from '@/lib/useCliqueForaModal';
import AnexoPdf from '../AnexoPdf';

const acao = 'grid size-9 shrink-0 place-items-center rounded-md text-info-ink hover:bg-info-soft';
const miniatura = 'grid h-14 w-16 shrink-0 place-items-center overflow-hidden rounded border border-line bg-surface-soft text-muted';

function AnexoImagem({ nome, url, previa }: { nome: string; url: string; previa: string }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [miniaturaFalhou, setMiniaturaFalhou] = useState(false);
  const [imagemFalhou, setImagemFalhou] = useState(false);
  const [aberto, setAberto] = useState(false);
  const cliqueFora = useCliqueForaModal<HTMLDialogElement>(dialogo => dialogo.close());
  function abrir() {
    setImagemFalhou(false);
    setAberto(true);
    modal.current?.showModal();
  }
  return <>
    <button type="button" onClick={abrir} aria-label={`Abrir prévia de ${nome}`} className={miniatura}>
      {miniaturaFalhou ? <ImageIcon size={20} aria-hidden="true" />
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={previa} alt="" loading="lazy" decoding="async" className="size-full object-contain" onError={() => setMiniaturaFalhou(true)} />}
    </button>
    <span className="min-w-0 flex-1 break-words text-sm">{nome}</span>
    <button type="button" onClick={abrir} aria-label={`Visualizar ${nome}`} title="Visualizar" className={acao}>
      <Eye size={17} aria-hidden="true" />
    </button>
    <dialog ref={modal} aria-label={nome} onClose={() => setAberto(false)} {...cliqueFora}
      className="m-auto w-[min(94vw,56rem)] rounded-xl border border-line bg-surface text-foreground backdrop:bg-black/80">
      <div className="flex max-h-[92dvh] flex-col">
        <header className="flex items-center gap-2 border-b border-line px-3 py-2">
          <h3 className="min-w-0 flex-1 break-words text-sm font-semibold">{nome}</h3>
          <a href={url} download aria-label={`Baixar ${nome}`} className={acao}><Download size={17} aria-hidden="true" /></a>
          <button type="button" autoFocus onClick={() => modal.current?.close()} aria-label="Fechar prévia" className={acao}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        {aberto && <div className="overflow-auto p-3">
          {imagemFalhou ? <p role="status" className="text-sm text-muted">Não foi possível carregar a imagem. O download está disponível acima.</p>
            // eslint-disable-next-line @next/next/no-img-element
            : <img src={previa} alt={nome} className="mx-auto max-h-[77dvh] max-w-full object-contain" onError={() => setImagemFalhou(true)} />}
        </div>}
      </div>
    </dialog>
  </>;
}

function ExcluirAnexo({ url, nome, aoExcluir }: { url: string; nome: string; aoExcluir: () => void }) {
  const [pendente, setPendente] = useState(false);
  const [falha, setFalha] = useState('');
  const bloqueado = useRef(false);
  async function excluir() {
    if (bloqueado.current || !window.confirm(`Excluir o anexo “${nome}”?`)) return;
    bloqueado.current = true;
    setPendente(true);
    setFalha('');
    try {
      const resposta = await fetch(url, { method: 'DELETE' });
      if (!resposta.ok) {
        const dados = await resposta.json().catch(() => null);
        throw new Error(dados?.erro || 'Não foi possível excluir o anexo.');
      }
      aoExcluir();
    } catch (erro) {
      setFalha(erro instanceof Error ? erro.message : 'Não foi possível excluir o anexo.');
    } finally {
      bloqueado.current = false;
      setPendente(false);
    }
  }
  return <div className="shrink-0">
    <button type="button" onClick={() => void excluir()} disabled={pendente} aria-label={`Excluir anexo ${nome}`} title="Excluir anexo"
      className="grid size-9 place-items-center rounded-md text-muted hover:bg-danger-soft hover:text-danger-ink disabled:opacity-60">
      <Trash2 size={16} aria-hidden="true" />
    </button>
    {falha && <span role="alert" className="block max-w-28 break-words text-xs text-danger-ink">{falha}</span>}
  </div>;
}

export default function AnexosCartao({ anexos, podeExcluir }: {
  anexos: { id: string; nome: string; mime: string; urlExterna?: string | null }[]; podeExcluir: boolean;
}) {
  const router = useRouter();
  const [excluidos, setExcluidos] = useState<string[]>([]);
  const visiveis = anexos.filter(anexo => !excluidos.includes(anexo.id));
  if (!visiveis.length) return <p className="text-sm text-muted">Sem anexos.</p>;
  return <ul className="divide-y divide-line">
    {visiveis.map(anexo => {
      const url = `/api/quadro/anexos?id=${encodeURIComponent(anexo.id)}`;
      const previa = `${url}&visualizar=1`;
      const excluir = podeExcluir && <ExcluirAnexo url={url} nome={anexo.nome} aoExcluir={() => {
        setExcluidos(atuais => [...atuais, anexo.id]);
        router.refresh();
      }} />;
      if (anexo.urlExterna) return <li key={anexo.id} className="flex items-center gap-2 py-2">
        <span className={miniatura}><File size={20} aria-hidden="true" /></span>
        <span className="min-w-0 flex-1 break-words text-sm">{anexo.nome}</span>
        <a href={anexo.urlExterna} target="_blank" rel="noopener noreferrer" aria-label={`Abrir link ${anexo.nome}`} className={acao}>
          <ExternalLink size={17} aria-hidden="true" />
        </a>
        {excluir}
      </li>;
      return <li key={anexo.id} className="flex items-center gap-2 py-2">
        {anexo.mime === 'application/pdf' ? <AnexoPdf url={url} urlVisualizacao={previa} nome={anexo.nome} compacto />
          : mimePreviaQuadro(anexo.mime) ? <AnexoImagem nome={anexo.nome} url={url} previa={previa} />
          : <>
            <span className={miniatura}><File size={20} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1 break-words text-sm">{anexo.nome}</span>
          </>}
        <a href={url} download aria-label={`Baixar ${anexo.nome}`} title="Baixar" className={acao}>
          <Download size={17} aria-hidden="true" />
        </a>
        {excluir}
      </li>;
    })}
  </ul>;
}
