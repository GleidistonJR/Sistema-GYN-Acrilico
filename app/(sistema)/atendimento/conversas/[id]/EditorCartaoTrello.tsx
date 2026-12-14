'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, ExternalLink, Eye, Paperclip, X } from 'lucide-react';

type Dados = {
  nome: string; descricao: string; listaId: string; revisao: string; arquivado: boolean;
  listas: { id: string; name: string }[];
  etiquetas: { id: string; name: string; color: string | null }[];
  etiquetasSelecionadas: string[];
  espelhos: { id: string; coluna: string }[];
};
type Anexo = { id: string; nome: string; previa: boolean; link: string | null };
const campo = 'w-full rounded-lg border border-line bg-surface-muted p-2 text-sm';
const botao = 'rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-surface-muted disabled:opacity-50';
const normalizarBusca = (valor: string) => valor.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export default function EditorCartaoTrello({ rota, fechar, atualizar }: {
  rota: string; fechar: () => void; atualizar?: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const seletor = useRef<HTMLInputElement>(null);
  const menuColunas = useRef<HTMLDetailsElement>(null);
  const ocupado = useRef(false);
  const [dados, setDados] = useState<Dados>();
  const [anexo, setAnexo] = useState<File | null>(null);
  const [anexos, setAnexos] = useState<Anexo[]>();
  const [erroAnexos, setErroAnexos] = useState(false);
  const [consultaAnexos, setConsultaAnexos] = useState(0);
  const [previa, setPrevia] = useState<Anexo>();
  const [aguarde, setAguarde] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [buscaColuna, setBuscaColuna] = useState('');
  const [buscaEtiqueta, setBuscaEtiqueta] = useState('');
  const [tituloEditado, setTituloEditado] = useState<string>();
  const [descricaoEditada, setDescricaoEditada] = useState<string>();
  const nome = tituloEditado ?? dados?.nome ?? '';
  const descricao = descricaoEditada ?? dados?.descricao ?? '';
  const colunaSelecionada = dados?.listas.find(lista => lista.id === dados.listaId);
  const colunasVisiveis = dados?.listas.filter(lista => normalizarBusca(lista.name).includes(normalizarBusca(buscaColuna)));
  const selecionadas = dados?.etiquetas.filter(etiqueta => dados.etiquetasSelecionadas.includes(etiqueta.id)) ?? [];
  const disponiveis = dados?.etiquetas.filter(etiqueta => !dados.etiquetasSelecionadas.includes(etiqueta.id)
    && normalizarBusca(etiqueta.name || etiqueta.color || 'Sem nome').includes(normalizarBusca(buscaEtiqueta))) ?? [];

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

  useEffect(() => {
    const controle = new AbortController();
    fetch(rota + '?anexos=1', { signal: controle.signal, cache: 'no-store' }).then(async resposta => {
      if (!resposta.ok) throw new Error();
      const resultado = await resposta.json();
      if (!controle.signal.aborted) {
        setAnexos(resultado.anexos);
        setErroAnexos(false);
      }
    }).catch(() => { if (!controle.signal.aborted) setErroAnexos(true); });
    return () => controle.abort();
  }, [rota, consultaAnexos]);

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
      atualizar?.();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível confirmar a alteração.');
    } finally {
      ocupado.current = false;
      setAguarde(false);
    }
  }

  function salvar(proximo: Dados, mensagem: string, aoSalvar?: () => void) {
    void executar('PATCH', { nome: proximo.nome, descricao: proximo.descricao, listaId: proximo.listaId,
      etiquetas: proximo.etiquetasSelecionadas, revisao: proximo.revisao }, resposta => {
      setDados({ ...proximo, nome: String(resposta.nome), descricao: String(resposta.descricao), revisao: String(resposta.revisao) });
      setAviso(mensagem);
      aoSalvar?.();
    });
  }

  function solicitarFechamento() {
    if (ocupado.current) return;
    if (!dados || dados.arquivado || (nome.trim() === dados.nome && descricao === dados.descricao)) {
      fechar();
      return;
    }
    if (!nome.trim()) {
      setErro('Preencha o título para salvar e fechar o cartão.');
      return;
    }
    salvar({ ...dados, nome: nome.trim(), descricao }, 'Texto salvo no Trello.', fechar);
  }

  function mudarEtiqueta(id: string, marcada: boolean) {
    if (!dados || dados.arquivado || ocupado.current) return;
    const etiquetasSelecionadas = marcada ? [...dados.etiquetasSelecionadas, id]
      : dados.etiquetasSelecionadas.filter(etiqueta => etiqueta !== id);
    salvar({ ...dados, etiquetasSelecionadas }, marcada ? 'Etiqueta adicionada.' : 'Etiqueta removida.');
  }

  function reabrir() {
    if (!dados?.arquivado || !colunaSelecionada) return;
    if (!window.confirm(`Reabrir o cartão original na coluna ${colunaSelecionada.name}?`)) return;
    void executar('PATCH', { acao: 'reabrirCartao', listaId: colunaSelecionada.id, revisao: dados.revisao }, resposta => {
      setDados(atual => atual && { ...atual, arquivado: false, listaId: String(resposta.listaId),
        nome: String(resposta.nome), descricao: String(resposta.descricao), revisao: String(resposta.revisao),
        etiquetasSelecionadas: resposta.etiquetasSelecionadas as string[] });
      setAviso('Cartão reaberto no Trello. Você já pode editar e anexar arquivos.');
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
    onCancel={event => { event.preventDefault(); solicitarFechamento(); }}
    onPaste={event => {
      const arquivo = event.clipboardData.files[0] ?? Array.from(event.clipboardData.items).find(item => item.kind === 'file')?.getAsFile();
      if (arquivo && dados && !dados.arquivado) { event.preventDefault(); selecionar(arquivo); }
    }}
    className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/65">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
      <h2 id="titulo-editor-trello" className="font-bold">Editar cartão no Trello</h2>
      <button type="button" disabled={aguarde} onClick={solicitarFechamento} aria-label="Fechar editor do Trello" className="rounded-lg p-2 hover:bg-surface-muted"><X size={19} /></button>
    </header>
    <div className="space-y-4 p-4">
      {!dados && !erro && <p role="status" className="text-sm text-muted">Carregando cartão…</p>}
      {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
      {aviso && <p role="status" className="text-sm text-success-ink">{aviso}</p>}
      {dados && <>
        {dados.arquivado && <div className="space-y-2 rounded-lg border border-line bg-surface-muted p-3">
          <p className="text-sm font-semibold">Cartão original arquivado no Trello</p>
          <p className="text-sm text-muted">Escolha a coluna abaixo e reabra o cartão para editar ou anexar arquivos.</p>
          <button type="button" className={botao} disabled={aguarde || !colunaSelecionada} onClick={reabrir}>Reabrir cartão</button>
        </div>}
        <section aria-label="Anexar ao cartão" className="space-y-2">
          <input ref={seletor} hidden type="file" onChange={event => { selecionar(event.target.files?.[0]); event.target.value = ''; }} />
          <button type="button" disabled={aguarde || dados.arquivado} onClick={() => seletor.current?.click()} className={`${botao} inline-flex items-center gap-2`}><Paperclip size={16} />Escolher arquivo</button>
          <p className="text-xs text-muted">Você também pode colar um arquivo ou imagem com Ctrl+V. Até 10 MB.</p>
          {anexo && <div className="flex flex-wrap items-center gap-2 rounded border border-line p-2 text-sm">
            <span className="min-w-0 flex-1 break-words">{anexo.name}</span>
            <button type="button" className={botao} disabled={aguarde} onClick={() => setAnexo(null)}>Remover</button>
            <button type="button" className={botao} disabled={aguarde} onClick={() => {
              const form = new FormData();
              form.set('arquivo', anexo);
              void executar('POST', form, () => {
                setAnexo(null);
                setAviso('Anexo enviado ao Trello.');
                setConsultaAnexos(atual => atual + 1);
              });
            }}>Anexar ao cartão</button>
          </div>}
        </section>
        <section aria-label="Anexos do Trello" className="space-y-2">
          <h3 className="text-sm font-semibold">Anexos do Trello</h3>
          {erroAnexos ? <div className="flex flex-wrap items-center gap-2 text-sm">
            <p role="status" className="text-danger-ink">Não foi possível carregar os anexos.</p>
            <button type="button" className={botao} onClick={() => {
              setErroAnexos(false);
              setConsultaAnexos(atual => atual + 1);
            }}>Tentar novamente</button>
          </div> : !anexos ? <p role="status" className="text-sm text-muted">Carregando anexos…</p>
            : !anexos.length && <p className="text-sm text-muted">Nenhum anexo no cartão.</p>}
          {!!anexos?.length && <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {anexos.map(item => <li key={item.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1 basis-40 break-words text-sm">{item.nome}</span>
              {item.link ? <a href={item.link} target="_blank" rel="noopener noreferrer" className={`${botao} inline-flex items-center gap-1.5`}>
                <ExternalLink size={15} aria-hidden="true" />Abrir link
              </a> : <>
                {item.previa && <button type="button" aria-expanded={previa?.id === item.id} className={`${botao} inline-flex items-center gap-1.5`}
                  onClick={() => setPrevia(atual => atual?.id === item.id ? undefined : item)}>
                  <Eye size={15} aria-hidden="true" />{previa?.id === item.id ? 'Ocultar prévia' : 'Visualizar'}
                </button>}
                <a href={`${rota}?anexo=${encodeURIComponent(item.id)}&baixar=1`} download className={`${botao} inline-flex items-center gap-1.5`}>
                  <Download size={15} aria-hidden="true" />Baixar
                </a>
              </>}
            </li>)}
          </ul>}
          {previa && <iframe key={previa.id} title={`Prévia de ${previa.nome}`} src={`${rota}?anexo=${encodeURIComponent(previa.id)}`}
            className="h-[55dvh] w-full rounded-lg border border-line bg-surface-muted" />}
        </section>
        <div className="grid gap-1 text-sm">
          <p>Coluna</p>
          <details ref={menuColunas} className="rounded-lg border border-line bg-surface-muted">
            <summary className="flex cursor-pointer items-center justify-between gap-2 p-2">
              {colunaSelecionada?.name ?? 'Escolher coluna'} <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <div className="space-y-1 border-t border-line p-2">
              <input type="search" className={campo} aria-label="Pesquisar coluna" placeholder="Pesquisar coluna"
                value={buscaColuna} onChange={event => setBuscaColuna(event.target.value)} />
              <div className="max-h-36 overflow-y-auto">
                {colunasVisiveis?.map(lista => <button type="button" key={lista.id} disabled={aguarde}
                  aria-pressed={lista.id === dados.listaId} className="block w-full rounded px-2 py-1 text-left hover:bg-surface aria-pressed:bg-surface"
                  onClick={() => {
                    if (lista.id !== dados.listaId) {
                      if (dados.arquivado) setDados({ ...dados, listaId: lista.id });
                      else salvar({ ...dados, listaId: lista.id }, 'Coluna atualizada no Trello.');
                    }
                    setBuscaColuna('');
                    menuColunas.current?.querySelector('summary')?.focus();
                    if (menuColunas.current) menuColunas.current.open = false;
                  }}>{lista.name}</button>)}
                {!colunasVisiveis?.length && <p className="px-2 py-1 text-muted">Nenhuma coluna encontrada.</p>}
              </div>
            </div>
          </details>
        </div>
        <fieldset disabled={aguarde || dados.arquivado} className="space-y-3">
          <label className="grid gap-1 text-sm">Título<input required maxLength={512} className={campo} value={nome}
            onChange={event => setTituloEditado(event.target.value)} /></label>
          <label className="grid gap-1 text-sm">Descrição<textarea rows={6} maxLength={16000} className={campo} value={descricao}
            onChange={event => setDescricaoEditada(event.target.value)} /></label>
          {!dados.arquivado && <p className="text-xs text-muted">O título e a descrição são salvos ao fechar o editor.</p>}
          {!!dados.etiquetas.length && <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">Etiquetas do Trello</legend>
            <GrupoEtiquetas titulo="Selecionadas" etiquetas={selecionadas} marcada mudar={mudarEtiqueta}
              vazio="Nenhuma etiqueta selecionada." />
            <div className="border-t border-line pt-2">
              <input type="search" className={campo} aria-label="Pesquisar etiqueta disponível" placeholder="Pesquisar etiqueta disponível"
                value={buscaEtiqueta} onChange={event => setBuscaEtiqueta(event.target.value)} />
            </div>
            <GrupoEtiquetas titulo="Disponíveis" etiquetas={disponiveis} marcada={false} mudar={mudarEtiqueta}
              vazio={buscaEtiqueta.trim() ? 'Nenhuma etiqueta encontrada.' : 'Nenhuma etiqueta disponível.'} />
          </fieldset>
          }
        </fieldset>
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

function GrupoEtiquetas({ titulo, etiquetas, marcada, mudar, vazio }: {
  titulo: string; etiquetas: Dados['etiquetas']; marcada: boolean; mudar: (id: string, marcada: boolean) => void; vazio: string;
}) {
  return <fieldset className="space-y-1">
    <legend className="text-xs font-semibold text-muted">{titulo}</legend>
    <div className="flex max-h-40 flex-wrap gap-2 overflow-auto">
      {etiquetas.map(etiqueta => <label key={etiqueta.id} className={`flex cursor-pointer items-center gap-2 rounded border border-line px-2 py-1 text-sm ${marcada ? 'bg-info-soft text-info-ink' : ''}`}>
        <input type="checkbox" checked={marcada} onChange={event => mudar(etiqueta.id, event.target.checked)} />
        {etiqueta.name || etiqueta.color || 'Sem nome'}
      </label>)}
      {!etiquetas.length && <p className="text-xs text-muted">{vazio}</p>}
    </div>
  </fieldset>;
}
