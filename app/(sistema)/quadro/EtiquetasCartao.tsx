'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Search, Tag } from 'lucide-react';
import { corEtiquetaQuadro, coresEtiquetasQuadro } from '@/lib/quadro';
import { FormularioQuadro, SalvarQuadro } from './FormularioQuadro';

type Etiqueta = { id: string; nome: string; cor: string };
const campo = 'min-w-0 rounded-lg border border-line bg-surface-soft px-2.5 py-2 text-sm';
const normalizar = (valor: string) => valor.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();

export default function EtiquetasCartao({ cartao, selecionadas, disponiveis, arquivado }: {
  cartao: string; selecionadas: Etiqueta[]; disponiveis: Etiqueta[]; arquivado: boolean;
}) {
  const [busca, setBusca] = useState('');
  const [aberta, setAberta] = useState(false);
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
  function opcao(etiqueta: Etiqueta, marcada: boolean) {
    const cor = corEtiquetaQuadro(etiqueta.cor).classe;
    if (arquivado) return <span key={etiqueta.id} className={`rounded-md px-2 py-1 text-sm ${cor}`}>{etiqueta.nome}</span>;
    return <FormularioQuadro key={etiqueta.id} operacao="etiqueta" cartao={cartao} className="min-w-0 max-w-full">
      <input name="etiqueta" type="hidden" value={etiqueta.id} />
      <input name="marcada" type="hidden" value={marcada ? '0' : '1'} />
      <label className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-sm ${cor}`}>
        <input type="checkbox" className="shrink-0" checked={marcada} onChange={event => event.currentTarget.form?.requestSubmit()} />
        <span className="min-w-0">{etiqueta.nome}</span>
      </label>
    </FormularioQuadro>;
  }
  return <section className="space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5">
    <h2 className="flex items-center gap-2 font-bold"><Tag size={17} aria-hidden="true" /> Etiquetas</h2>
    <div className="flex flex-wrap gap-2">{selecionadas.map(etiqueta => opcao(etiqueta, true))}</div>
    {!selecionadas.length && <p className="text-sm text-muted">Nenhuma etiqueta selecionada.</p>}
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
        <FormularioQuadro operacao="criarEtiqueta" cartao={cartao} className="flex flex-wrap gap-2 border-t border-line pt-2">
          <input name="nome" aria-label="Nome da nova etiqueta" placeholder="Nova etiqueta" required maxLength={80} className={`${campo} flex-1`} />
          <select name="cor" aria-label="Cor da etiqueta" defaultValue="blue" className={campo}>
            {Object.entries(coresEtiquetasQuadro).map(([cor, item]) => <option key={cor} value={cor}>{item.nome}</option>)}
          </select>
          <SalvarQuadro>Criar e aplicar</SalvarQuadro>
        </FormularioQuadro>
      </div>}
    </div>}
  </section>;
}
