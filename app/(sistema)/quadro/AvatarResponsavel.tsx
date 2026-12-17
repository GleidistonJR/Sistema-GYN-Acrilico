'use client';

import type { ResponsavelQuadro } from '@/lib/quadro';

export default function AvatarResponsavel({ pessoa }: { pessoa: ResponsavelQuadro }) {
  const nomes = pessoa.nome.trim().split(/\s+/);
  const iniciais = (nomes[0][0] ?? '') + (nomes.length > 1 ? nomes.at(-1)?.[0] ?? '' : '');
  return <span role="img" aria-label={pessoa.nome} title={pessoa.nome}
    className="relative inline-grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-info-soft text-[10px] font-semibold text-info-ink ring-1 ring-line">
    <span aria-hidden="true">{iniciais.toLocaleUpperCase('pt-BR')}</span>
    {/* eslint-disable-next-line @next/next/no-img-element -- Foto interna redimensionada no envio. */}
    {pessoa.fotoUrl && <img key={pessoa.fotoUrl} src={pessoa.fotoUrl} alt="" loading="lazy" draggable={false}
      className="absolute inset-0 size-full object-cover object-[center_35%]" onError={evento => { evento.currentTarget.hidden = true; }} />}
  </span>;
}
