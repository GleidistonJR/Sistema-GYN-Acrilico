'use client';

import { useState } from 'react';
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
  const chaves = new Set(selecionadas.map(etiqueta => etiqueta.id));
  const resultados = disponiveis.filter(etiqueta => !chaves.has(etiqueta.id) && normalizar(etiqueta.nome).includes(normalizar(busca)));
  function opcao(etiqueta: Etiqueta, marcada: boolean) {
    const cor = corEtiquetaQuadro(etiqueta.cor).classe;
    if (arquivado) return <span key={etiqueta.id} className={`rounded-md px-2 py-1 text-sm ${cor}`}>{etiqueta.nome}</span>;
    return <FormularioQuadro key={etiqueta.id} operacao="etiqueta" cartao={cartao}>
      <input name="etiqueta" type="hidden" value={etiqueta.id} />
      <input name="marcada" type="hidden" value={marcada ? '0' : '1'} />
      <label className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-sm ${cor}`}>
        <input type="checkbox" checked={marcada} onChange={event => event.currentTarget.form?.requestSubmit()} />
        {etiqueta.nome}
      </label>
    </FormularioQuadro>;
  }
  return <section className="space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5">
    <h2 className="flex items-center gap-2 font-bold"><Tag size={17} aria-hidden="true" /> Etiquetas</h2>
    <div className="flex flex-wrap gap-2">{selecionadas.map(etiqueta => opcao(etiqueta, true))}</div>
    {!selecionadas.length && <p className="text-sm text-muted">Nenhuma etiqueta selecionada.</p>}
    {!arquivado && <details className="rounded-lg border border-line">
      <summary className="cursor-pointer px-3 py-2 text-sm"><Search size={14} className="mr-2 inline" aria-hidden="true" />Pesquisar etiqueta</summary>
      <div className="space-y-2 border-t border-line p-2">
        <input type="search" aria-label="Pesquisar etiqueta disponível" placeholder="Nome da etiqueta" value={busca}
          onChange={evento => setBusca(evento.target.value)} className={`${campo} w-full`} />
        <div className="flex max-h-48 flex-wrap gap-2 overflow-auto">{resultados.map(etiqueta => opcao(etiqueta, false))}</div>
        {!resultados.length && <p className="text-xs text-muted">Nenhuma etiqueta disponível com esse nome.</p>}
        <FormularioQuadro operacao="criarEtiqueta" cartao={cartao} className="flex flex-wrap gap-2 border-t border-line pt-2">
          <input name="nome" aria-label="Nome da nova etiqueta" placeholder="Nova etiqueta" required maxLength={80} className={`${campo} flex-1`} />
          <select name="cor" aria-label="Cor da etiqueta" defaultValue="blue" className={campo}>
            {Object.entries(coresEtiquetasQuadro).map(([cor, item]) => <option key={cor} value={cor}>{item.nome}</option>)}
          </select>
          <SalvarQuadro>Criar e aplicar</SalvarQuadro>
        </FormularioQuadro>
      </div>
    </details>}
  </section>;
}
