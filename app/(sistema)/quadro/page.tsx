import type { Metadata } from 'next';
import { createHash } from 'node:crypto';
import { Fragment } from 'react';
import { Columns3 } from 'lucide-react';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_QUADRO } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { listarCartoesQuadro } from '@/lib/cartoesQuadro';
import { dataEntregaQuadro, ordemColunaQuadro } from '@/lib/quadro';
import { atualizarQuadroDoMes, quadroTrelloAtivo } from '@/lib/integracoes/quadroTrello';
import { ColunaRecolhivel, InserirColuna } from './ControlesColuna';
import AtualizarQuadro from './AtualizarQuadro';
import BuscaQuadro from './BuscaQuadro';
import CartoesColuna from './CartoesColuna';
import InteracoesQuadro, { AreaQuadro, CriarCartaoNoQuadro } from './InteracoesQuadro';

export const metadata: Metadata = { title: 'Quadro interno' };
const campo = 'rounded-lg border border-line bg-surface px-3 py-2 text-sm text-foreground';

export default async function Quadro() {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  const falhaTrello = await atualizarQuadroDoMes().then(() => false, () => true);
  const [preferencias, colunas, paginas] = await Promise.all([
    prisma.user.findUnique({ where: { id: usuario.id }, select: { quadroColunasRecolhidas: true, quadroOrdenacaoColunas: true } }),
    prisma.quadroColuna.findMany({
      where: { arquivada: false },
      orderBy: [{ posicao: 'asc' }, { criadaEm: 'asc' }, { id: 'asc' }],
      select: { id: true, nome: true },
    }),
    listarCartoesQuadro(usuario.id),
  ]);
  const recolhidas = new Set(preferencias?.quadroColunasRecolhidas);
  const ordens = preferencias?.quadroOrdenacaoColunas;
  const hoje = dataEntregaQuadro.format(new Date());
  return <section data-quadro className="flex h-full min-h-0 w-full min-w-0 flex-col px-2 pt-3 sm:px-4">
    <InteracoesQuadro>
      {quadroTrelloAtivo() && <AtualizarQuadro />}
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
        <div>
          <Columns3 className="mb-2 text-info-ink" size={24} aria-hidden="true" />
          <h1 className="text-3xl font-bold tracking-tight">Quadro interno</h1>
          {quadroTrelloAtivo() && <p className="mt-1 text-sm text-muted">{falhaTrello ? 'Trello indisponível. Exibindo o último estado carregado.' : 'Conectado ao Trello'}</p>}
        </div>
        <BuscaQuadro />
      </header>
      <AreaQuadro>
        {colunas.map(coluna => {
          const preferida = ordens && typeof ordens === 'object' && !Array.isArray(ordens) ? ordens[coluna.id] : undefined;
          const manual = preferida && typeof preferida === 'object' && !Array.isArray(preferida);
          const ordem = manual ? 'manual' : ordemColunaQuadro(preferida) ? preferida : 'recentes';
          const revisao = manual ? createHash('sha256').update(JSON.stringify(preferida)).digest('hex') : '';
          const pagina = paginas.get(coluna.id) ?? { cartoes: [], total: 0 };
          return <Fragment key={coluna.id}>
            <InserirColuna antes={coluna.id} />
            <ColunaRecolhivel id={coluna.id} nome={coluna.nome} ordem={ordem} quantidade={pagina.total} arquivo={false} recolhidaInicial={recolhidas.has(coluna.id)}>
              <CartoesColuna key={JSON.stringify([ordem, revisao, pagina.cartoes.map(cartao => cartao.id)])}
                coluna={coluna.id} nome={coluna.nome} inicial={pagina} hoje={hoje} />
              <CriarCartaoNoQuadro coluna={coluna.id} nome={coluna.nome} campo={campo} />
            </ColunaRecolhivel>
          </Fragment>;
        })}
        <InserirColuna vazio={!colunas.length} />
      </AreaQuadro>
    </InteracoesQuadro>
  </section>;
}
