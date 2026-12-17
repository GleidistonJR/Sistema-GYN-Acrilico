'use client';

import { Archive, ArrowLeft, ArrowRight, Copy, ExternalLink, Tag, Trash2, UserRoundPlus } from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { corEtiquetaQuadro } from '@/lib/quadro';
import { alterarResponsavelQuadro, atualizarQuadro } from './actions';

export type AlvoMenuCartao = {
  id: string; titulo: string; coluna: string; espelho: boolean;
  x: number; y: number; gatilho: HTMLElement;
};
type Etiqueta = { id: string; nome: string; cor: string; marcada: boolean; protegida: boolean };
type Opcoes = { original: string; espelhos: string[]; colunas: { id: string; nome: string }[]; etiquetas: Etiqueta[]; entrarComo: string | null };
type Tela = 'acoes' | 'mover' | 'espelhar' | 'etiquetas';
const linha = 'flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-surface-muted disabled:opacity-50';
const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');

export default function MenuCartaoQuadro({ alvo, abrir, fechar, mudouEtiqueta }: {
  alvo: AlvoMenuCartao; abrir: () => void; fechar: () => void; mudouEtiqueta: (etiqueta: Etiqueta) => void;
}) {
  const painel = useRef<HTMLDivElement>(null);
  const [tela, setTela] = useState<Tela>('acoes');
  const [busca, setBusca] = useState('');
  const [opcoes, setOpcoes] = useState<Opcoes>();
  const [erro, setErro] = useState('');
  const [erroOpcoes, setErroOpcoes] = useState(false);
  const [pendente, iniciar] = useTransition();

  useEffect(() => {
    const controle = new AbortController();
    void fetch(`/api/quadro/cartao/${alvo.id}/opcoes`, { signal: controle.signal, cache: 'no-store' })
      .then(async resposta => {
        if (!resposta.ok) throw new Error();
        const dados: Opcoes = await resposta.json();
        if (!controle.signal.aborted) setOpcoes(dados);
      }).catch(() => { if (!controle.signal.aborted) setErroOpcoes(true); });
    return () => controle.abort();
  }, [alvo.id]);

  useEffect(() => {
    function fora(evento: PointerEvent) {
      if (evento.target instanceof Node && !painel.current?.contains(evento.target)) fechar();
    }
    function escape(evento: KeyboardEvent) {
      if (evento.key !== 'Escape') return;
      evento.preventDefault();
      fechar();
      alvo.gatilho.focus();
    }
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', fechar);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', fechar);
    };
  }, [alvo.gatilho, fechar]);

  function navegar(destino: Tela) {
    setTela(destino);
    setBusca('');
    setErro('');
  }

  function salvar(operacao: string, valores: Record<string, string> = {}, etiqueta?: Etiqueta) {
    if (pendente) return;
    setErro('');
    const form = new FormData();
    for (const [nome, valor] of Object.entries({ operacao, cartao: alvo.id, ...valores })) form.set(nome, valor);
    iniciar(async () => {
      try {
        const resultado = operacao === 'entrar'
          ? await alterarResponsavelQuadro(alvo.id, valores.membro, true)
          : await atualizarQuadro({}, form);
        if (resultado.erro) { setErro(resultado.erro); return; }
        if (etiqueta) {
          const alterada = { ...etiqueta, marcada: !etiqueta.marcada };
          setOpcoes(atual => atual && { ...atual, etiquetas: atual.etiquetas.map(item => item.id === etiqueta.id ? alterada : item) });
          mudouEtiqueta(alterada);
        } else fechar();
      } catch {
        setErro('Não foi possível concluir a alteração. Tente novamente.');
      }
    });
  }

  const termo = normalizar(busca.trim());
  const colunas = opcoes?.colunas.filter(coluna => coluna.id !== alvo.coluna && coluna.id !== opcoes.original
    && (!(alvo.espelho || tela === 'espelhar') || !opcoes.espelhos.includes(coluna.id))
    && normalizar(coluna.nome).includes(termo)) ?? [];
  const etiquetas = opcoes?.etiquetas.filter(etiqueta => normalizar(etiqueta.nome).includes(termo)) ?? [];
  const entrarComo = opcoes?.entrarComo;
  const largura = Math.min(300, window.innerWidth - 16);
  const maxAltura = Math.min(380, window.innerHeight - 16);

  return createPortal(<div ref={painel} role="dialog" aria-label="Ações do cartão" onContextMenu={evento => evento.preventDefault()}
    style={{ width: largura, maxHeight: maxAltura,
      left: Math.max(8, Math.min(alvo.x, window.innerWidth - largura - 8)),
      top: Math.max(8, Math.min(alvo.y, window.innerHeight - (tela === 'acoes' ? Math.min(268, maxAltura) : maxAltura) - 8)) }}
    className="fixed z-[80] overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface p-2 text-foreground shadow-xl">
    <div className="mb-1 truncate border-b border-line px-2 pb-2 text-xs font-semibold text-muted" title={alvo.titulo}>{alvo.titulo}</div>
    {tela === 'acoes' ? <>
      <button autoFocus type="button" className={linha} onClick={abrir}><ExternalLink size={16} aria-hidden="true" /> Abrir cartão</button>
      {entrarComo && <button type="button" disabled={pendente} className={linha}
        onClick={() => salvar('entrar', { membro: entrarComo })}><UserRoundPlus size={16} aria-hidden="true" /> Entrar</button>}
      <button type="button" className={linha} onClick={() => navegar('mover')}><ArrowRight size={16} aria-hidden="true" /> {alvo.espelho ? 'Mover espelho' : 'Mover cartão'}</button>
      <button type="button" className={linha} onClick={() => navegar('espelhar')}><Copy size={16} aria-hidden="true" /> Criar espelho</button>
      <button type="button" className={linha} onClick={() => navegar('etiquetas')}><Tag size={16} aria-hidden="true" /> Etiquetas</button>
      <button type="button" disabled={pendente} className={`${linha} text-danger-ink`} onClick={() => {
        const pergunta = alvo.espelho ? 'Remover o espelho desta coluna?' : `Arquivar o cartão “${alvo.titulo}”?`;
        if (window.confirm(pergunta)) salvar(alvo.espelho ? 'removerEspelho' : 'arquivar', { coluna: alvo.coluna });
      }}>{alvo.espelho ? <Trash2 size={16} aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}
        {alvo.espelho ? 'Remover espelho' : 'Arquivar cartão'}
      </button>
    </> : <>
      <button type="button" disabled={pendente} className={linha} onClick={() => navegar('acoes')}>
        <ArrowLeft size={16} aria-hidden="true" /> {tela === 'etiquetas' ? 'Etiquetas' : tela === 'mover' ? 'Mover para' : 'Criar espelho em'}
      </button>
      <input key={tela} autoFocus type="search" aria-label={tela === 'etiquetas' ? 'Buscar etiqueta' : 'Buscar coluna'}
        placeholder={tela === 'etiquetas' ? 'Buscar etiqueta' : 'Buscar coluna'} value={busca}
        onChange={evento => setBusca(evento.currentTarget.value)} className="my-1 w-full rounded-md border border-line bg-surface-soft px-2 py-2 text-sm" />
      {erroOpcoes ? <p role="alert" className="p-2 text-sm text-danger-ink">Não foi possível carregar as opções.</p>
        : !opcoes ? <p role="status" className="p-2 text-sm text-muted">Carregando…</p>
          : tela === 'etiquetas' ? <>
            {etiquetas.map(etiqueta => {
              const cor = corEtiquetaQuadro(etiqueta.cor);
              return <label key={etiqueta.id} title={etiqueta.protegida ? 'Etiqueta controlada pelo Financeiro' : undefined}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm has-enabled:cursor-pointer hover:bg-surface-muted">
                <input type="checkbox" className="shrink-0" checked={etiqueta.marcada} disabled={pendente || etiqueta.protegida}
                  onChange={() => salvar('etiqueta', { etiqueta: etiqueta.id, marcada: etiqueta.marcada ? '0' : '1' }, etiqueta)} />
                <span style={cor.estilo} className={`min-w-0 wrap-anywhere rounded px-1.5 py-0.5 ${cor.classe}`}>{etiqueta.nome}</span>
              </label>;
            })}
            {!etiquetas.length && <p className="p-2 text-sm text-muted">Nenhuma etiqueta encontrada.</p>}
          </> : <>
            {colunas.map(coluna => <button key={coluna.id} type="button" disabled={pendente} className={linha}
              onClick={() => salvar(tela === 'espelhar' ? 'espelhar' : alvo.espelho ? 'moverEspelho' : 'mover', { coluna: coluna.id, origem: alvo.coluna })}>{coluna.nome}</button>)}
            {!colunas.length && <p className="p-2 text-sm text-muted">Nenhuma coluna disponível.</p>}
          </>}
    </>}
    {pendente && <p role="status" className="px-2 py-1 text-xs text-muted">Salvando…</p>}
    {erro && <p role="alert" className="px-2 py-1 text-xs text-danger-ink">{erro}</p>}
  </div>, document.body);
}
