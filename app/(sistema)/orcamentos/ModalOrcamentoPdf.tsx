'use client';

import { useEffect, useRef, useState } from 'react';
import { NumericFormat } from 'react-number-format';
import { FileDown, ImagePlus, X } from 'lucide-react';
import type { ItemOrcamento } from './utils/constants';
import { buscarVendedorPdf } from './actions';
import { formularioInicial, itensParaPdf, LIMITE_IMAGEM_ORCAMENTO, TIPOS_IMAGEM_ORCAMENTO, totaisOrcamento, validarOrcamentoFormal, type FormularioOrcamento } from '@/lib/orcamentoFormal';

interface Props {
  isOpen: boolean;
  itens: ItemOrcamento[];
  onClose: () => void;
  clienteInicial?: Pick<FormularioOrcamento, 'clienteNome' | 'clienteDocumento' | 'clienteContato'>;
  aoEditarCliente: (campo: 'clienteNome' | 'clienteDocumento' | 'clienteContato', valor: string) => void;
}

const moeda = (valor: number) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const classeInput = 'mt-1 w-full min-w-0 rounded-lg border border-line-strong bg-surface-soft p-2.5 outline-none focus:border-amber-400';

export default function ModalOrcamentoPdf({ isOpen, itens, onClose, aoEditarCliente, clienteInicial }: Props) {
  const [formulario, setFormulario] = useState<FormularioOrcamento>(() => ({ ...formularioInicial(), ...clienteInicial }));
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [imagem, setImagem] = useState<{ arquivo: Blob; url: string } | null>(null);
  const seletorImagem = useRef<HTMLInputElement>(null);
  const menuImagem = useRef<HTMLDetailsElement>(null);
  const itensPdf = itensParaPdf(itens);
  const totais = totaisOrcamento(itensPdf, formulario.desconto, formulario.frete, formulario.entradaPercentual);

  useEffect(() => () => { if (imagem) URL.revokeObjectURL(imagem.url); }, [imagem]);

  useEffect(() => {
    if (!isOpen) return;
    let ativo = true;
    buscarVendedorPdf().then(nome => {
      if (ativo) setFormulario(atual => atual.vendedor ? atual : { ...atual, vendedor: nome });
    }).catch(() => { /* The seller can be filled manually; the PDF endpoint also checks the session. */ });
    return () => { ativo = false; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const fechar = (event: KeyboardEvent) => { if (event.key === 'Escape' && !gerando) onClose(); };
    window.addEventListener('keydown', fechar);
    return () => window.removeEventListener('keydown', fechar);
  }, [isOpen, gerando, onClose]);

  function alterar<K extends keyof FormularioOrcamento>(campo: K, valor: FormularioOrcamento[K]) {
    setFormulario(atual => ({ ...atual, [campo]: valor }));
    if (typeof valor === 'string' && (campo === 'clienteNome' || campo === 'clienteDocumento' || campo === 'clienteContato')) {
      aoEditarCliente(campo, valor);
    }
    setMensagem('');
  }

  function baixar(arquivo: Blob, extensao: string) {
    const url = URL.createObjectURL(arquivo);
    const link = document.createElement('a');
    link.href = url;
    link.download = `orcamento-${formulario.referencia.replace(/[^a-zA-Z0-9_-]/g, '-')}.${extensao}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  async function solicitarPdf() {
    const dados = validarOrcamentoFormal({ ...formulario, itens: itensPdf });
    const form = new FormData();
    if (imagem) {
      form.append('orcamento', JSON.stringify(dados));
      form.append('imagem', imagem.arquivo, 'imagem-exemplo');
    }
    const resposta = await fetch('/api/orcamentos/pdf', {
      method: 'POST',
      ...(imagem ? { body: form } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) }),
    });
    if (!resposta.ok) {
      const erroResposta = await resposta.json();
      throw new Error(erroResposta.erro || 'Não foi possível gerar o orçamento.');
    }
    return resposta.blob();
  }

  function anexarImagem(arquivo: Blob) {
    setErro('');
    setMensagem('');
    if (!TIPOS_IMAGEM_ORCAMENTO.includes(arquivo.type) || !arquivo.size || arquivo.size > LIMITE_IMAGEM_ORCAMENTO) {
      setErro('Use uma imagem PNG, JPG ou WebP de até 5 MB.');
      return;
    }
    setImagem({ arquivo, url: URL.createObjectURL(arquivo) });
    if (menuImagem.current) menuImagem.current.open = false;
  }

  async function colarImagem() {
    try {
      for (const item of await navigator.clipboard.read()) {
        const tipo = item.types.find(tipo => TIPOS_IMAGEM_ORCAMENTO.includes(tipo));
        if (tipo) {
          anexarImagem(await item.getType(tipo));
          return;
        }
      }
      setErro('Copie uma imagem antes de colar.');
    } catch {
      setErro('Use Ctrl+V dentro do orçamento ou escolha Anexar arquivo.');
    }
  }

  async function gerar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (gerando) return;
    setErro('');
    setMensagem('');
    try {
      setGerando(true);
      baixar(await solicitarPdf(), 'pdf');
      setMensagem('PDF gerado! Confira o arquivo nos downloads do navegador.');
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível gerar o PDF. Tente novamente.');
    } finally {
      setGerando(false);
    }
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3 sm:p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="titulo-orcamento-pdf" className="modal-panel w-full max-w-3xl rounded-xl bg-surface shadow-xl"
        onPaste={event => {
          const arquivo = Array.from(event.clipboardData.files).find(file => file.type.startsWith('image/'));
          if (!arquivo || gerando) return;
          event.preventDefault();
          anexarImagem(arquivo);
        }}>
        <div className="flex items-center justify-between gap-3 border-b p-4 sm:px-6">
          <div>
            <h2 id="titulo-orcamento-pdf" className="text-lg font-bold text-primary-ink">Orçamento formal em PDF</h2>
            <p className="text-sm text-muted">Revise os dados e as condições antes de salvar.</p>
          </div>
          <button type="button" onClick={onClose} disabled={gerando} aria-label="Fechar orçamento em PDF" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-muted disabled:opacity-50"><X size={20} /></button>
        </div>
        <form onSubmit={gerar} className="p-4 sm:p-6">
          <fieldset disabled={gerando} className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-soft p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-gyn-acrilico.png" alt="Logo da GYN Acrílico" className="h-20 w-40 rounded bg-white object-contain" />
              <div className="text-right"><p className="font-bold text-primary-ink">GYN Acrílico</p><p className="text-sm text-muted">{itens.length} item(ns) no orçamento</p><p className="text-sm text-muted">Telefone / WhatsApp: 62 3945-0198</p></div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-secondary">Referência do orçamento<input required maxLength={60} value={formulario.referencia} onChange={e => alterar('referencia', e.target.value)} className={classeInput} /></label>
              <label className="block text-sm font-medium text-secondary">Vendedor<input required maxLength={120} value={formulario.vendedor} onChange={e => alterar('vendedor', e.target.value)} className={classeInput} /></label>
              <label className="block text-sm font-medium text-secondary">Data de emissão<input required type="date" value={formulario.emissao} onChange={e => alterar('emissao', e.target.value)} className={classeInput} /></label>
              <label className="block text-sm font-medium text-secondary">Validade (dias)<input required type="number" min="1" max="3650" step="1" value={formulario.validadeDias || ''} onChange={e => alterar('validadeDias', Number(e.target.value))} className={classeInput} /></label>
            </div>
            <section className="space-y-3">
              <h3 className="font-bold text-primary-ink">Cliente</h3>
              <label className="block text-sm font-medium text-secondary">Nome ou razão social<input required maxLength={160} value={formulario.clienteNome} onChange={e => alterar('clienteNome', e.target.value)} className={classeInput} /></label>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-secondary">CPF/CNPJ do cliente (opcional)<input maxLength={60} value={formulario.clienteDocumento} onChange={e => alterar('clienteDocumento', e.target.value)} className={classeInput} /></label>
                <label className="block text-sm font-medium text-secondary">Contato do cliente (opcional)<input maxLength={160} value={formulario.clienteContato} onChange={e => alterar('clienteContato', e.target.value)} placeholder="Telefone ou e-mail" className={classeInput} /></label>
              </div>
            </section>
            <section className="space-y-3">
              <h3 className="font-bold text-primary-ink">Condições comerciais</h3>
              <label className="block text-sm font-medium text-secondary">Condições de pagamento<textarea required maxLength={1200} rows={3} value={formulario.pagamento} onChange={e => alterar('pagamento', e.target.value)} className={classeInput} /></label>
              <label className="block text-sm font-medium text-secondary">Prazo de produção<textarea required maxLength={800} rows={2} value={formulario.prazo} onChange={e => alterar('prazo', e.target.value)} className={classeInput} /></label>
              <label className="block text-sm font-medium text-secondary">Retirada / entrega<textarea required maxLength={800} rows={2} value={formulario.entrega} onChange={e => alterar('entrega', e.target.value)} className={classeInput} /></label>
              <label className="block text-sm font-medium text-secondary">Observações (opcional)<textarea maxLength={2400} rows={3} value={formulario.observacoes} onChange={e => alterar('observacoes', e.target.value)} className={classeInput} /></label>
            </section>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block text-sm font-medium text-secondary">Desconto<NumericFormat value={formulario.desconto} onValueChange={v => alterar('desconto', v.floatValue ?? 0)} decimalSeparator="," thousandSeparator="." decimalScale={2} fixedDecimalScale prefix="R$ " allowNegative={false} inputMode="decimal" className={classeInput} /></label>
              <label className="block text-sm font-medium text-secondary">Frete / entrega<NumericFormat value={formulario.frete} onValueChange={v => alterar('frete', v.floatValue ?? 0)} decimalSeparator="," thousandSeparator="." decimalScale={2} fixedDecimalScale prefix="R$ " allowNegative={false} inputMode="decimal" className={classeInput} /></label>
              <label className="block text-sm font-medium text-secondary">Entrada (%)<input type="number" min="0" max="100" step="0.01" value={formulario.entradaPercentual} onChange={e => alterar('entradaPercentual', Number(e.target.value))} className={classeInput} /></label>
            </div>
            <div className="space-y-2 rounded-xl bg-surface-soft p-4 text-sm">
              <p className="flex flex-wrap justify-between gap-2"><span>Subtotal dos itens</span><strong>{moeda(totais.subtotal)}</strong></p>
              <p className="flex flex-wrap justify-between gap-2 text-success-ink"><span>Desconto</span><span>- {moeda(formulario.desconto)}</span></p>
              <p className="flex flex-wrap justify-between gap-2"><span>Frete / entrega</span><span>{moeda(formulario.frete)}</span></p>
              <p className="flex flex-wrap justify-between gap-2 border-t pt-2 text-lg font-bold text-primary-ink"><span>Total do orçamento</span><span>{moeda(totais.total)}</span></p>
              <p className="flex flex-wrap justify-between gap-2"><span>Entrada ({formulario.entradaPercentual}%)</span><strong>{moeda(totais.entrada)}</strong></p>
              <p className="flex flex-wrap justify-between gap-2"><span>Saldo na retirada</span><strong>{moeda(totais.saldo)}</strong></p>
            </div>
            {imagem && <div className="flex items-center gap-3 rounded-lg border border-line p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imagem.url} alt="Imagem de exemplo do material" className="h-16 w-24 rounded object-contain" />
              <span className="flex-1 text-sm">Imagem de exemplo</span>
              <button type="button" onClick={() => { setImagem(null); setErro(''); setMensagem(''); }} className="text-sm text-danger-ink">Remover</button>
            </div>}
            {erro && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">{erro}</p>}
            {mensagem && <p role="status" className="rounded-lg bg-success-soft p-3 text-sm text-success-ink">{mensagem}</p>}
            <div className="flex flex-wrap justify-end gap-3 border-t pt-4">
              <button type="button" onClick={onClose} className="min-h-11 rounded-lg bg-surface-muted px-4 py-2 font-semibold text-secondary">Fechar</button>
              <input hidden ref={seletorImagem} type="file" accept={TIPOS_IMAGEM_ORCAMENTO.join(',')} onChange={event => {
                const arquivo = event.target.files?.[0];
                event.target.value = '';
                if (arquivo) anexarImagem(arquivo);
              }} />
              <details ref={menuImagem} className="relative">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg border border-line-strong px-4 py-2 font-semibold text-secondary [&::-webkit-details-marker]:hidden"><ImagePlus size={18} />Colar ou anexar imagem</summary>
                <div className="absolute bottom-full right-0 z-10 mb-1 grid w-full gap-1 rounded-lg border border-line bg-surface p-1 shadow-lg">
                  <button type="button" onClick={() => void colarImagem()} className="rounded p-2 text-left text-sm hover:bg-surface-muted">Colar imagem</button>
                  <button type="button" onClick={() => seletorImagem.current?.click()} className="rounded p-2 text-left text-sm hover:bg-surface-muted">Anexar arquivo</button>
                </div>
              </details>
              <button type="submit" disabled={itens.length === 0} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 font-semibold text-white hover:bg-primary-hover disabled:opacity-50"><FileDown size={18} />{gerando ? 'Processando...' : 'Baixar PDF'}</button>
            </div>
          </fieldset>
        </form>
      </section>
    </div>
  );
}
