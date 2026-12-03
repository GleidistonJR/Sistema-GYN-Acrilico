'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { mascararTelefone } from '@/lib/atendimento/regras';
import { ENDERECO_EMPRESA } from '@/lib/orcamentoFormal';

export type ClienteBling = { id: number; nome: string; documento: string; telefone: string };
const campo = 'min-h-10 w-full min-w-0 rounded-lg border border-line-strong bg-surface-soft px-3 py-2 text-sm';
const campoRotulo = 'grid gap-1 text-sm';
const normalizarDocumento = (valor: string) => valor.replace(/[./\s-]/g, '').toUpperCase();
const mascaraCep = (valor: string) => valor.replace(/\D/g, '').slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');

function mascararDocumento(valor: string, tipo: string) {
  if (tipo === 'J') {
    const partes = normalizarDocumento(valor).replace(/[^A-Z0-9]/g, '');
    return (partes.slice(0, 12) + partes.slice(12).replace(/\D/g, '').slice(0, 2))
      .replace(/^(.{2})(.)/, '$1.$2')
      .replace(/^(.{6})(.)/, '$1.$2')
      .replace(/^(.{10})(.)/, '$1/$2')
      .replace(/^(.{15})(.)/, '$1-$2');
  }
  return valor.replace(/\D/g, '').slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');
}
const rotaCadastro = '/api/orcamentos/venda/cliente';
type Consulta = { cliente?: ClienteBling; campos?: Record<string, unknown>; aviso?: string; erro?: string };

function preencher(form: HTMLFormElement, campos: Record<string, unknown>, antes?: FormData) {
  for (const [chave, valor] of Object.entries(campos)) {
    const input = form.elements.namedItem(chave);
    if (!(input instanceof HTMLInputElement) || typeof valor !== 'string' || !valor.trim()) continue;
    if (antes && input.value !== antes.get(chave)) continue;
    const formatado = chave === 'cep' ? mascaraCep(valor) : chave === 'telefone' ? mascararTelefone(valor) : valor;
    input.value = formatado.slice(0, input.maxLength);
  }
}

async function consultar(dados: object, signal: AbortSignal): Promise<Consulta> {
  const resposta = await fetch(rotaCadastro, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados), signal,
  });
  return resposta.json();
}

export default function ModalClienteBling({ nome, telefone, documentoInicial = '', fechar, aoSalvar }: {
  nome: string;
  telefone: string;
  documentoInicial?: string;
  fechar: () => void;
  aoSalvar: (cliente: ClienteBling, existente: boolean) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const formulario = useRef<HTMLFormElement>(null);
  const enviando = useRef(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [tipo, setTipo] = useState(() => normalizarDocumento(documentoInicial).length > 11 ? 'J' : 'F');
  const [documento, setDocumento] = useState(() => mascararDocumento(documentoInicial, tipo));
  const [cep, setCep] = useState('');
  const [usouEnderecoEmpresa, setUsouEnderecoEmpresa] = useState(false);
  const [resultadoDocumento, setResultadoDocumento] = useState<Consulta & { chave: string }>();
  const [resultadoCep, setResultadoCep] = useState<{ chave: string; mensagem: string }>();
  const chaveDocumento = normalizarDocumento(documento);
  const documentoCompleto = (tipo === 'F' ? /^\d{11}$/ : /^[A-Z0-9]{12}\d{2}$/).test(chaveDocumento);
  const consultaDocumento = resultadoDocumento?.chave === chaveDocumento ? resultadoDocumento : undefined;
  const [indicador, setIndicador] = useState('9');
  useEffect(() => {
    const dialogo = modal.current;
    dialogo?.showModal();
    return () => dialogo?.close();
  }, []);

  useEffect(() => {
    if (!documentoCompleto || !formulario.current) return;
    const form = formulario.current;
    const antes = new FormData(form);
    const controle = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const dados = await consultar({ consulta: 'documento', documento: chaveDocumento }, controle.signal);
        if (controle.signal.aborted) return;
        if (dados.campos) preencher(form, dados.campos, antes);
        setResultadoDocumento({ ...dados, chave: chaveDocumento });
      } catch {
        if (!controle.signal.aborted) setResultadoDocumento({ chave: chaveDocumento, erro: 'Não foi possível verificar o cadastro no Bling.' });
      }
    }, 300);
    return () => { window.clearTimeout(timer); controle.abort(); };
  }, [chaveDocumento, documentoCompleto]);

  useEffect(() => {
    if (cep.length !== 8 || !formulario.current) return;
    const form = formulario.current;
    const antes = new FormData(form);
    const controle = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const dados = await consultar({ consulta: 'cep', cep }, controle.signal);
        if (controle.signal.aborted) return;
        if (dados.campos) preencher(form, dados.campos, antes);
        setResultadoCep({ chave: cep, mensagem: dados.erro || 'Endereço consultado. Confira e informe o número.' });
      } catch {
        if (!controle.signal.aborted) setResultadoCep({ chave: cep, mensagem: 'Não foi possível consultar o CEP.' });
      }
    }, 300);
    return () => { window.clearTimeout(timer); controle.abort(); };
  }, [cep]);

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando.current) return;
    const dados = Object.fromEntries(new FormData(evento.currentTarget));
    const enderecoEmpresa = usouEnderecoEmpresa && Object.entries(ENDERECO_EMPRESA).every(([chave, valor]) => dados[chave] === valor);
    enviando.current = true;
    setSalvando(true);
    setErro('');
    try {
      const resposta = await fetch(rotaCadastro, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...dados, enderecoEmpresa }),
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
    <form ref={formulario} onSubmit={salvar}>
      <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
        <h2 id="titulo-cadastrar-cliente-bling" className="text-xl font-bold">Cadastrar cliente no Bling</h2>
        <button type="button" disabled={salvando} onClick={fechar} aria-label="Fechar cadastro" className="rounded-lg p-2 hover:bg-surface-hover disabled:opacity-50"><X size={20} /></button>
      </header>
      <fieldset disabled={salvando} className="space-y-4 p-5 disabled:opacity-60">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={campoRotulo}>Tipo de pessoa<select name="tipo" className={campo} value={tipo} onChange={e => {
            setTipo(e.target.value);
            setDocumento(mascararDocumento(documento, e.target.value));
          }}>
            <option value="F">Pessoa física</option><option value="J">Pessoa jurídica</option>
          </select></label>
          <label className={campoRotulo}>{tipo === 'J' ? 'CNPJ' : 'CPF'}<input name="documento" className={campo} required
            inputMode={tipo === 'J' ? 'text' : 'numeric'} placeholder={tipo === 'J' ? '00.000.000/0000-00' : '000.000.000-00'}
            value={documento} onChange={e => {
              const valor = e.target.value;
              const caracteres = normalizarDocumento(valor).replace(/[^A-Z0-9]/g, '');
              const tipoAtual = caracteres.length > 11 || /[A-Z]/.test(caracteres) ? 'J' : tipo;
              setTipo(tipoAtual);
              setDocumento(mascararDocumento(valor, tipoAtual));
            }} /></label>
          {documentoCompleto && <div className="space-y-2 text-sm sm:col-span-2" aria-live="polite">
            {consultaDocumento?.cliente ? <>
              <p className="text-success-ink">Já cadastrado no Bling como <strong>{consultaDocumento.cliente.nome}</strong>.</p>
              <button type="button" className="rounded-lg border border-line px-3 py-2 font-semibold text-primary-ink"
                onClick={() => {
                  const cadastro = consultaDocumento.cliente;
                  const telefoneDigitado = formulario.current ? String(new FormData(formulario.current).get('telefone') ?? '') : telefone;
                  if (cadastro) aoSalvar({ ...cadastro, telefone: cadastro.telefone || telefoneDigitado }, true);
                }}>Usar cadastro existente</button>
            </> : <p className={consultaDocumento?.erro ? 'text-warning-ink' : 'text-muted'}>
              {consultaDocumento ? consultaDocumento.erro || ['Documento ainda não cadastrado no Bling.', consultaDocumento.campos ? 'Confira os dados preenchidos pelo CNPJ.' : consultaDocumento.aviso].filter(Boolean).join(' ') : 'Verificando no Bling…'}
            </p>}
          </div>}
          <label className={campoRotulo}>{tipo === 'J' ? 'Razão social' : 'Nome completo'}<input name="nome" className={campo} required maxLength={120} defaultValue={nome} /></label>
          <label className={campoRotulo}>Telefone com DDD<input name="telefone" type="tel" className={campo} required maxLength={24}
            placeholder="(00) 00000-0000" defaultValue={mascararTelefone(telefone)}
            onChange={e => { e.currentTarget.value = mascararTelefone(e.currentTarget.value); }} /></label>
          <label className={campoRotulo}>E-mail (opcional)<input name="email" type="email" className={campo} maxLength={120} /></label>
          <label className={campoRotulo}>Contribuinte de ICMS<select name="indicadorIe" className={campo} value={indicador} onChange={e => setIndicador(e.target.value)}>
            <option value="9">Não contribuinte</option><option value="1">Contribuinte</option><option value="2">Isento</option>
          </select></label>
          {indicador === '1' && <label className={campoRotulo}>Inscrição estadual<input name="ie" className={campo} required maxLength={25} /></label>}
        </div>
        <fieldset className="grid grid-cols-2 gap-3" onChange={() => setUsouEnderecoEmpresa(false)}>
          <legend className="mb-2 font-semibold">Endereço</legend>
          <div className="col-span-2">
            <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm font-semibold text-primary-ink hover:bg-surface-hover" onClick={() => {
              if (formulario.current) preencher(formulario.current, ENDERECO_EMPRESA);
              setCep('');
              setUsouEnderecoEmpresa(true);
            }}>Usar endereço da empresa</button>
            {usouEnderecoEmpresa && <p className="mt-2 text-xs text-muted">Endereço da loja usado para cadastro. Confirme o endereço do cliente antes de usar para entrega.</p>}
          </div>
          <label className={campoRotulo}>CEP<input name="cep" className={campo} required maxLength={9} inputMode="numeric" placeholder="00000-000"
            onChange={e => {
              e.currentTarget.value = mascaraCep(e.currentTarget.value);
              setCep(e.currentTarget.value.replace('-', ''));
            }} /></label>
          <label className={campoRotulo}>UF<input name="uf" className={`${campo} uppercase`} required maxLength={2} placeholder="GO" /></label>
          {cep.length === 8 && <p role="status" className="col-span-2 text-xs text-muted">{resultadoCep?.chave === cep ? resultadoCep.mensagem : 'Consultando CEP…'}</p>}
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
        <button type="submit" disabled={salvando || (!!consultaDocumento?.cliente && documentoCompleto)} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50">
          {salvando ? 'Salvando…' : 'Salvar cliente'}
        </button>
      </footer>
    </form>
  </dialog>;
}
