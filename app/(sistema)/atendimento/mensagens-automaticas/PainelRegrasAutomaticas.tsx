'use client';

import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { Bot, Clock, Pencil, Plus, X } from 'lucide-react';
import { ativarRegraAutomatica, salvarRegraAutomatica } from './actions';

type Regra = {
  id: string; nome: string; texto: string; ativa: boolean; dias: number[]; horarioInicio: string; horarioFim: string;
  dataInicio: string | null; dataFim: string | null; prioridade: number; intervaloHoras: number;
};
const dias = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const campo = 'mt-1 min-h-10 w-full min-w-0 rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm';
const botao = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-surface-muted disabled:opacity-50';
const dataBr = (data: string) => data.split('-').reverse().join('/');

function Editor({ regra, fechar }: { regra: Regra | null; fechar: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const emCurso = useRef(false);
  const [pendente, setPendente] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);
  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (emCurso.current) return;
    emCurso.current = true;
    setPendente(true);
    setErro('');
    const dados = new FormData(evento.currentTarget);
    try {
      const resultado = await salvarRegraAutomatica(regra?.id ?? null, dados);
      if (resultado.erro) setErro(resultado.erro);
      else fechar();
    } catch { setErro('Não foi possível salvar a mensagem.'); }
    finally { emCurso.current = false; setPendente(false); }
  }
  const cancelar = () => { if (!emCurso.current) fechar(); };
  return <dialog ref={modal} aria-labelledby="titulo-regra" onCancel={e => { e.preventDefault(); cancelar(); }}
    className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-xl border border-line bg-surface text-foreground shadow-xl backdrop:bg-black/60">
    <form onSubmit={salvar}>
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-3">
        <h2 id="titulo-regra" className="text-lg font-bold">{regra ? 'Editar mensagem automática' : 'Nova mensagem automática'}</h2>
        <button type="button" aria-label="Fechar" onClick={cancelar} className="rounded-md p-2 hover:bg-surface-muted"><X size={18} /></button>
      </header>
      <fieldset disabled={pendente} className="space-y-4 p-5">
        <label className="block text-sm font-medium">Nome da regra<input autoFocus required name="nome" maxLength={100} defaultValue={regra?.nome} placeholder="Ex. Fora do expediente" className={campo} /></label>
        <label className="block text-sm font-medium">Mensagem enviada ao cliente<textarea required name="texto" rows={5} maxLength={4000} defaultValue={regra?.texto} placeholder="Olá! Agradecemos seu contato..." className={campo} /></label>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Dias da semana</legend>
          <div className="flex flex-wrap gap-2">
            {dias.map((nome, i) => <label key={nome} className="flex min-w-14 cursor-pointer items-center justify-center gap-1 rounded-md border border-line px-2 py-2 text-xs has-checked:border-info-ink has-checked:bg-info-soft">
              <input type="checkbox" name="dia" value={i} defaultChecked={regra ? regra.dias.includes(i) : true} />{nome}
            </label>)}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-medium">Horário inicial<input required type="time" name="horarioInicio" defaultValue={regra?.horarioInicio ?? '18:00'} className={campo} /></label>
          <label className="text-sm font-medium">Horário final<input required type="time" name="horarioFim" defaultValue={regra?.horarioFim ?? '08:00'} className={campo} /></label>
        </div>
        <p className="text-xs text-muted">Horários de Brasília. Um intervalo de 18h a 8h atravessa a madrugada. Horários iguais valem o dia inteiro.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-medium">Data inicial (opcional)<input type="date" name="dataInicio" defaultValue={regra?.dataInicio ?? ''} className={campo} /></label>
          <label className="text-sm font-medium">Data final (opcional)<input type="date" name="dataFim" defaultValue={regra?.dataFim ?? ''} className={campo} /></label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-medium">Prioridade<input required type="number" min={0} max={100} name="prioridade" defaultValue={regra?.prioridade ?? 10} className={campo} /></label>
          <label className="text-sm font-medium">Repetir após (horas)<input required type="number" min={1} max={168} name="intervaloHoras" defaultValue={regra?.intervaloHoras ?? 12} className={campo} /></label>
        </div>
        <p className="text-xs text-muted">Em horários sobrepostos, prevalece a regra com maior prioridade. O intervalo limita a frequência por cliente e por mensagem.</p>
        <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" name="ativa" defaultChecked={regra?.ativa ?? false} /> Mensagem ativa</label>
        {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
      </fieldset>
      <footer className="sticky bottom-0 flex justify-end gap-2 border-t border-line bg-surface p-4">
        <button type="button" disabled={pendente} className={botao} onClick={cancelar}>Cancelar</button>
        <button type="submit" disabled={pendente} className={`${botao} bg-info-soft text-info-ink`}>{pendente ? 'Salvando…' : 'Salvar'}</button>
      </footer>
    </form>
  </dialog>;
}

export default function PainelRegrasAutomaticas({ regras }: { regras: Regra[] }) {
  const [editor, setEditor] = useState<Regra | null>();
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState('');
  return <section className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Bot size={24} aria-hidden="true" /> Mensagens automáticas</h1>
        <p className="text-sm text-muted">Responda novas mensagens do WhatsApp conforme os horários configurados.</p>
      </div>
      <button type="button" onClick={() => setEditor(null)} className={`${botao} bg-info-soft text-info-ink`}><Plus size={17} /> Nova mensagem</button>
    </header>
    {erro && <p role="alert" className="text-sm text-danger-ink">{erro}</p>}
    {!regras.length && <div className="rounded-xl border border-line bg-surface p-6 text-center text-sm text-muted">Nenhuma mensagem automática cadastrada.</div>}
    <div className="grid gap-3 sm:grid-cols-2">
      {regras.map(regra => <article key={regra.id} className="space-y-3 rounded-xl border border-line bg-surface p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 wrap-anywhere font-semibold">{regra.nome}</h2>
          <button type="button" role="switch" aria-checked={regra.ativa} aria-label={`Ativar mensagem ${regra.nome}`}
            disabled={pendente} onClick={() => {
              setErro('');
              iniciar(async () => {
                try { const resultado = await ativarRegraAutomatica(regra.id, !regra.ativa); setErro(resultado.erro); }
                catch { setErro('Não foi possível alterar a mensagem.'); }
              });
            }} className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${regra.ativa ? 'bg-success-soft text-success-ink' : 'bg-surface-muted text-muted'}`}>{regra.ativa ? 'Ativa' : 'Desativada'}</button>
        </div>
        <p className="whitespace-pre-wrap wrap-anywhere rounded-lg bg-surface-soft p-3 text-sm">{regra.texto}</p>
        <div className="space-y-1 text-xs text-muted">
          <p className="flex items-center gap-1"><Clock size={14} aria-hidden="true" /> {regra.horarioInicio === regra.horarioFim ? 'Dia inteiro' : `${regra.horarioInicio} às ${regra.horarioFim}`} · {dias.filter((_, i) => regra.dias.includes(i)).join(', ')}</p>
          {(regra.dataInicio || regra.dataFim) && <p>{regra.dataInicio ? `De ${dataBr(regra.dataInicio)}` : 'Sem início definido'}{regra.dataFim ? ` até ${dataBr(regra.dataFim)}` : ' · sem data final'}</p>}
          <p>Prioridade {regra.prioridade} · intervalo de {regra.intervaloHoras} h por cliente</p>
        </div>
        <button type="button" className={botao} onClick={() => setEditor(regra)}><Pencil size={15} /> Editar</button>
      </article>)}
    </div>
    {editor !== undefined && <Editor regra={editor} fechar={() => setEditor(undefined)} />}
  </section>;
}
