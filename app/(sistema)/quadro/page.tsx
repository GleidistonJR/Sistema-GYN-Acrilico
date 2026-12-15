import type { Metadata } from 'next';
import { Fragment } from 'react';
import Link from 'next/link';
import { Archive, ArrowLeftRight, CalendarDays, Columns3, MessageSquare, Paperclip, UserRound } from 'lucide-react';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { ColunaRecolhivel, InserirColuna } from './ControlesColuna';
import { corEtiquetaQuadro, nomeResponsavelQuadro, ordemColunaQuadro, rotuloEntregaQuadro } from '@/lib/quadro';
import { atualizarQuadroDoMes, quadroTrelloAtivo } from '@/lib/integracoes/quadroTrello';
import AtualizarQuadro from './AtualizarQuadro';
import BuscaQuadro from './BuscaQuadro';
import InteracoesQuadro, { AreaQuadro, CartaoNoQuadro, CriarCartaoNoQuadro } from './InteracoesQuadro';
import { responsaveisSistemaQuadro, responsaveisVisiveisQuadro } from '@/lib/vendedoresQuadro';

export const metadata: Metadata = { title: 'Quadro interno' };
const campo = 'rounded-lg border border-line bg-surface px-3 py-2 text-sm text-foreground';
const compararTitulos = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const resumo = {
  id: true, titulo: true, criadoEm: true, responsaveisSistema: true, responsavelIds: true, responsaveisTrello: true, entregaEm: true,
  coluna: { select: { nome: true } },
  etiquetas: { select: { id: true, nome: true, cor: true }, orderBy: { nome: 'asc' } },
  _count: { select: { comentarios: true, anexos: true, checklist: true } },
} as const;

export default async function Quadro({ searchParams }: { searchParams: Promise<{ arquivo?: string }> }) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  const falhaTrello = await atualizarQuadroDoMes().then(() => false, () => true);
  const busca = await searchParams;
  const arquivo = busca.arquivo === '1';
  const filtro = {
    ...(arquivo ? { OR: [{ arquivadoEm: { not: null } }, { coluna: { arquivada: true } }] } : { arquivadoEm: null }),
  };
  const [preferencias, colunas] = await Promise.all([
    prisma.user.findUnique({ where: { id: usuario.id }, select: { quadroColunasRecolhidas: true, quadroOrdenacaoColunas: true } }),
    prisma.quadroColuna.findMany({
    where: arquivo ? undefined : { arquivada: false },
    orderBy: [{ posicao: 'asc' }, { criadaEm: 'asc' }, { id: 'asc' }],
    include: {
      cartoes: { where: filtro, orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }], select: resumo },
      espelhos: { where: { cartao: filtro }, orderBy: [{ criadoEm: 'desc' }, { cartaoId: 'desc' }],
        select: { cartao: { select: resumo } } },
    },
    }),
  ]);
  const recolhidas = new Set(preferencias?.quadroColunasRecolhidas);
  const ordens = preferencias?.quadroOrdenacaoColunas;
  const pessoas = await responsaveisSistemaQuadro([...new Set(colunas.flatMap(coluna => [
    ...coluna.cartoes.flatMap(cartao => cartao.responsaveisSistema),
    ...coluna.espelhos.flatMap(({ cartao }) => cartao.responsaveisSistema),
  ]))]);

  return <section data-quadro className="flex h-full min-h-0 w-full min-w-0 flex-col px-2 pt-3 sm:px-4">
    <InteracoesQuadro>
    {quadroTrelloAtivo() && <AtualizarQuadro />}
    <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
      <div>
        <Columns3 className="mb-2 text-info-ink" size={24} aria-hidden="true" />
        <h1 className="text-3xl font-bold tracking-tight">Quadro interno</h1>
        {quadroTrelloAtivo() && <p className="mt-1 text-sm text-muted">{falhaTrello ? 'Trello indisponível. Exibindo o último estado carregado.' : 'Conectado ao Trello'}</p>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <BuscaQuadro />
        <Link href={arquivo ? '/quadro' : '/quadro?arquivo=1'} className={`${campo} inline-flex items-center gap-2`}>
          <Archive size={16} aria-hidden="true" />{arquivo ? 'Ver quadro ativo' : 'Arquivados'}
        </Link>
      </div>
    </header>

    {arquivo && <h2 className="mt-3 shrink-0 text-lg font-semibold">Cartões arquivados</h2>}

    <AreaQuadro>
      {colunas.map(coluna => {
        const preferida = ordens && typeof ordens === 'object' && !Array.isArray(ordens) ? ordens[coluna.id] : undefined;
        const ordem = ordemColunaQuadro(preferida) ? preferida : 'recentes';
        const itens = [
          ...coluna.cartoes.map(cartao => ({ cartao, espelho: false })),
          ...coluna.espelhos.map(({ cartao }) => ({ cartao, espelho: true })),
        ].sort(({ cartao: a }, { cartao: b }) => {
          const recentes = +b.criadoEm - +a.criadoEm;
          if (ordem === 'antigos') return -recentes || a.id.localeCompare(b.id);
          if (ordem === 'nome') return compararTitulos.compare(a.titulo, b.titulo) || recentes || a.id.localeCompare(b.id);
          if (ordem === 'entrega') {
            const primeira = a.entregaEm?.getTime() ?? Infinity;
            const segunda = b.entregaEm?.getTime() ?? Infinity;
            if (primeira !== segunda) return primeira - segunda;
          }
          return recentes || a.id.localeCompare(b.id);
        });
        if (arquivo && !itens.length) return null;
        return <Fragment key={coluna.id}>
          {!arquivo && <InserirColuna antes={coluna.id} />}
          <ColunaRecolhivel id={coluna.id} nome={coluna.nome} ordem={ordem} quantidade={itens.length} arquivo={arquivo} recolhidaInicial={recolhidas.has(coluna.id)}>
          <ul aria-label={`Cartões em ${coluna.nome}`} tabIndex={itens.length ? 0 : undefined}
            className="min-h-0 space-y-2 overflow-y-auto overscroll-y-contain">
            {itens.map(({ cartao, espelho }) => {
              const responsaveis = responsaveisVisiveisQuadro(cartao, pessoas);
              return <li key={cartao.id}>
              <CartaoNoQuadro id={cartao.id} coluna={coluna.id} espelho={espelho} arquivado={arquivo}>
                <p className="break-words text-sm font-semibold">{cartao.titulo}</p>
                {(responsaveis.length > 0 || cartao.entregaEm) && <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  {cartao.entregaEm && <span className="inline-flex items-center gap-1 rounded bg-info-soft px-1.5 py-0.5 text-info-ink">
                    <CalendarDays size={13} aria-hidden="true" />
                    <span className="sr-only">Entrega em </span>
                    <time dateTime={cartao.entregaEm.toISOString()}>{rotuloEntregaQuadro.format(cartao.entregaEm)}</time>
                  </span>}
                  {responsaveis.length > 0 && <span className="inline-flex min-w-0 items-center gap-1"
                    title={responsaveis.map(pessoa => pessoa.nome).join(', ')}>
                    <UserRound size={13} className="shrink-0" aria-hidden="true" />
                    <span className="break-words"><span className="sr-only">Responsáveis </span>
                      {responsaveis.map(pessoa => nomeResponsavelQuadro(pessoa.nome, responsaveis.length > 1)).join(', ')}</span>
                  </span>}
                </div>}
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
              </CartaoNoQuadro>
              </li>;
            })}
          </ul>
          {!itens.length && <p className="px-1 py-2 text-sm text-muted">Nenhum cartão.</p>}
          {!arquivo && <CriarCartaoNoQuadro coluna={coluna.id} nome={coluna.nome} campo={campo} />}
        </ColunaRecolhivel></Fragment>;
      })}
      {!arquivo && <InserirColuna vazio={!colunas.length} />}
    </AreaQuadro>
    </InteracoesQuadro>
  </section>;
}
