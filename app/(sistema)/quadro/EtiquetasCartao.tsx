'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { LockKeyhole, Pencil, Search, Tag } from 'lucide-react';
import { corEtiquetaQuadro, corHexEtiquetaQuadro, coresEtiquetasQuadro } from '@/lib/quadro';
import { FormularioQuadro, SalvarQuadro } from './FormularioQuadro';
import { tipoEtiquetaFinanceira } from '@/lib/etiquetasFinanceiras';

type Etiqueta = { id: string; chave: string; nome: string; cor: string };
const campo = 'min-w-0 rounded-lg border border-line bg-surface-soft px-2.5 py-2 text-sm';
const normalizar = (valor: string) => valor.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();

function CorHexadecimal({ inicial }: { inicial?: string }) {
  const hexInicial = corEtiquetaQuadro(inicial ?? 'blue').hex;
  const [valor, setValor] = useState(hexInicial);
  const hex = valor.startsWith('#') ? valor : '#' + valor;
  return <div className="flex min-w-0 items-center gap-1.5">
    <input type="color" aria-label="Selecionar cor da etiqueta" value={corHexEtiquetaQuadro.test(hex) ? hex : hexInicial}
      onChange={evento => setValor(evento.currentTarget.value)} className="h-9 w-10 shrink-0 cursor-pointer rounded-lg border border-line bg-surface-soft p-1" />
    <input aria-label="Cor hexadecimal da etiqueta" value={valor} onChange={evento => setValor(evento.currentTarget.value)}
      required pattern="#?[0-9a-fA-F]{6}" maxLength={7} title="Informe seis dígitos hexadecimais, como #3B82F6."
      className={`${campo} w-25 font-mono`} />
    <input type="hidden" name="cor" value={inicial && hex.toLowerCase() === hexInicial.toLowerCase() ? inicial : hex} />
  </div>;
}

function EdicaoEtiqueta({ cartao, etiqueta, fechar, nomeProtegido }: {
  cartao: string; etiqueta: Etiqueta; fechar: () => void; nomeProtegido: boolean;
}) {
  const [nome, setNome] = useState(etiqueta.nome);
  return <FormularioQuadro operacao="editarEtiqueta" cartao={cartao} aoSalvar={fechar}
    className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-2">
    <input type="hidden" name="etiqueta" value={etiqueta.id} />
    <input type="hidden" name="nomeAnterior" value={etiqueta.nome} />
    <input type="hidden" name="corAnterior" value={etiqueta.cor} />
    <input autoFocus={!nomeProtegido} readOnly={nomeProtegido} name="nome" aria-label="Nome da etiqueta" value={nome} onChange={evento => setNome(evento.currentTarget.value)}
      required maxLength={80} className={`${campo} flex-[1_1_9rem]`} />
    <CorHexadecimal inicial={etiqueta.cor} />
    <SalvarQuadro>Salvar etiqueta</SalvarQuadro>
    <button type="button" onClick={fechar} className="rounded-lg px-2 py-2 text-sm text-muted hover:bg-surface-muted">Cancelar</button>
    {nomeProtegido && <p className="w-full text-xs text-muted">Apenas administradores podem alterar o nome.</p>}
  </FormularioQuadro>;
}

export default function EtiquetasCartao({ cartao, selecionadas, disponiveis, arquivado, podeEditar, administrador }: {
  cartao: string; selecionadas: Etiqueta[]; disponiveis: Etiqueta[]; arquivado: boolean; podeEditar: boolean; administrador: boolean;
}) {
  const [busca, setBusca] = useState('');
  const [aberta, setAberta] = useState(false);
  const [editando, setEditando] = useState<Etiqueta | null>(null);
  const areaBusca = useRef<HTMLDivElement>(null);
  const entradaBusca = useRef<HTMLInputElement>(null);
  const idResultados = useId();
  useEffect(() => {
    if (!aberta) return;
    function fecharFora(evento: PointerEvent) {
      if (evento.target instanceof Node && !areaBusca.current?.contains(evento.target)) setAberta(false);
    }
    document.addEventListener('pointerdown', fecharFora);
    return () => document.removeEventListener('pointerdown', fecharFora);
  }, [aberta]);
  const chaves = new Set(selecionadas.map(etiqueta => etiqueta.id));
  const resultados = disponiveis.filter(etiqueta => !chaves.has(etiqueta.id) && normalizar(etiqueta.nome).includes(normalizar(busca)));
  function concluirSelecao() {
    setBusca('');
    setAberta(false);
  }
  function opcao(etiqueta: Etiqueta, marcada: boolean) {
    const cor = corEtiquetaQuadro(etiqueta.cor);
    const protegida = !administrador && Boolean(tipoEtiquetaFinanceira(etiqueta));
    if (arquivado) return <span key={etiqueta.id} style={cor.estilo} className={`rounded-md px-2 py-1 text-sm ${cor.classe}`}>{etiqueta.nome}</span>;
    return <div key={etiqueta.id} style={cor.estilo} className={`flex min-w-0 max-w-full items-center rounded-md ${cor.classe}`}>
    <FormularioQuadro operacao="etiqueta" cartao={cartao} className="min-w-0" aoSalvar={marcada ? undefined : concluirSelecao}>
      <input name="etiqueta" type="hidden" value={etiqueta.id} />
      <input name="marcada" type="hidden" value={marcada ? '0' : '1'} />
      <label title={protegida ? 'Etiqueta controlada pelo Financeiro' : undefined}
        className="flex items-center gap-1.5 px-2 py-1 text-sm has-enabled:cursor-pointer">
        {protegida ? <LockKeyhole size={14} aria-label="Etiqueta protegida" className="shrink-0" />
          : <input type="checkbox" className="shrink-0" checked={marcada} onChange={event => event.currentTarget.form?.requestSubmit()} />}
        <span className="min-w-0">{etiqueta.nome}</span>
      </label>
    </FormularioQuadro>
    {podeEditar && <button type="button" aria-label={`Editar etiqueta ${etiqueta.nome}`} title="Editar etiqueta"
      onClick={() => { setEditando(etiqueta); setAberta(false); }}
      className="grid size-8 shrink-0 place-items-center rounded-r-md hover:bg-black/10 focus-visible:outline-2">
      <Pencil size={14} aria-hidden="true" />
    </button>}
    </div>;
  }
  return <section className="space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5">
    <h2 className="flex items-center gap-2 font-bold"><Tag size={17} aria-hidden="true" /> Etiquetas</h2>
    <div className="flex flex-wrap gap-2">{selecionadas.map(etiqueta => opcao(etiqueta, true))}</div>
    {!selecionadas.length && <p className="text-sm text-muted">Nenhuma etiqueta selecionada.</p>}
    {editando && !arquivado && podeEditar && <EdicaoEtiqueta key={editando.id} cartao={cartao} etiqueta={editando}
      nomeProtegido={!administrador && Boolean(tipoEtiquetaFinanceira(editando))} fechar={() => setEditando(null)} />}
    {!arquivado && <div ref={areaBusca} className="rounded-lg border border-line"
      onBlur={evento => { if (evento.relatedTarget && !evento.currentTarget.contains(evento.relatedTarget)) setAberta(false); }}
      onKeyDown={evento => {
        if (evento.key === 'Escape' && aberta) {
          evento.preventDefault();
          evento.stopPropagation();
          entradaBusca.current?.focus();
          setAberta(false);
        }
      }}>
      <div className="relative">
        <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input ref={entradaBusca} type="search" aria-label="Pesquisar etiqueta" aria-controls={idResultados} placeholder="Pesquisar etiqueta"
          value={busca} onFocus={() => setAberta(true)} onClick={() => setAberta(true)}
          onChange={evento => { setBusca(evento.target.value); setAberta(true); }}
          className="w-full rounded-lg bg-surface-soft py-2 pl-9 pr-3 text-sm" />
      </div>
      {aberta && <div id={idResultados} className="space-y-2 border-t border-line p-2">
        <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">{resultados.map(etiqueta => opcao(etiqueta, false))}</div>
        {!resultados.length && <p className="text-xs text-muted">Nenhuma etiqueta disponível com esse nome.</p>}
        <FormularioQuadro operacao="criarEtiqueta" cartao={cartao} aoSalvar={concluirSelecao} className="flex flex-wrap gap-2 border-t border-line pt-2">
          <input name="nome" aria-label="Nome da nova etiqueta" placeholder="Nova etiqueta" required maxLength={80} className={`${campo} flex-1`} />
          {podeEditar ? <CorHexadecimal /> : <select name="cor" aria-label="Cor da etiqueta" defaultValue="blue" className={campo}>
            {Object.entries(coresEtiquetasQuadro).map(([cor, item]) => <option key={cor} value={cor}>{item.nome}</option>)}
          </select>}
          <SalvarQuadro>Criar e aplicar</SalvarQuadro>
        </FormularioQuadro>
      </div>}
    </div>}
  </section>;
}
