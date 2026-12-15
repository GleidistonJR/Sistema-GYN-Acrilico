'use client';

import { useEffect, useState, useTransition } from 'react';
import { MessageCircle, Pencil, Plus, Trash2, Users, X } from 'lucide-react';
import { exibirTelefone } from '@/lib/atendimento/regras';
import { alterarContatosPedido } from './acoesContatosPedido';

type Contato = { id: string; nome: string; telefone: string | null };
const campo = 'w-full rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm text-foreground';

export default function ContatosPedido({ cartao, contatos }: { cartao: string; contatos: Contato[] }) {
  const [modo, definirModo] = useState<'busca' | 'cadastro' | null>(null);
  const [busca, definirBusca] = useState('');
  const [resultados, definirResultados] = useState<Contato[]>([]);
  const [consulta, definirConsulta] = useState('');
  const [erroBusca, definirErroBusca] = useState('');
  const [erro, definirErro] = useState('');
  const [editando, definirEditando] = useState<string | null>(null);
  const [pendente, transicao] = useTransition();
  const termo = busca.trim();

  useEffect(() => {
    if (modo !== 'busca' || termo.length < 2) return;
    const controller = new AbortController();
    const espera = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ fila: 'todos', busca: termo });
        const resposta = await fetch('/api/atendimento/clientes?' + params, { signal: controller.signal });
        if (!resposta.ok) throw new Error();
        const { clientes } = await resposta.json();
        definirResultados(clientes);
        definirErroBusca('');
      } catch {
        if (controller.signal.aborted) return;
        definirResultados([]);
        definirErroBusca('Não foi possível buscar os contatos.');
      }
      definirConsulta(termo);
    }, 200);
    return () => {
      clearTimeout(espera);
      controller.abort();
    };
  }, [modo, termo]);

  const opcoes = resultados.filter(item => !contatos.some(contato => contato.id === item.id));
  function salvar(operacao: string, form = new FormData()) {
    definirErro('');
    form.set('operacao', operacao);
    transicao(async () => {
      try {
        const resultado = await alterarContatosPedido(cartao, form);
        definirErro(resultado.erro);
        if (!resultado.erro && operacao === 'renomear') definirEditando(null);
        if (!resultado.erro && (operacao === 'vincular' || operacao === 'cadastrar')) {
          definirModo(null);
          definirBusca('');
        }
      } catch {
        definirErro('Não foi possível salvar o vínculo. Tente novamente.');
      }
    });
  }

  return <section className="min-w-0 space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5 lg:min-h-36">
    <header className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-bold"><Users size={18} aria-hidden="true" /> Contatos do pedido</h2>
      <button type="button" aria-label={modo ? 'Fechar gerenciamento de contatos' : 'Adicionar contato ao pedido'}
        aria-expanded={Boolean(modo)} disabled={pendente} onClick={() => definirModo(modo ? null : 'busca')}
        className="grid size-8 place-items-center rounded-lg border border-line hover:bg-surface-muted">
        {modo ? <X size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
      </button>
    </header>
    {!contatos.length && <p className="text-sm text-muted">Nenhum contato vinculado.</p>}
    {!!contatos.length && <ul className="divide-y divide-line">
      {contatos.map(contato => <li key={contato.id} className="py-2">
        {editando === contato.id ? <form className="flex flex-wrap items-center gap-2" onSubmit={evento => {
          evento.preventDefault();
          if (pendente) return;
          const form = new FormData(evento.currentTarget);
          form.set('cliente', contato.id);
          salvar('renomear', form);
        }}>
          <input autoFocus name="nome" required maxLength={120} defaultValue={contato.nome}
            aria-label="Nome do contato" className={campo} />
          <button disabled={pendente} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-surface-muted">Salvar nome</button>
          <button type="button" disabled={pendente} className="px-2 py-1.5 text-sm text-muted"
            onClick={() => { definirEditando(null); definirErro(''); }}>Cancelar</button>
        </form> : <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 break-words text-sm">{contato.nome}
            {contato.telefone && <span className="block text-xs text-muted">{exibirTelefone(contato.telefone)}</span>}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <a href={'/atendimento?cliente=' + encodeURIComponent(contato.id)} target="_blank" rel="noopener noreferrer"
              aria-label={`Abrir conversa no Atendimento com ${contato.nome}`} title="Abrir conversa no Atendimento"
              className="grid size-8 place-items-center rounded-lg text-info-ink hover:bg-surface-muted"
              onClick={evento => {
                if (evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
                const janela = window.open('about:blank', '_blank', 'popup,width=1200,height=850');
                if (!janela) return;
                evento.preventDefault();
                janela.opener = null;
                janela.location.replace(evento.currentTarget.href);
              }}><MessageCircle size={16} aria-hidden="true" /></a>
            <button type="button" className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-muted"
              aria-label={`Editar nome de ${contato.nome}`} title="Editar nome" disabled={pendente}
              onClick={() => { definirEditando(contato.id); definirErro(''); }}><Pencil size={16} aria-hidden="true" /></button>
            <button type="button" className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-muted hover:text-danger-ink"
              aria-label={`Desvincular ${contato.nome}`} title="Desvincular deste pedido" disabled={pendente}
              onClick={() => {
                const form = new FormData();
                form.set('cliente', contato.id);
                salvar('remover', form);
              }}><Trash2 size={16} aria-hidden="true" /></button>
          </div>
        </div>}
      </li>)}
    </ul>}
    {modo === 'busca' && <div className="space-y-2">
      <input autoFocus type="search" aria-label="Buscar contato" placeholder="Buscar por nome ou telefone" className={campo}
        value={busca} onChange={evento => definirBusca(evento.target.value)} maxLength={120} />
      {termo.length >= 2 && <div className="max-h-48 overflow-auto" aria-live="polite">
        {consulta !== termo ? <p className="text-sm text-muted">Buscando…</p>
          : erroBusca || !opcoes.length ? <p className="text-sm text-muted">{erroBusca || 'Nenhum contato disponível.'}</p>
          : opcoes.map(contato => <button key={contato.id} type="button" disabled={pendente}
            className="block w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-muted"
            onClick={() => {
              const form = new FormData();
              form.set('cliente', contato.id);
              salvar('vincular', form);
            }}>{contato.nome}{contato.telefone && <span className="block text-xs text-muted">{exibirTelefone(contato.telefone)}</span>}</button>)}
      </div>}
      <button type="button" disabled={pendente} className="text-sm font-semibold text-info-ink hover:underline"
        onClick={() => definirModo('cadastro')}>Cadastrar novo contato</button>
    </div>}
    {modo === 'cadastro' && <form onSubmit={evento => {
      evento.preventDefault();
      if (!pendente) salvar('cadastrar', new FormData(evento.currentTarget));
    }} className="space-y-2">
      <input autoFocus name="nome" required maxLength={120} aria-label="Nome do novo contato" placeholder="Nome" className={campo} />
      <input type="tel" name="telefone" required maxLength={30} aria-label="Telefone do novo contato" placeholder="Telefone com DDD" className={campo} />
      <div className="flex flex-wrap gap-3">
        <button disabled={pendente} className="rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-surface-muted">Cadastrar e vincular</button>
        <button type="button" disabled={pendente} onClick={() => definirModo('busca')} className="text-sm text-muted hover:underline">Voltar à busca</button>
      </div>
    </form>}
    {pendente && <p role="status" className="text-sm text-muted">Salvando…</p>}
    {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
  </section>;
}
