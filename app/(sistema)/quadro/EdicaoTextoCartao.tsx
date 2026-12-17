'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Archive, ArchiveRestore, LoaderCircle } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { salvarTextoCartao } from './actions';

type Campo = 'titulo' | 'descricao';
type Textos = Record<Campo, string>;
const campos: Campo[] = ['titulo', 'descricao'];
type Edicao = {
  textos: Textos;
  erros: Partial<Textos>;
  conflitos: Partial<Textos>;
  salvando: Partial<Record<Campo, boolean>>;
  digitar: (campo: Campo, valor: string) => void;
  cancelar: (campo: Campo) => void;
  salvar: (campo: Campo) => Promise<boolean>;
  salvarTudo: () => Promise<boolean>;
  acompanharAnexo: (envio: Promise<boolean>) => void;
};
const Contexto = createContext<Edicao | null>(null);
const useEdicao = () => useContext(Contexto)!;
export const useAcompanharAnexo = () => useEdicao().acompanharAnexo;

export function EdicaoTextoCartao({ id, titulo, descricao, incorporado, somenteLeitura, children }: Textos & {
  id: string; incorporado: boolean; somenteLeitura: boolean; children: ReactNode;
}) {
  const [textos, setTextos] = useState({ titulo, descricao });
  const [erros, setErros] = useState<Partial<Textos>>({});
  const [conflitos, setConflitos] = useState<Partial<Textos>>({});
  const [salvando, setSalvando] = useState<Partial<Record<Campo, boolean>>>({});
  const rascunhos = useRef({ titulo, descricao });
  const confirmados = useRef({ titulo, descricao });
  const remotos = useRef({ titulo, descricao });
  const fila = useRef(Promise.resolve(true));
  const envioAnexo = useRef<Promise<boolean> | null>(null);
  const acompanharAnexo = useCallback((envio: Promise<boolean>) => {
    envioAnexo.current = envio;
    void envio.then(() => {
      if (envioAnexo.current === envio) envioAnexo.current = null;
    });
  }, []);

  const digitar = useCallback((campo: Campo, valor: string) => {
    rascunhos.current[campo] = valor;
    setTextos(atual => ({ ...atual, [campo]: valor }));
    setErros(atual => atual[campo] ? { ...atual, [campo]: undefined } : atual);
  }, []);

  const aplicarTextosSalvos = useEffectEvent((novos: Textos) => {
    for (const campo of campos) {
      const novo = novos[campo];
      if (novo === remotos.current[campo]) continue;
      remotos.current[campo] = novo;
      const anterior = confirmados.current[campo];
      const rascunho = rascunhos.current[campo];
      if (anterior === novo) {
        setConflitos(atuais => ({ ...atuais, [campo]: undefined }));
      } else if (rascunho === anterior || rascunho === novo) {
        confirmados.current[campo] = novo;
        digitar(campo, novo);
        setConflitos(atuais => ({ ...atuais, [campo]: undefined }));
      } else {
        setConflitos(atuais => ({ ...atuais, [campo]: novo }));
      }
    }
  });

  useEffect(() => aplicarTextosSalvos({ titulo, descricao }), [titulo, descricao]);

  function cancelar(campo: Campo) {
    const salvo = remotos.current[campo];
    confirmados.current[campo] = salvo;
    digitar(campo, salvo);
    setConflitos(atuais => ({ ...atuais, [campo]: undefined }));
  }

  const salvar = useCallback((campo: Campo) => {
    const trabalho = fila.current.then(async () => {
      const anterior = confirmados.current[campo];
      const rascunho = rascunhos.current[campo];
      if (somenteLeitura || anterior === rascunho) return true;
      setSalvando(atual => ({ ...atual, [campo]: true }));
      try {
        const resultado = await salvarTextoCartao(id, campo, anterior, rascunho);
        if (typeof resultado.texto !== 'string') {
          setErros(atual => ({ ...atual, [campo]: resultado.erro ?? 'Não foi possível salvar.' }));
          return false;
        }
        confirmados.current[campo] = resultado.texto;
        if (remotos.current[campo] === anterior) remotos.current[campo] = resultado.texto;
        if (rascunhos.current[campo] === rascunho) digitar(campo, resultado.texto);
        setConflitos(atuais => {
          if (atuais[campo] !== resultado.texto) return atuais;
          return { ...atuais, [campo]: undefined };
        });
        return true;
      } catch {
        setErros(atual => ({ ...atual, [campo]: 'Não foi possível salvar. Tente novamente.' }));
        return false;
      } finally {
        setSalvando(atual => ({ ...atual, [campo]: false }));
      }
    });
    fila.current = trabalho;
    return trabalho;
  }, [digitar, id, somenteLeitura]);

  const salvarTudo = useCallback(async () => {
    const resultados = await Promise.all([salvar('titulo'), salvar('descricao'), envioAnexo.current ?? true]);
    return resultados.every(Boolean);
  }, [salvar]);

  useEffect(() => {
    if (!incorporado || window.parent === window) return;
    const destino = window.location.origin;
    function responder(evento: MessageEvent) {
      if (evento.origin !== destino || evento.source !== window.parent || evento.data?.tipo !== 'gyn:salvar-antes-fechar-cartao') return;
      void salvarTudo().then(ok => window.parent.postMessage({ tipo: 'gyn:cartao-pode-fechar', ok }, destino));
    }
    window.addEventListener('message', responder);
    window.parent.postMessage({ tipo: 'gyn:editor-cartao-pronto' }, destino);
    return () => window.removeEventListener('message', responder);
  }, [incorporado, salvarTudo]);

  return <Contexto.Provider value={{ textos, erros, conflitos, salvando, digitar, salvar, salvarTudo, acompanharAnexo, cancelar }}>
    {children}
  </Contexto.Provider>;
}

function EstadoEdicao({ campo }: { campo: Campo }) {
  const { erros, conflitos, salvando, salvar, cancelar } = useEdicao();
  if (salvando[campo]) return <p role="status" className="text-xs text-muted">Salvando…</p>;
  if (conflitos[campo] !== undefined) return <p role="status" className="text-xs text-warning-ink">
    Este campo foi alterado em outra sessão. Seu rascunho foi mantido.{' '}
    <button type="button" className="underline" onMouseDown={evento => evento.preventDefault()}
      onClick={() => cancelar(campo)}>Carregar versão salva</button>
  </p>;
  if (!erros[campo]) return null;
  return <p role="alert" className="text-xs text-danger-ink">
    {erros[campo]} <button type="button" className="underline" onClick={() => void salvar(campo)}>Tentar novamente</button>
  </p>;
}

export function TituloCartao({ somenteLeitura }: { somenteLeitura: boolean }) {
  const edicao = useEdicao();
  const [editando, setEditando] = useState(false);
  const cancelado = useRef(false);
  const classe = 'w-full break-words text-left text-2xl font-bold sm:text-3xl';
  const abrir = () => { cancelado.current = false; setEditando(true); };
  return <>
    <h1 className={`${classe} select-text`}>
      {somenteLeitura ? edicao.textos.titulo : editando
        ? <input autoFocus aria-label="Título do cartão" maxLength={160} value={edicao.textos.titulo}
          className={`${classe} rounded-lg border border-info-line bg-surface-soft px-2 py-1`}
          onChange={evento => edicao.digitar('titulo', evento.target.value)}
          onBlur={() => {
            setEditando(false);
            if (!cancelado.current) void edicao.salvar('titulo');
          }}
          onKeyDown={evento => {
            if (evento.key !== 'Enter' && evento.key !== 'Escape') return;
            evento.preventDefault();
            if (evento.key === 'Escape') { cancelado.current = true; edicao.cancelar('titulo'); }
            evento.currentTarget.blur();
          }} />
        : <span role="button" tabIndex={0} title="Dê dois cliques para editar o título" className="cursor-text select-text"
          onDoubleClick={abrir}
          onClick={evento => {
            if (evento.detail === 0 || (matchMedia('(pointer: coarse)').matches && window.getSelection()?.isCollapsed !== false)) abrir();
          }}
          onKeyDown={evento => {
            if (evento.key !== 'Enter' && evento.key !== ' ') return;
            evento.preventDefault();
            abrir();
          }}>
          {edicao.textos.titulo || 'Título do cartão'}
        </span>}
    </h1>
    <EstadoEdicao campo="titulo" />
  </>;
}

export function DescricaoCartao({ somenteLeitura, className }: { somenteLeitura: boolean; className: string }) {
  const edicao = useEdicao();
  return somenteLeitura ? <p className="whitespace-pre-wrap break-words text-sm">{edicao.textos.descricao || 'Sem descrição.'}</p> : <>
    <textarea aria-label="Descrição" value={edicao.textos.descricao} rows={7} maxLength={16000} className={className}
      title="Enter salva · Shift + Enter quebra a linha" enterKeyHint="done"
      onChange={evento => edicao.digitar('descricao', evento.target.value)}
      onBlur={() => void edicao.salvar('descricao')}
      onKeyDown={evento => {
        if (evento.key !== 'Enter' || evento.shiftKey || evento.nativeEvent.isComposing) return;
        evento.preventDefault();
        void edicao.salvar('descricao');
      }} />
    <EstadoEdicao campo="descricao" />
  </>;
}

export function VoltarAoQuadro({ href }: { href: string }) {
  const { salvarTudo } = useEdicao();
  const router = useRouter();
  return <Link href={href} className="inline-flex items-center gap-2 text-sm font-semibold text-info-ink hover:underline"
    onClick={evento => {
      if (evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
      evento.preventDefault();
      void salvarTudo().then(ok => { if (ok) router.push(href); });
    }}>
    <ArrowLeft size={16} aria-hidden="true" /> Voltar ao quadro
  </Link>;
}

export function ArquivarCartao({ arquivado }: { arquivado: boolean }) {
  const { pending } = useFormStatus();
  const { salvarTudo } = useEdicao();
  const [aguardando, setAguardando] = useState(false);
  const rotulo = arquivado ? 'Reabrir cartão' : 'Arquivar cartão';
  const Icone = pending || aguardando ? LoaderCircle : arquivado ? ArchiveRestore : Archive;
  return <button type="button" aria-label={rotulo} title={rotulo} disabled={pending || aguardando}
    className="grid size-9 shrink-0 place-items-center rounded-lg border border-line text-muted hover:bg-surface-muted hover:text-foreground"
    onClick={evento => {
      const form = evento.currentTarget.form;
      setAguardando(true);
      void salvarTudo().then(ok => { if (ok) form?.requestSubmit(); }).finally(() => setAguardando(false));
    }}>
    <Icone size={17} aria-hidden="true" className={pending || aguardando ? 'animate-spin' : undefined} />
  </button>;
}
