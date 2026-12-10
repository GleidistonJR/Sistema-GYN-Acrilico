'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Paperclip, X } from 'lucide-react';

type Dados = {
  nome: string; descricao: string; listaId: string; revisao: string; arquivado: boolean;
  listas: { id: string; name: string }[];
  etiquetas: { id: string; name: string; color: string | null }[];
  etiquetasSelecionadas: string[];
  espelhos: { id: string; coluna: string }[];
};
const campo = 'w-full rounded-lg border border-line bg-surface-muted p-2 text-sm';
const botao = 'rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-surface-muted disabled:opacity-50';

export default function EditorCartaoTrello({ clienteId, cartao, fechar, atualizar }: {
  clienteId: string; cartao: string; fechar: () => void; atualizar: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const seletor = useRef<HTMLInputElement>(null);
  const ocupado = useRef(false);
  const [dados, setDados] = useState<Dados>();
  const [anexo, setAnexo] = useState<File | null>(null);
  const [aguarde, setAguarde] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const rota = `/api/atendimento/${encodeURIComponent(clienteId)}/pedidos/${encodeURIComponent(cartao)}`;

  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    const controle = new AbortController();
    fetch(rota, { signal: controle.signal, cache: 'no-store' }).then(async resposta => {
      const resultado = await resposta.json();
      if (!resposta.ok) throw new Error(resultado.erro);
      if (!controle.signal.aborted) setDados(resultado);
    }).catch(falha => { if (!controle.signal.aborted) setErro(falha.message || 'Não foi possível abrir o cartão.'); });
    return () => { controle.abort(); dialogo?.close(); };
  }, [rota]);

  async function executar(metodo: 'PATCH' | 'POST', carga: object, concluir: (resposta: Record<string, unknown>) => void) {
    if (ocupado.current) return;
    ocupado.current = true;
    setAguarde(true);
    setErro('');
    setAviso('');
    try {
      const resposta = await fetch(rota, {
        method: metodo, ...(carga instanceof FormData ? { body: carga }
          : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(carga) }),
      });
      const retorno = await resposta.json();
      if (!resposta.ok) throw new Error(retorno.erro);
      concluir(retorno);
      atualizar();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível confirmar a alteração.');
    } finally {
      ocupado.current = false;
      setAguarde(false);
    }
  }

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (!dados) return;
    void executar('PATCH', { nome: dados.nome, descricao: dados.descricao, listaId: dados.listaId,
      etiquetas: dados.etiquetasSelecionadas, revisao: dados.revisao }, resposta => {
      setDados(atual => atual && { ...atual, nome: String(resposta.nome), descricao: String(resposta.descricao), revisao: String(resposta.revisao) });
      setAviso('Cartão atualizado no Trello.');
    });
  }

  function selecionar(arquivo?: File) {
    if (!arquivo || ocupado.current || dados?.arquivado || !dados) return;
    if (!arquivo.size || arquivo.size > 10 * 1024 * 1024) {
      setErro('Selecione um arquivo de até 10 MB.');
      return;
    }
    setErro('');
    setAviso('');
    setAnexo(arquivo);
  }

  return <dialog ref={modal} aria-labelledby="titulo-editor-trello"
    onCancel={event => { event.preventDefault(); if (!ocupado.current) fechar(); }}
    onPaste={event => {
      const arquivo = event.clipboardData.files[0] ?? Array.from(event.clipboardData.items).find(item => item.kind === 'file')?.getAsFile();
      if (arquivo && dados && !dados.arquivado) { event.preventDefault(); selecionar(arquivo); }
    }}
    className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/65">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
      <h2 id="titulo-editor-trello" className="font-bold">Editar cartão no Trello</h2>
      <button type="button" disabled={aguarde} onClick={fechar} aria-label="Fechar editor do Trello" className="rounded-lg p-2 hover:bg-surface-muted"><X size={19} /></button>
    </header>
    <div className="space-y-4 p-4">
      {!dados && !erro && <p role="status" className="text-sm text-muted">Carregando cartão…</p>}
      {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
      {aviso && <p role="status" className="text-sm text-success-ink">{aviso}</p>}
      {dados && <>
        {dados.arquivado && <p className="text-sm text-muted">Cartão original arquivado no Trello.</p>}
        <form onSubmit={salvar}>
          <fieldset disabled={aguarde || dados.arquivado} className="space-y-3">
            <label className="grid gap-1 text-sm">Título<input required maxLength={512} className={campo} value={dados.nome}
              onChange={event => setDados({ ...dados, nome: event.target.value })} /></label>
            <label className="grid gap-1 text-sm">Descrição<textarea rows={6} maxLength={16000} className={campo} value={dados.descricao}
              onChange={event => setDados({ ...dados, descricao: event.target.value })} /></label>
            <label className="grid gap-1 text-sm">Coluna<select className={campo} required value={dados.listaId}
              onChange={event => setDados({ ...dados, listaId: event.target.value })}>
              {!dados.listas.some(lista => lista.id === dados.listaId) && <option value={dados.listaId}>Coluna arquivada</option>}
              {dados.listas.map(lista => <option key={lista.id} value={lista.id}>{lista.name}</option>)}
            </select></label>
            {!!dados.etiquetas.length && <fieldset className="flex max-h-40 flex-wrap gap-2 overflow-auto">
              <legend className="mb-2 text-sm">Etiquetas do Trello</legend>
              {dados.etiquetas.map(etiqueta => <label key={etiqueta.id} className="flex cursor-pointer items-center gap-2 rounded border border-line px-2 py-1 text-sm">
                <input type="checkbox" checked={dados.etiquetasSelecionadas.includes(etiqueta.id)} onChange={event => setDados({ ...dados,
                  etiquetasSelecionadas: event.target.checked ? [...dados.etiquetasSelecionadas, etiqueta.id]
                    : dados.etiquetasSelecionadas.filter(id => id !== etiqueta.id) })} />
                {etiqueta.name || etiqueta.color || 'Sem nome'}
              </label>)}
            </fieldset>}
            <button type="submit" className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Salvar cartão</button>
          </fieldset>
        </form>
        {!dados.arquivado && <section aria-label="Anexar ao cartão" className="space-y-2 border-t border-line pt-3">
          <input ref={seletor} hidden type="file" onChange={event => { selecionar(event.target.files?.[0]); event.target.value = ''; }} />
          <button type="button" disabled={aguarde} onClick={() => seletor.current?.click()} className={`${botao} inline-flex items-center gap-2`}><Paperclip size={16} />Escolher arquivo</button>
          <p className="text-xs text-muted">Você também pode colar um arquivo ou imagem com Ctrl+V. Até 10 MB.</p>
          {anexo && <div className="flex flex-wrap items-center gap-2 rounded border border-line p-2 text-sm">
            <span className="min-w-0 flex-1 break-words">{anexo.name}</span>
            <button type="button" className={botao} disabled={aguarde} onClick={() => setAnexo(null)}>Remover</button>
            <button type="button" className={botao} disabled={aguarde} onClick={() => {
              const form = new FormData();
              form.set('arquivo', anexo);
              void executar('POST', form, () => { setAnexo(null); setAviso('Anexo enviado ao Trello.'); });
            }}>Anexar ao cartão</button>
          </div>}
        </section>}
        {!!dados.espelhos.length && <section aria-label="Espelhos do cartão" className="space-y-2 border-t border-line pt-3">
          <h3 className="text-sm font-semibold">Espelhos</h3>
          {dados.espelhos.map(espelho => <div key={espelho.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{espelho.coluna}</span>
            <button type="button" disabled={aguarde} className={botao} onClick={() => {
              if (!window.confirm(`Arquivar o espelho em ${espelho.coluna}?`)) return;
              void executar('PATCH', { acao: 'arquivarEspelho', espelhoId: espelho.id }, () => {
                setDados(atual => atual && { ...atual, espelhos: atual.espelhos.filter(item => item.id !== espelho.id) });
                setAviso('Espelho arquivado no Trello.');
              });
            }}>Arquivar espelho</button>
          </div>)}
        </section>}
        {aguarde && <p role="status" className="text-sm text-muted">Aguardando confirmação do Trello…</p>}
      </>}
    </div>
  </dialog>;
}
