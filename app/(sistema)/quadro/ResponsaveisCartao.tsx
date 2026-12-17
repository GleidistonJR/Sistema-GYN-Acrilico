'use client';

import { useOptimistic, useRef, useState, useTransition } from 'react';
import { Plus, UserRound, X } from 'lucide-react';
import { nomeResponsavelQuadro, type ResponsavelQuadro } from '@/lib/quadro';
import { alterarResponsavelQuadro } from './actions';
import AvatarResponsavel from './AvatarResponsavel';

export default function ResponsaveisCartao({ cartao, selecionados, disponiveis, somenteLeitura, meuId }: {
  cartao: string; selecionados: ResponsavelQuadro[]; disponiveis: ResponsavelQuadro[]; somenteLeitura: boolean; meuId: string;
}) {
  const [erro, setErro] = useState('');
  const [pendente, iniciar] = useTransition();
  const menu = useRef<HTMLDetailsElement>(null);
  const gatilho = useRef<HTMLElement>(null);
  const [visiveis, alterarVisiveis] = useOptimistic(selecionados, (atuais, { membro, adicionar }: {
    membro: ResponsavelQuadro; adicionar: boolean;
  }) => adicionar ? [...atuais.filter(item => item.id !== membro.id), membro] : atuais.filter(item => item.id !== membro.id));
  const ids = new Set(visiveis.map(membro => membro.id));
  const opcoes = disponiveis.filter(membro => !ids.has(membro.id));
  const eu = opcoes.find(membro => membro.id === meuId);

  function alternar(membro: ResponsavelQuadro, adicionar: boolean) {
    setErro('');
    iniciar(async () => {
      alterarVisiveis({ membro, adicionar });
      try {
        const resultado = await alterarResponsavelQuadro(cartao, membro.id, adicionar);
        if (resultado.erro) setErro(resultado.erro);
      } catch { setErro('Não foi possível atualizar os responsáveis.'); }
    });
  }

  return <section className="space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5 lg:min-h-36" aria-busy={pendente}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-bold"><UserRound size={17} aria-hidden="true" /> Responsáveis</h2>
      {!somenteLeitura && <div className="flex items-center gap-2">
      {eu && <button type="button" disabled={pendente} onClick={() => alternar(eu, true)}
        className="min-h-8 rounded-md border border-line px-2 text-sm font-semibold text-info-ink hover:bg-surface-muted disabled:opacity-50">
        Entrar
      </button>}
      <details ref={menu} className="relative"
        onBlur={evento => { if (evento.relatedTarget && !evento.currentTarget.contains(evento.relatedTarget)) evento.currentTarget.open = false; }}
        onKeyDown={evento => {
          if (evento.key !== 'Escape' || !evento.currentTarget.open) return;
          evento.stopPropagation();
          evento.preventDefault();
          evento.currentTarget.open = false;
          gatilho.current?.focus();
        }}>
        <summary ref={gatilho} aria-label="Adicionar responsável" title="Adicionar responsável"
          className="grid size-8 cursor-pointer list-none place-items-center rounded-md border border-line text-info-ink hover:bg-surface-muted [&::-webkit-details-marker]:hidden">
          <Plus size={17} aria-hidden="true" />
        </summary>
        <div className="absolute right-0 top-full z-10 mt-1 max-h-56 w-[min(14rem,calc(100vw-5rem))] overflow-y-auto rounded-lg border border-line bg-surface p-1.5 shadow-lg">
          {opcoes.length ? opcoes.map(vendedor => <button key={vendedor.id} type="button" disabled={pendente}
            className="block w-full rounded-md px-2 py-2 text-left text-sm hover:bg-surface-muted"
            onClick={() => {
              if (menu.current) menu.current.open = false;
              gatilho.current?.focus();
              alternar(vendedor, true);
            }}>{vendedor.nome}</button>)
            : <p className="px-2 py-1 text-sm text-muted">Nenhum vendedor disponível.</p>}
        </div>
      </details>
      </div>}
    </div>
    {visiveis.length ? <ul aria-label="Responsáveis selecionados" className="flex flex-wrap gap-2">
      {visiveis.map(membro => {
        const removivel = !somenteLeitura && !membro.id.startsWith('cache-');
        return <li key={membro.id} title={membro.nome} className={`relative flex items-center gap-2 rounded-md bg-info-soft px-2 py-1 text-sm text-info-ink ${removivel ? 'pr-7' : ''}`}>
          <AvatarResponsavel pessoa={membro} />
          {nomeResponsavelQuadro(membro.nome, visiveis.length > 1)}
          {removivel && <button type="button" disabled={pendente} aria-label={`Remover ${membro.nome}`}
            title={`Remover ${membro.nome}`} className="absolute right-0 top-0 grid size-6 place-items-center rounded-md hover:bg-surface-muted"
            onClick={() => alternar(membro, false)}><X size={12} aria-hidden="true" /></button>}
        </li>;
      })}
    </ul> : <p className="text-sm text-muted">Nenhum responsável.</p>}
    {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
  </section>;
}
