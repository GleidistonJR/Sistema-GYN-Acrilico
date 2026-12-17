import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CalendarDays, Check, CheckSquare, History, MessageSquare, Paperclip } from 'lucide-react';
import { exigirUsuario } from '@/lib/autorizacao';
import { PERFIS_ATENDIMENTO, PERFIS_QUADRO, permite } from '@/lib/permissoes';
import { prisma } from '@/lib/prisma';
import { dataEntregaQuadro, idQuadro, rotuloEntregaQuadro } from '@/lib/quadro';
import { numeroPedido } from '@/lib/integracoes/pedidosCliente.mjs';
import { FormularioQuadro, SalvarQuadro } from '../../FormularioQuadro';
import EnviarAnexo from '../../EnviarAnexo';
import AnexosCartao from '../../AnexosCartao';
import ComentarCartao from '../../ComentarCartao';
import ResponsaveisCartao from '../../ResponsaveisCartao';
import ContatosPedido from '../../ContatosPedido';
import OrdemChecklist from '../../OrdemChecklist';
import EtiquetasCartao from '../../EtiquetasCartao';
import FinanceiroCartao from '../../FinanceiroCartao';
import { recebimentosBlingAtivos } from '@/lib/integracoes/recebimentosBling';
import { CriarEspelhoQuadro, DesmarcarConclusaoQuadro, LixeiraQuadro, MarcarItemQuadro, SelecionarColunaQuadro, SelecionarEntregaQuadro } from '../../ControlesCartao';
import { atualizarDetalhesQuadroTrello, quadroTrelloAtivo } from '@/lib/integracoes/quadroTrello';
import { listarVendedoresQuadro, membroDoVendedor, responsaveisSistemaQuadro, responsaveisVisiveisQuadro } from '@/lib/vendedoresQuadro';
import { contatosDoCartao } from '@/lib/atendimento/contatosCartao';
import { quadroLocalAtivo } from '@/lib/modoQuadro';
import { versaoCartaoQuadro } from '@/lib/versaoCartaoQuadro';
import AtualizarCartaoAberto from '../../AtualizarCartaoAberto';
import ExcluirCartao from '../../ExcluirCartao';
import { ArquivarCartao, DescricaoCartao, EdicaoTextoCartao, TituloCartao, VoltarAoQuadro } from '../../EdicaoTextoCartao';

const campo = 'w-full min-w-0 rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm text-foreground';
const secao = 'min-w-0 space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5';
const data = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

export default async function CartaoQuadro({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ comentarios?: string; modal?: string; atividades?: string }>;
}) {
  const usuario = await exigirUsuario(PERFIS_QUADRO);
  const { id } = await params;
  if (!idQuadro(id)) notFound();
  const consulta = await searchParams;
  const busca = consulta.comentarios;
  const incorporado = consulta.modal === '1';
  const mostrarAtividades = consulta.atividades === '1';
  const comentariosHref = (pagina: number, atividades: boolean) => {
    const filtros = new URLSearchParams();
    if (incorporado) filtros.set('modal', '1');
    if (pagina > 1) filtros.set('comentarios', String(pagina));
    if (atividades) filtros.set('atividades', '1');
    return `/quadro/cartao/${id}${filtros.size ? '?' + filtros : ''}`;
  };
  const origem = quadroTrelloAtivo() ? (await prisma.quadroCartao.findUnique({ where: { id }, select: { origemTrello: true } }))?.origemTrello : null;
  const falhaTrello = origem ? await atualizarDetalhesQuadroTrello(origem).then(() => false, () => true) : false;
  const pagina = typeof busca === 'string' && /^\d{1,4}$/.test(busca) ? Math.max(1, Number(busca)) : 1;
  // Leia a versão antes dos dados para incluir na próxima consulta alterações concorrentes ao carregamento.
  const versao = await versaoCartaoQuadro(id);
  if (!versao) notFound();
  const [cartao, colunas, etiquetas] = await Promise.all([
    prisma.quadroCartao.findUnique({ where: { id }, include: {
      coluna: true, espelhos: { include: { coluna: true }, orderBy: { criadoEm: 'asc' } },
      checklist: { where: { removidoEm: null }, orderBy: [{ posicao: { sort: 'asc', nulls: 'last' } }, { criadoEm: 'asc' }, { id: 'asc' }] },
      comentarios: { where: mostrarAtividades ? undefined : { atividade: false },
        orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }], skip: (pagina - 1) * 30, take: 31 },
      anexos: { orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }] },
      etiquetas: { orderBy: { nome: 'asc' } },
      parcelas: { orderBy: [{ vencimento: 'asc' }, { ordem: 'asc' }] },
    } }),
    prisma.quadroColuna.findMany({ where: { arquivada: false }, orderBy: [{ posicao: 'asc' }, { criadaEm: 'asc' }, { id: 'asc' }] }),
    prisma.quadroEtiqueta.findMany({ orderBy: { nome: 'asc' } }),
  ]);
  if (!cartao) notFound();
  const numeroBling = numeroPedido(cartao.titulo.split(/[-–—]/, 1)[0]);
  const arquivado = Boolean(cartao.arquivadoEm);
  const somenteLeitura = arquivado || falhaTrello;
  const membrosEditaveis = !somenteLeitura && (quadroLocalAtivo() || !cartao.origemTrello || Boolean(origem));
  const podeGerenciarContatos = permite(PERFIS_ATENDIMENTO, usuario.role);
  const [vendedores, locais, contatos] = await Promise.all([
    membrosEditaveis || cartao.responsaveisTrello.length ? listarVendedoresQuadro() : [],
    responsaveisSistemaQuadro(cartao.responsaveisSistema),
    podeGerenciarContatos ? contatosDoCartao(cartao) : [],
  ]);
  const responsaveis = responsaveisVisiveisQuadro(cartao, locais, vendedores);
  const disponiveis = vendedores.filter(vendedor => !responsaveis.some(item => item.id === vendedor.id)
    && !membroDoVendedor(vendedor, responsaveis.filter(item => !item.id.startsWith('sistema:'))));
  const concluidos = cartao.checklist.filter(item => item.concluido).length;
  const destinos = colunas.filter(coluna => coluna.id !== cartao.colunaId);
  const espelhavel = destinos.filter(coluna => !cartao.espelhos.some(espelho => espelho.colunaId === coluna.id));

  return <EdicaoTextoCartao id={id} titulo={cartao.titulo} descricao={cartao.descricao} incorporado={incorporado} somenteLeitura={somenteLeitura}>
  <article data-quadro-incorporado={incorporado || undefined} className="mx-auto w-full max-w-6xl space-y-5 wrap-anywhere px-4 py-6 sm:px-8">
    <AtualizarCartaoAberto id={id} versao={versao} />
    {!incorporado && <VoltarAoQuadro href="/quadro" />}
    {falhaTrello && <p role="status" className="text-sm text-danger-ink">Trello indisponível. Atualize para voltar a editar.</p>}
    {quadroLocalAtivo() && cartao.origemTrello && !cartao.detalhesImportadosEm
      && <p role="status" className="text-sm text-muted">Os detalhes históricos deste cartão ainda estão sendo importados.</p>}
    <header className="flex items-start justify-between gap-3 border-b border-line pb-4">
      <div className="min-w-0 flex-1">
        <p className="mb-1 text-sm font-medium text-muted">{arquivado ? 'Arquivado · ' : ''}{cartao.coluna.nome}</p>
        <TituloCartao somenteLeitura={somenteLeitura} />
      </div>
      <div className="flex shrink-0 items-start gap-2">
        {numeroBling && <a href={`/api/quadro/cartao/${id}/bling`} target="_blank" rel="noopener noreferrer"
          aria-label={`Abrir pedido ${numeroBling} no Bling`} title="Abrir pedido no Bling"
          className="grid size-9 shrink-0 place-items-center rounded-lg border border-line text-success-ink hover:bg-success-soft">
          <span className="grid size-5 place-items-center rounded-md bg-success-soft text-sm font-bold leading-none" aria-hidden="true">B</span>
        </a>}
        {!falhaTrello && <FormularioQuadro operacao={arquivado ? 'reabrir' : 'arquivar'} cartao={id}>
          <ArquivarCartao arquivado={arquivado} />
        </FormularioQuadro>}
        {usuario.role === 'ADMIN' && <ExcluirCartao id={id} titulo={cartao.titulo} incorporado={incorporado} />}
      </div>
    </header>

    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="min-w-0 space-y-5">
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
          <ResponsaveisCartao cartao={id} selecionados={responsaveis} disponiveis={disponiveis} somenteLeitura={!membrosEditaveis} meuId={`sistema:${usuario.id}`} />
          <section className={`${secao} lg:min-h-36`}>
            <h2 className="flex items-center gap-2 font-bold"><CalendarDays size={18} aria-hidden="true" /> Data de entrega</h2>
            {somenteLeitura ? <p className="text-sm text-muted">{cartao.entregaEm ? rotuloEntregaQuadro.format(cartao.entregaEm) : 'Sem data definida'}</p>
              : <FormularioQuadro key={cartao.entregaEm?.toISOString() ?? ''} operacao="entrega" cartao={id}>
                <SelecionarEntregaQuadro atual={cartao.entregaEm ? dataEntregaQuadro.format(cartao.entregaEm) : ''} campo={campo} />
              </FormularioQuadro>}
            {cartao.concluido ? <FormularioQuadro operacao="conclusao" cartao={id}>
              <span className={`relative inline-flex items-center gap-1 rounded-md bg-success-soft px-2 py-1 text-sm font-medium text-success-ink ${somenteLeitura ? '' : 'pr-7'}`}>
                <Check size={15} aria-hidden="true" /> Concluído
                {!somenteLeitura && <>
                  <input type="hidden" name="concluido" value="0" />
                  <DesmarcarConclusaoQuadro />
                </>}
              </span>
            </FormularioQuadro> : !somenteLeitura && <FormularioQuadro operacao="conclusao" cartao={id}>
              <input type="hidden" name="concluido" value="1" />
              <SalvarQuadro>Marcar como concluído</SalvarQuadro>
            </FormularioQuadro>}
          </section>
        </div>
        <section className={secao}>
          <h2 className="font-bold">Descrição</h2>
          <DescricaoCartao somenteLeitura={somenteLeitura} className={`${campo} resize-y`} />
        </section>

        <section className={secao}>
          <header className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><CheckSquare size={17} aria-hidden="true" /> Checklist</h2>
            {!!cartao.checklist.length && <span className="text-sm text-muted">{concluidos} de {cartao.checklist.length}</span>}
          </header>
          {!!cartao.checklist.length && <progress aria-label="Progresso do checklist" className="h-2 w-full accent-teal-500" value={concluidos} max={cartao.checklist.length} />}
          <OrdemChecklist cartao={id} somenteLeitura={somenteLeitura || Boolean(origem)} linhas={cartao.checklist.map(item => ({
            id: item.id, titulo: item.titulo,
            conteudo: somenteLeitura ? <MarcarItemQuadro titulo={item.titulo} grupo={item.grupoNome} concluido={item.concluido} somenteLeitura /> : <>
                <FormularioQuadro key={String(item.concluido)} operacao="marcar" cartao={id} className="min-w-0 flex-1">
                  <input type="hidden" name="item" value={item.id} />
                  <input type="hidden" name="concluido" value={item.concluido ? '0' : '1'} />
                  <MarcarItemQuadro titulo={item.titulo} grupo={item.grupoNome} concluido={item.concluido} />
                </FormularioQuadro>
                <FormularioQuadro operacao="removerItem" cartao={id}>
                  <input type="hidden" name="item" value={item.id} />
                  <LixeiraQuadro rotulo={`Remover item ${item.titulo}`} />
                </FormularioQuadro>
              </>,
          }))} />
          {!somenteLeitura && <FormularioQuadro operacao="checklist" cartao={id} className="flex flex-wrap gap-2">
            <input name="item" aria-label="Novo item do checklist" placeholder="Novo item" required maxLength={200} className={`${campo} flex-[1_1_10rem]`} />
            <SalvarQuadro>Adicionar item</SalvarQuadro>
          </FormularioQuadro>}
          {arquivado && !cartao.checklist.length && <p className="text-sm text-muted">Sem itens.</p>}
        </section>

        <section className={secao}>
          <h2 className="flex items-center gap-2 font-bold"><Paperclip size={17} aria-hidden="true" /> Anexos</h2>
          {!somenteLeitura && <EnviarAnexo cartao={id} />}
          <AnexosCartao anexos={cartao.anexos.filter(anexo => !anexo.parcelaId)} podeExcluir={!somenteLeitura && !origem} />
        </section>
      </div>

      <aside className="min-w-0 space-y-5">
        {podeGerenciarContatos && <ContatosPedido cartao={id} contatos={contatos} />}
        <FinanceiroCartao cartao={id} parcelas={cartao.parcelas} anexos={cartao.anexos} somenteLeitura={somenteLeitura}
          administrador={usuario.role === 'ADMIN'} numeroBling={numeroBling}
          parcelamentoInterno={Boolean(cartao.contaBlingParcelamentoInterno)}
          quitacaoInternaSincronizada={Boolean(cartao.quitacaoInternaSincronizadaEm)}
          integrarRecebimentos={recebimentosBlingAtivos()} />
        <EtiquetasCartao cartao={id} selecionadas={cartao.etiquetas} disponiveis={etiquetas} arquivado={somenteLeitura}
          podeEditar={!origem} administrador={usuario.role === 'ADMIN'} />
        <section className={secao}>
          <h2 className="font-bold">Colunas e espelhos</h2>
          {!somenteLeitura && destinos.length > 0 ? <FormularioQuadro key={cartao.colunaId} operacao="mover" cartao={id}>
            <SelecionarColunaQuadro atual={cartao.colunaId} opcoes={[cartao.coluna, ...destinos]} />
          </FormularioQuadro> : <p className="text-sm text-muted">Original em <strong className="text-foreground">{cartao.coluna.nome}</strong></p>}
          {cartao.espelhos.length > 0 && <ul className="space-y-1 border-t border-line pt-2">
            {cartao.espelhos.map(espelho => <li key={espelho.colunaId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{espelho.coluna.nome}</span>
              {!somenteLeitura && <FormularioQuadro operacao="removerEspelho" cartao={id}>
                <input type="hidden" name="coluna" value={espelho.colunaId} />
                <LixeiraQuadro rotulo={`Remover espelho em ${espelho.coluna.nome}`} />
              </FormularioQuadro>}
            </li>)}
          </ul>}
          {origem && cartao.atalhoTrello && !somenteLeitura && <a href={`https://trello.com/c/${encodeURIComponent(cartao.atalhoTrello)}`} target="_blank" rel="noreferrer" className="inline-block text-sm font-semibold text-info-ink hover:underline">Criar espelho no Trello</a>}
          {!origem && !somenteLeitura && espelhavel.length > 0 && <FormularioQuadro operacao="espelhar" cartao={id} className="border-t border-line pt-3">
            <CriarEspelhoQuadro opcoes={espelhavel} />
          </FormularioQuadro>}
        </section>

        <section className={secao}>
          <header className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><MessageSquare size={17} aria-hidden="true" /> Comentários</h2>
            <Link href={comentariosHref(1, !mostrarAtividades)} prefetch={false} scroll={false}
              aria-label={mostrarAtividades ? 'Ocultar logs' : 'Ver logs'} title={mostrarAtividades ? 'Ocultar logs' : 'Ver logs'}
              className={`grid size-8 place-items-center rounded-md border border-line hover:bg-surface-muted ${mostrarAtividades ? 'bg-info-soft text-info-ink' : 'text-muted'}`}>
              <History size={17} aria-hidden="true" />
            </Link>
          </header>
          {!somenteLeitura && <ComentarCartao cartao={id} />}
          {!cartao.comentarios.length && <p className="text-sm text-muted">{mostrarAtividades ? 'Sem comentários ou atividades.' : 'Sem comentários.'}</p>}
          <ul className="divide-y divide-line">
            {cartao.comentarios.slice(0, 30).map(comentario => <li key={comentario.id} className="space-y-1 py-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                <strong className="inline-flex items-center gap-1.5">
                  {comentario.atividade && <><History size={13} aria-hidden="true" className="text-info-ink" /><span className="sr-only">Atividade </span></>}
                  {comentario.autor}
                </strong>
                <div className="flex items-center gap-1">
                  <time dateTime={comentario.criadoEm.toISOString()} className="text-xs text-muted">{data.format(comentario.criadoEm)}</time>
                  {!comentario.atividade && !somenteLeitura && !origem && <FormularioQuadro operacao="excluirComentario" cartao={id}>
                    <input type="hidden" name="comentario" value={comentario.id} />
                    <LixeiraQuadro rotulo="Excluir comentário" confirmar="Excluir este comentário?" />
                  </FormularioQuadro>}
                </div>
              </div>
              <p className={`whitespace-pre-wrap break-words ${comentario.atividade ? 'text-muted' : ''}`}>{comentario.texto}</p>
            </li>)}
          </ul>
          {(pagina > 1 || cartao.comentarios.length > 30) && <nav aria-label="Páginas dos comentários" className="flex flex-wrap gap-3 text-sm text-info-ink">
            {pagina > 1 && <Link href={comentariosHref(pagina - 1, mostrarAtividades)}>Mais recentes</Link>}
            {cartao.comentarios.length > 30 && <Link href={comentariosHref(pagina + 1, mostrarAtividades)}>Mais antigos</Link>}
          </nav>}
        </section>
      </aside>
    </div>
  </article></EdicaoTextoCartao>;
}
