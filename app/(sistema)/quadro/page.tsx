import type { Metadata } from 'next';
import { Fragment } from 'react';
import Link from 'next/link';
import { Archive, ArrowLeftRight, ChevronLeft, ChevronRight, Columns3, MessageSquare, Paperclip, Plus } from 'lucide-react';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { FormularioQuadro, SalvarQuadro } from './FormularioQuadro';
import { InserirColuna, NomeColuna } from './ControlesColuna';
import { corEtiquetaQuadro } from '@/lib/quadro';
import { atualizarQuadroDoMes, quadroTrelloAtivo } from '@/lib/integracoes/quadroTrello';
import AtualizarQuadro from './AtualizarQuadro';

export const metadata: Metadata = { title: 'Quadro interno' };
const tamanhoPagina = 24;
const campo = 'rounded-lg border border-line bg-surface px-3 py-2 text-sm text-foreground';
const resumo = {
  id: true, titulo: true, criadoEm: true,
  coluna: { select: { nome: true } },
  etiquetas: { select: { id: true, nome: true, cor: true }, orderBy: { nome: 'asc' } },
  _count: { select: { comentarios: true, anexos: true, checklist: true } },
} as const;

export default async function Quadro({ searchParams }: { searchParams: Promise<{ q?: string; p?: string; arquivo?: string }> }) {
  await exigirUsuario(PERFIS_QUADRO);
  const falhaTrello = await atualizarQuadroDoMes().then(() => false, () => true);
  const busca = await searchParams;
  const termo = typeof busca.q === 'string' ? busca.q.trim().slice(0, 160) : '';
  const arquivo = busca.arquivo === '1';
  const pagina = typeof busca.p === 'string' && /^\d{1,4}$/.test(busca.p) ? Math.max(1, Number(busca.p)) : 1;
  const filtro = {
    ...(arquivo ? { OR: [{ arquivadoEm: { not: null } }, { coluna: { arquivada: true } }] } : { arquivadoEm: null }),
    ...(termo ? { titulo: { contains: termo.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } } : {}),
  };
  const intervalo = { skip: (pagina - 1) * tamanhoPagina, take: tamanhoPagina + 1 };
  const colunas = await prisma.quadroColuna.findMany({
    where: arquivo ? undefined : { arquivada: false },
    orderBy: [{ posicao: 'asc' }, { criadaEm: 'asc' }, { id: 'asc' }],
    include: {
      cartoes: { ...intervalo, where: filtro, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }], select: resumo },
      espelhos: { ...intervalo, where: { cartao: filtro }, orderBy: [{ criadoEm: 'desc' }, { cartaoId: 'desc' }],
        select: { criadoEm: true, cartao: { select: resumo } } },
      _count: { select: { cartoes: { where: filtro }, espelhos: { where: { cartao: filtro } } } },
    },
  });
  const url = (p: number, verArquivo = arquivo) => '/quadro?' + new URLSearchParams({
    ...(termo ? { q: termo } : {}), ...(p > 1 ? { p: String(p) } : {}), ...(verArquivo ? { arquivo: '1' } : {}),
  });
  const temProxima = colunas.some(coluna => coluna.cartoes.length > tamanhoPagina || coluna.espelhos.length > tamanhoPagina);

  return <section className="mx-auto max-w-[100rem] px-4 pb-10 pt-6 sm:px-8">
    {quadroTrelloAtivo() && <AtualizarQuadro />}
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <div>
        <Columns3 className="mb-2 text-info-ink" size={24} aria-hidden="true" />
        <h1 className="text-3xl font-bold tracking-tight">Quadro interno</h1>
        {quadroTrelloAtivo() && <p className="mt-1 text-sm text-muted">{falhaTrello ? 'Trello indisponível. Exibindo o último estado carregado.' : 'Conectado ao Trello'}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <form action="/quadro" className="flex gap-2">
          {arquivo && <input type="hidden" name="arquivo" value="1" />}
          <input name="q" type="search" aria-label="Buscar cartões" placeholder="Buscar cartões" defaultValue={termo} maxLength={160} className={`${campo} min-w-0 w-40 sm:w-56`} />
          <button className={campo}>Buscar</button>
        </form>
        <Link href={url(1, !arquivo)} className={`${campo} inline-flex items-center gap-2`}>
          <Archive size={16} aria-hidden="true" />{arquivo ? 'Ver quadro ativo' : 'Arquivados'}
        </Link>
      </div>
    </header>

    <div className="mt-4 flex flex-wrap items-center gap-3">
      {arquivo && <h2 className="text-lg font-semibold">Cartões arquivados</h2>}
      {(pagina > 1 || temProxima) && <nav aria-label="Páginas do quadro" className="flex items-center gap-2 text-sm">
        {pagina > 1 && <Link className={campo} href={url(pagina - 1)} aria-label="Página anterior"><ChevronLeft size={16} /></Link>}
        <span>Página {pagina}</span>
        {temProxima && <Link className={campo} href={url(pagina + 1)} aria-label="Próxima página"><ChevronRight size={16} /></Link>}
      </nav>}
    </div>

    <div className="mt-3 flex snap-x items-start overflow-x-auto pb-5">
      {colunas.map(coluna => {
        if (arquivo && !coluna._count.cartoes && !coluna._count.espelhos) return null;
        const itens = [
          ...coluna.cartoes.slice(0, tamanhoPagina).map(cartao => ({ cartao, criadoEm: cartao.criadoEm, espelho: false })),
          ...coluna.espelhos.slice(0, tamanhoPagina).map(item => ({ ...item, espelho: true })),
        ].sort((a, b) => +b.criadoEm - +a.criadoEm);
        return <Fragment key={coluna.id}>
          {!arquivo && <InserirColuna antes={coluna.id} />}
          <section className={`w-[min(19rem,83vw)] shrink-0 snap-start rounded-2xl border border-line bg-surface-muted p-3 ${arquivo ? 'mr-3' : ''}`}>
          <header className="mb-3 flex items-baseline justify-between gap-2 px-1">
            {arquivo ? <h2 className="break-words font-bold">{coluna.nome}</h2> : <NomeColuna id={coluna.id} nome={coluna.nome} />}
            <span className="text-xs text-muted">{coluna._count.cartoes + coluna._count.espelhos}</span>
          </header>
          <ul className="space-y-2">
            {itens.map(({ cartao, espelho }) => <li key={cartao.id}>
              <Link href={`/quadro/cartao/${cartao.id}`} className="block rounded-lg border border-line bg-surface px-3 py-3 hover:border-info-line">
                <p className="break-words text-sm font-semibold">{cartao.titulo}</p>
                {!!cartao.etiquetas.length && <ul aria-label="Etiquetas" className="mt-2 flex flex-wrap gap-1">
                  {cartao.etiquetas.map(etiqueta => <li key={etiqueta.id} className={`rounded px-1.5 py-0.5 text-xs ${corEtiquetaQuadro(etiqueta.cor).classe}`}>{etiqueta.nome}</li>)}
                </ul>}
                {espelho && <p className="mt-1 flex items-center gap-1 text-xs text-info-ink">
                  <ArrowLeftRight size={13} aria-hidden="true" /> Original em {cartao.coluna.nome}
                </p>}
                {(cartao._count.comentarios > 0 || cartao._count.anexos > 0) && <div className="mt-2 flex gap-3 text-xs text-muted">
                  {cartao._count.comentarios > 0 && <span className="flex items-center gap-1"><MessageSquare size={13} aria-hidden="true" />{cartao._count.comentarios} comentários</span>}
                  {cartao._count.anexos > 0 && <span className="flex items-center gap-1"><Paperclip size={13} aria-hidden="true" />{cartao._count.anexos} anexos</span>}
                </div>}
              </Link>
            </li>)}
          </ul>
          {!itens.length && <p className="px-1 py-2 text-sm text-muted">Nenhum cartão.</p>}
          {!arquivo && <FormularioQuadro operacao="criar" className="mt-3 grid gap-2 border-t border-line pt-3">
            <input type="hidden" name="coluna" value={coluna.id} />
            <input name="título" required maxLength={160} aria-label={`Título do cartão em ${coluna.nome}`} placeholder="Título do novo cartão" className={campo} />
            <SalvarQuadro><Plus size={15} aria-hidden="true" /> Criar cartão</SalvarQuadro>
          </FormularioQuadro>}
        </section></Fragment>;
      })}
      {!arquivo && <InserirColuna vazio={!colunas.length} />}
    </div>
  </section>;
}
