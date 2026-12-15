'use client';

import { useOptimistic, useState, useTransition } from 'react';
import { UserRound } from 'lucide-react';
import { nomeResponsavelQuadro, type ResponsavelQuadro } from '@/lib/quadro';
import BuscaOpcoesQuadro from './BuscaOpcoesQuadro';
import { alterarResponsavelQuadro } from './actions';

export default function ResponsaveisCartao({ cartao, selecionados, disponiveis, somenteLeitura }: {
  cartao: string; selecionados: ResponsavelQuadro[]; disponiveis: ResponsavelQuadro[] | null; somenteLeitura: boolean;
}) {
  const [erro, setErro] = useState('');
  const [pendente, iniciar] = useTransition();
  const [visiveis, alterarVisiveis] = useOptimistic(selecionados, (atuais, { membro, adicionar }: {
    membro: ResponsavelQuadro; adicionar: boolean;
  }) => adicionar ? [...atuais.filter(item => item.id !== membro.id), membro] : atuais.filter(item => item.id !== membro.id));
  const ids = new Set(visiveis.map(membro => membro.id));
  const opcoes = [...visiveis, ...(disponiveis ?? []).filter(membro => !ids.has(membro.id))];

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

  return <section className="space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5" aria-busy={pendente}>
    <h2 className="flex items-center gap-2 font-bold"><UserRound size={17} aria-hidden="true" /> Responsáveis</h2>
    {visiveis.length ? <ul aria-label="Responsáveis selecionados" className="flex flex-wrap gap-2">
      {visiveis.map(membro => <li key={membro.id} title={membro.nome} className="rounded-md bg-info-soft px-2 py-1 text-sm text-info-ink">
        {nomeResponsavelQuadro(membro.nome, visiveis.length > 1)}
      </li>)}
    </ul> : <p className="text-sm text-muted">Nenhum responsável.</p>}
    {!somenteLeitura && disponiveis && <BuscaOpcoesQuadro rotulo="Pesquisar responsável">
      {corresponde => {
        const resultados = opcoes.filter(membro => corresponde(membro.nome));
        return resultados.length ? resultados.map(membro => <label key={membro.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-surface-muted">
          <input type="checkbox" checked={ids.has(membro.id)} disabled={pendente}
            className="size-4 shrink-0 accent-teal-500" onChange={evento => alternar(membro, evento.currentTarget.checked)} />
          {membro.nome}
        </label>) : <p className="px-2 py-1 text-sm text-muted">Nenhum responsável encontrado.</p>;
      }}
    </BuscaOpcoesQuadro>}
    {!somenteLeitura && !disponiveis && <p role="status" className="text-sm text-muted">Lista de responsáveis indisponível. Atualize o cartão para tentar novamente.</p>}
    {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
  </section>;
}
