'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';

export type ClienteBling = { id: number; nome: string; documento: string; telefone: string };
const campo = 'min-h-10 w-full min-w-0 rounded-lg border border-line-strong bg-surface-soft px-3 py-2 text-sm';
const campoRotulo = 'grid gap-1 text-sm';

export default function ModalClienteBling({ nome, telefone, fechar, aoSalvar }: {
  nome: string;
  telefone: string;
  fechar: () => void;
  aoSalvar: (cliente: ClienteBling, existente: boolean) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const enviando = useRef(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [tipo, setTipo] = useState('F');
  const [indicador, setIndicador] = useState('9');
  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando.current) return;
    const dados = Object.fromEntries(new FormData(evento.currentTarget));
    enviando.current = true;
    setSalvando(true);
    setErro('');
    try {
      const resposta = await fetch('/api/orcamentos/venda/cliente', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
      });
      const resultado = await resposta.json();
      if (!resposta.ok) {
        setErro(resultado.erro || 'Não foi possível cadastrar o cliente no Bling.');
        return;
      }
      aoSalvar(resultado.cliente, resultado.existente === true);
    } catch {
      setErro('O Bling não confirmou o cadastro. Busque pelo CPF ou CNPJ antes de tentar novamente.');
    } finally {
      enviando.current = false;
      setSalvando(false);
    }
  }

  return <dialog ref={modal} aria-labelledby="titulo-cadastrar-cliente-bling"
    onCancel={evento => { evento.preventDefault(); if (!enviando.current) fechar(); }}
    className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-2xl border border-line bg-surface text-foreground shadow-2xl backdrop:bg-black/55">
    <form onSubmit={salvar}>
      <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
        <h2 id="titulo-cadastrar-cliente-bling" className="text-xl font-bold">Cadastrar cliente no Bling</h2>
        <button type="button" disabled={salvando} onClick={fechar} aria-label="Fechar cadastro" className="rounded-lg p-2 hover:bg-surface-hover disabled:opacity-50"><X size={20} /></button>
      </header>
      <fieldset disabled={salvando} className="space-y-4 p-5 disabled:opacity-60">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={campoRotulo}>Tipo de pessoa<select name="tipo" className={campo} value={tipo} onChange={e => setTipo(e.target.value)}>
            <option value="F">Pessoa física</option><option value="J">Pessoa jurídica</option>
          </select></label>
          <label className={campoRotulo}>{tipo === 'J' ? 'CNPJ' : 'CPF'}<input name="documento" className={campo} required maxLength={24} /></label>
          <label className={campoRotulo}>{tipo === 'J' ? 'Razão social' : 'Nome completo'}<input name="nome" className={campo} required maxLength={120} defaultValue={nome} /></label>
          <label className={campoRotulo}>Telefone com DDD<input name="telefone" type="tel" className={campo} required maxLength={24} defaultValue={telefone} /></label>
          <label className={campoRotulo}>E-mail (opcional)<input name="email" type="email" className={campo} maxLength={120} /></label>
          <label className={campoRotulo}>Contribuinte de ICMS<select name="indicadorIe" className={campo} value={indicador} onChange={e => setIndicador(e.target.value)}>
            <option value="9">Não contribuinte</option><option value="1">Contribuinte</option><option value="2">Isento</option>
          </select></label>
          {indicador === '1' && <label className={campoRotulo}>Inscrição estadual<input name="ie" className={campo} required maxLength={25} /></label>}
        </div>
        <fieldset className="grid grid-cols-2 gap-3">
          <legend className="mb-2 font-semibold">Endereço</legend>
          <label className={campoRotulo}>CEP<input name="cep" className={campo} required maxLength={9} /></label>
          <label className={campoRotulo}>UF<input name="uf" className={`${campo} uppercase`} required maxLength={2} placeholder="GO" /></label>
          <label className={`${campoRotulo} col-span-2`}>Logradouro<input name="endereco" className={campo} required maxLength={120} /></label>
          <label className={campoRotulo}>Número<input name="numero" className={campo} required maxLength={15} /></label>
          <label className={campoRotulo}>Complemento (opcional)<input name="complemento" className={campo} maxLength={80} /></label>
          <label className={campoRotulo}>Bairro<input name="bairro" className={campo} required maxLength={80} /></label>
          <label className={campoRotulo}>Cidade<input name="municipio" className={campo} required maxLength={80} /></label>
        </fieldset>
        <label className={campoRotulo}>Informações de contato (opcional)<input name="informacoesContato" className={campo} maxLength={250} /></label>
      </fieldset>
      {erro && <p role="alert" className="px-5 pb-4 text-sm text-danger-ink">{erro}</p>}
      <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4">
        <button type="button" onClick={fechar} disabled={salvando} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold disabled:opacity-50">Cancelar</button>
        <button type="submit" disabled={salvando} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50">
          {salvando ? 'Salvando…' : 'Salvar cliente'}
        </button>
      </footer>
    </form>
  </dialog>;
}
