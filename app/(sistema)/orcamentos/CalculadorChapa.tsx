"use client";

import React, { useState, useCallback, useMemo, useRef } from 'react';
import { formularioInicial, itensParaPdf, validarOrcamentoFormal, type FormularioOrcamento } from '@/lib/orcamentoFormal';
import { ANEXO_ORCAMENTO, IMAGEM_ORCAMENTO, LIMITE_ORCAMENTO_EDITAVEL, LIMITE_PDF_IMPORTADO, type OrcamentoEditavel } from '@/lib/orcamentoEditavel';
import { useDadosAtualizados } from '@/lib/useDadosAtualizados';
import { ItemOrcamento } from './utils/constants';
import MenuLateral from './MenuLateral';
import FormEspecificacoes from './FormEspecificacoes';
import ResumoOrcamento from './ResumoOrcamento';
import { calcularOrcamentoItem, ResultadoCalculo } from './utils/calculos';
import ModalItemPersonalizado from './ModalItemPersonalizado';
import { criarItemPersonalizado } from './utils/itemPersonalizado';
import ModalOrcamentoPdf from './ModalOrcamentoPdf';
import { buscarVendedorPdf } from './actions';
import ModalGerarVenda from './ModalGerarVenda';
import { renomearItem } from './utils/nomeItem';
import { alterarTotalItem, itensConsolidados, moverLinhaOrcamento, totalItens, type GrupoOrcamento } from './utils/gruposOrcamento';

type ClienteOrcamento = { clienteNome: string; clienteDocumento: string; clienteContato: string };

export default function CalculadorChapa({ clienteInicial, aoGerarVenda }: {
  clienteInicial?: ClienteOrcamento;
  aoGerarVenda?: (itens: ItemOrcamento[], cliente: ClienteOrcamento) => void;
}) {
  const compacto = !!aoGerarVenda;
  // 1. Estados de Controle de Interface
  const [isOpen, setIsOpen] = useState(false);
  const [copiado, setCopiado] = useState(false);

  // 2. Estados do Formulário de Especificações
  const [modoCalculoInp, setModoCalculoInp] = useState('corte');
  const [tipoDeChapaInp, setTipoDeChapaInp] = useState('Acrílico');
  const [corChapaAcrilicoInp, setCorChapaAcrilicoInp] = useState('Cristal');
  const [espessuraChapaInp, setEspessuraChapaInp] = useState('2');

  const [comprimentoInp, setComprimentoInp] = useState('0');
  const [larguraInp, setLarguraInp] = useState('0');
  const [profundidadeInp, setProfundidadeInp] = useState('0');

  const [tipoTampaCaixaInp, setTipoTampaCaixaInp] = useState('semTampa');
  const [qtdItemInp, setQtdItemInp] = useState(1);

  // Item escolhido diretamente pelo nome (ex.: categoria "Personalização")
  const [materialId, setMaterialId] = useState('');

  // 3. Estados das Taxas
  const [impostoInp, setImpostoInp] = useState(true);
  const [maoDeObraInp, setMaoDeObraInp] = useState(true);
  const [projetoInp, setProjetoInp] = useState(true);
  const [especialInp, setEspecialInp] = useState(false);

  // Os itens já adicionados são preservados como o orçamento montado pelo usuário.
  const [itens, setItens] = useState<ItemOrcamento[]>([]);
  const [grupos, setGrupos] = useState<GrupoOrcamento[]>([]);
  const [itemEditandoId, setItemEditandoId] = useState<string | null>(null);
  const [personalizadoAberto, setPersonalizadoAberto] = useState(false);
  const [personalizadoEditando, setPersonalizadoEditando] = useState<ItemOrcamento | null>(null);
  const [pdfAberto, setPdfAberto] = useState(false);
  const pdfEmAndamento = useRef(false);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [importandoPdf, setImportandoPdf] = useState(false);
  const [versaoOrcamento, setVersaoOrcamento] = useState(0);
  const [avisoPdf, setAvisoPdf] = useState('');
  const [erroPdf, setErroPdf] = useState('');
  const [imagemPdf, setImagemPdf] = useState<{ arquivo: Blob; url: string } | null>(null);
  const [formularioPdf, setFormularioPdf] = useState<FormularioOrcamento>(() => ({
    ...formularioInicial(), ...clienteInicial,
    clienteNome: clienteInicial?.clienteNome.trim() || 'Consumidor Final',
  }));
  const [vendaAberta, setVendaAberta] = useState(false);
  const [itensVenda, setItensVenda] = useState<ItemOrcamento[] | null>(null);
  const [versaoVenda, setVersaoVenda] = useState(0);
  const [clienteOrcamento, setClienteOrcamento] = useState(clienteInicial ?? { clienteNome: '', clienteDocumento: '', clienteContato: '' });
  const consolidados = itensConsolidados(itens, grupos);

  function editarInformacoesPdf() {
    setPdfAberto(true);
    if (!formularioPdf.vendedor) void buscarVendedorPdf().then(vendedor => {
      setFormularioPdf(atual => atual.vendedor ? atual : { ...atual, vendedor });
    }).catch(() => { /* O campo permanece disponível para preenchimento manual. */ });
  }

  async function salvarPdf() {
    if (pdfEmAndamento.current || !consolidados.length) return;
    pdfEmAndamento.current = true;
    setGerandoPdf(true);
    setErroPdf('');
    try {
      const vendedor = formularioPdf.vendedor.trim() || await buscarVendedorPdf();
      const dados = validarOrcamentoFormal({ ...formularioPdf, vendedor, itens: itensParaPdf(consolidados) });
      const json = JSON.stringify({ ...dados, editavel: { itens, grupos } });
      const form = new FormData();
      if (imagemPdf) {
        form.append('orcamento', json);
        form.append('imagem', imagemPdf.arquivo, 'imagem-exemplo');
      }
      const resposta = await fetch('/api/orcamentos/pdf', {
        method: 'POST',
        ...(imagemPdf ? { body: form } : { headers: { 'Content-Type': 'application/json' }, body: json }),
      });
      if (!resposta.ok) {
        const falha = await resposta.json().catch(() => null);
        throw new Error(falha?.erro || 'Não foi possível gerar o orçamento.');
      }
      const url = URL.createObjectURL(await resposta.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `orcamento-${dados.referencia.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setFormularioPdf(atual => atual.vendedor ? atual : { ...atual, vendedor });
    } catch (falha) {
      setErroPdf(falha instanceof Error ? falha.message : 'Não foi possível gerar o orçamento.');
    } finally {
      pdfEmAndamento.current = false;
      setGerandoPdf(false);
    }
  }

  async function importarPdf(arquivo: File) {
    if (pdfEmAndamento.current) return;
    setErroPdf('');
    setAvisoPdf('');
    if (!arquivo.size || arquivo.size > LIMITE_PDF_IMPORTADO) {
      setErroPdf('Selecione um PDF de até 16 MB.');
      return;
    }
    pdfEmAndamento.current = true;
    setImportandoPdf(true);
    try {
      const moduloPdf = '/pdf.min.mjs';
      const pdfjs: typeof import('pdfjs-dist') = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ moduloPdf);
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      const tarefa = pdfjs.getDocument({ data: await arquivo.arrayBuffer(), isEvalSupported: false });
      let anexos;
      try {
        anexos = await (await tarefa.promise).getAttachments();
      } finally {
        await tarefa.destroy();
      }
      const protegido = anexos?.[ANEXO_ORCAMENTO]?.content;
      if (!protegido || protegido.length > LIMITE_ORCAMENTO_EDITAVEL * 2) {
        throw new Error('Este PDF não contém um orçamento editável. Use um PDF salvo pelo sistema com a opção de importação.');
      }
      const resposta = await fetch('/api/orcamentos/pdf', {
        method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(protegido),
      });
      if (!resposta.ok) throw new Error((await resposta.json().catch(() => null))?.erro || 'Não foi possível importar o orçamento.');
      const { itens, grupos, formulario }: OrcamentoEditavel = await resposta.json();
      if (consolidados.length && !window.confirm('Substituir o orçamento aberto pelo orçamento deste PDF?')) return;
      const foto = anexos?.[IMAGEM_ORCAMENTO]?.content;
      const imagem = foto?.[0] === 0xff && foto[1] === 0xd8
        ? new Blob([new Uint8Array(foto)], { type: 'image/jpeg' }) : null;
      setItens(itens);
      setGrupos(grupos);
      setFormularioPdf(formulario);
      setClienteOrcamento({ clienteNome: formulario.clienteNome, clienteContato: formulario.clienteContato, clienteDocumento: formulario.clienteDocumento });
      setImagemPdf(imagem ? { arquivo: imagem, url: URL.createObjectURL(imagem) } : null);
      setItemEditandoId(null);
      setItensVenda(null);
      setQtdItemInp(1);
      setCopiado(false);
      setVersaoOrcamento(n => n + 1);
      setAvisoPdf(`Orçamento ${formulario.referencia} importado.`);
    } catch (falha) {
      setErroPdf(falha instanceof Error ? falha.message : 'Não foi possível ler este PDF.');
    } finally {
      pdfEmAndamento.current = false;
      setImportandoPdf(false);
    }
  }

  function prepararVenda() {
    setItensVenda(itensConsolidados(itens, []));
    setVersaoVenda(atual => atual + 1);
    setVendaAberta(true);
  }

  function salvarPersonalizado(titulo: string, valor: number, quantidade: number) {
    const id = personalizadoEditando?.id ?? globalThis.crypto?.randomUUID?.()
      ?? `personalizado-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const item = criarItemPersonalizado(titulo, valor, id, quantidade);
    setItens(atuais => personalizadoEditando
      ? atuais.map(atual => atual.id === item.id ? { ...item, grupoId: atual.grupoId } : atual)
      : [...atuais, item]);
    setPersonalizadoAberto(false);
    setPersonalizadoEditando(null);
  }

  // Somente a prévia do próximo item consulta os preços atuais.
  const parametrosCalculo = useMemo(() => ({
    modoCalculo: modoCalculoInp,
    tipoMaterial: tipoDeChapaInp,
    corChapa: corChapaAcrilicoInp,
    espessuraChapa: espessuraChapaInp,
    comprimentoInp,
    larguraInp,
    profundidadeInp,
    tipoTampaCaixaInp,
    quantidade: qtdItemInp,
    materialId,
    temImposto: impostoInp,
    temMaoDeObra: maoDeObraInp,
    temProjeto: projetoInp,
    temEspecial: especialInp,
  }), [modoCalculoInp, tipoDeChapaInp, corChapaAcrilicoInp, espessuraChapaInp,
    comprimentoInp, larguraInp, profundidadeInp, tipoTampaCaixaInp, qtdItemInp,
    materialId, impostoInp, maoDeObraInp, projetoInp, especialInp]);

  const chaveCalculo = JSON.stringify(parametrosCalculo);
  const buscarCalculo = useCallback(async () => ({
    ...await calcularOrcamentoItem(parametrosCalculo),
    chave: JSON.stringify(parametrosCalculo),
  }), [parametrosCalculo]);
  const { dados: calculoAtual, erro: erroCalculo } = useDadosAtualizados<ResultadoCalculo & { chave: string }>(buscarCalculo, {
    areaChapa: 0,
    valorBaseUnitario: 0,
    valorMaterial: 0,
    valorTotalItem: 0,
    minutosCorte: 0,
    segundosCorte: 0,
    porcentagemAcumulada: 0,
    txtItem: '',
    chave: '',
  });
  const calculoPendente = calculoAtual.chave !== chaveCalculo;

  const handleCopiarOrcamento = () => {
    const textoFinal = `*ORÇAMENTO GOIÂNIA ACRÍLICO*\n-------------------------------------\n${consolidados.map(i => i.descricaoTexto).join('\n\n')}\n-------------------------------------\n*TOTAL: R$ ${valorTotalOrcamento.toFixed(2)}*\n\n*ENTRADA: R$ ${(valorTotalOrcamento / 2).toFixed(2)}*\n\nTempo médio para ser produzido de *7 dias úteis após aprovação do projeto*.\nPara início da produção é solicitado 50% do valor antecipado e o restante no ato da retirada.\nForma de pagamento: Dinheiro, PIX ou cartão de crédito em 2x, e débito.\nRetirar na loja, não estamos fazendo entrega.`;
    navigator.clipboard.writeText(textoFinal).then(() => {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    });
  };

  function CarregarEdicao(id: string) {
    const itemModificando = itens.find(item => item.id === id);
    if (itemModificando?.modoCalculo === 'custom') {
      setPersonalizadoEditando({ ...itemModificando, valorMaterial: itemModificando.valorBaseUnitario });
      setPersonalizadoAberto(true);
      return;
    }

    if (itemModificando) {
      setItemEditandoId(id);
      setModoCalculoInp(String(itemModificando.modoCalculo));
      setTipoDeChapaInp(String(itemModificando.tipoDeChapa));
      setCorChapaAcrilicoInp(String(itemModificando.corChapa));
      setEspessuraChapaInp(String(itemModificando.espessuraChapa));
      setComprimentoInp(String(itemModificando.larguraChapa));
      setLarguraInp(String(itemModificando.alturaChapa));
      setProfundidadeInp(String(itemModificando.profundidadeCaixa));
      setTipoTampaCaixaInp(String(itemModificando.tipoTampa));
      setQtdItemInp(itemModificando.quantidade);
      setMaterialId(itemModificando.materialId ?? '');

      setImpostoInp(itemModificando.taxasAplicadas.temImposto);
      setMaoDeObraInp(itemModificando.taxasAplicadas.temMaoDeObra);
      setProjetoInp(itemModificando.taxasAplicadas.temProjeto);
      setEspecialInp(itemModificando.taxasAplicadas.temEspecial);
    }
  }

  // Ações da Aplicação
  const handleAdicionarItem = () => {
    if (tipoDeChapaInp === 'Personalização' && !materialId) {
      return alert("Selecione o tipo de personalização!");
    }

    const medidas = [Number(comprimentoInp), Number(larguraInp), ...(modoCalculoInp === 'caixa' ? [Number(profundidadeInp)] : [])];
    if ((modoCalculoInp !== 'chapa' && !medidas.every(n => Number.isFinite(n) && n > 0)) || corChapaAcrilicoInp === '') {
      return alert(modoCalculoInp === 'caixa' ? 'Informe comprimento, largura e altura maiores que zero e selecione a cor.' : 'Preencha todos os campos!');
    }
    if (calculoPendente || erroCalculo) return alert('Aguarde o cálculo atualizado antes de salvar o item.');

    const novoItem: ItemOrcamento = {
      id: itemEditandoId ?? `item-${Date.now()}`,
      tipoDeChapa: tipoDeChapaInp,
      modoCalculo: modoCalculoInp,
      corChapa: corChapaAcrilicoInp,
      espessuraChapa: espessuraChapaInp,
      larguraChapa: Number(comprimentoInp),
      alturaChapa: Number(larguraInp),
      profundidadeCaixa: Number(profundidadeInp),
      tipoTampa: tipoTampaCaixaInp,
      materialId,

      quantidade: qtdItemInp,

      areaChapa: calculoAtual.areaChapa,

      valorBaseUnitario: calculoAtual.valorBaseUnitario,
      taxasAplicadas: {
        temImposto: impostoInp,
        temMaoDeObra: maoDeObraInp,
        temProjeto: projetoInp,
        temEspecial: especialInp,
        porcentagemTotal: calculoAtual.porcentagemAcumulada
      },
      valorMaterial: calculoAtual.valorMaterial,
      valorTotalItem: calculoAtual.valorTotalItem,
      descricaoMaterial: calculoAtual.txtItem.split('\n')[0].replace(/^-\s*/, ''),
      descricaoTexto: calculoAtual.txtItem
    };

    setItens(atuais => itemEditandoId
      ? atuais.map(item => {
        if (item.id !== itemEditandoId) return item;
        const recalculado = { ...novoItem, grupoId: item.grupoId };
        return item.tituloPersonalizado ? renomearItem(recalculado, item.tituloPersonalizado) : recalculado;
      })
      : [...atuais, novoItem]);
    setItemEditandoId(null);
    setQtdItemInp(1);
  };

  const valorTotalOrcamento = totalItens(itens);

  return (
    <>
      {/* Botão do Menu Lateral */}
      {!compacto && <><button onClick={() => setIsOpen(!isOpen)} aria-label={isOpen ? "Fechar textos rápidos" : "Abrir textos rápidos"} aria-expanded={isOpen} className="fixed top-20 left-3 z-[45] min-w-11 min-h-11 p-2 text-white bg-primary hover:bg-primary-hover hover:cursor-pointer rounded-md shadow-md">
        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={isOpen ? "M6 18L18 6M6 6l12 12" : "M4 6h16M4 12h16M4 18h16"} />
        </svg>
      </button>

      {isOpen && <button type="button" aria-label="Fechar textos rápidos" onClick={() => setIsOpen(false)} className="fixed inset-0 top-16 z-30 bg-black/30" />}
      <MenuLateral isOpen={isOpen} /></>}

      <div className='bg-surface-hover'>
        <div className={compacto ? "flex flex-col gap-4 p-3 sm:p-4" : "w-full lg:max-w-5/6 mx-auto px-3 pt-18 pb-6 sm:px-6 md:p-6 grid grid-cols-1 lg:grid-cols-5 gap-4 sm:gap-6 text-foreground min-h-screen"}>
          <FormEspecificacoes
            modoCalculo={modoCalculoInp} setModoCalculo={setModoCalculoInp}
            tipoMaterial={tipoDeChapaInp} setTipoMaterial={setTipoDeChapaInp}
            corChapa={corChapaAcrilicoInp} setCorChapa={setCorChapaAcrilicoInp}
            espessuraChapa={espessuraChapaInp} setEspessuraChapa={setEspessuraChapaInp}

            comprimentoInp={comprimentoInp} setComprimentoInp={setComprimentoInp}
            larguraInp={larguraInp} setLarguraInp={setLarguraInp}
            profundidadeInp={profundidadeInp} setProfundidadeInp={setProfundidadeInp}

            tipoTampa={tipoTampaCaixaInp} setTipoTampa={setTipoTampaCaixaInp}

            materialId={materialId} setMaterialId={setMaterialId}

            temImposto={impostoInp} setTemImposto={setImpostoInp}
            temMaoDeObra={maoDeObraInp} setTemMaoDeObra={setMaoDeObraInp}
            temProjeto={projetoInp} setTemProjeto={setProjetoInp}
            temEspecial={especialInp} setTemEspecial={setEspecialInp}
          />

          <ResumoOrcamento
            key={versaoOrcamento}
            itens={itens} grupos={grupos} quantidade={qtdItemInp} setQuantidade={setQtdItemInp}
            calculoAtual={calculoAtual} handleAdicionarItem={handleAdicionarItem}
            calculoPendente={calculoPendente}
            erroCalculo={Boolean(erroCalculo)}
            itemEditandoId={itemEditandoId}
            cancelarEdicao={() => setItemEditandoId(null)}
            handleRemoverItem={(id) => {
              setItens(atuais => atuais.filter(i => i.id !== id));
              if (itemEditandoId === id) setItemEditandoId(null);
            }}
            valorTotalOrcamento={valorTotalOrcamento} handleCopiarOrcamento={handleCopiarOrcamento}
            copiado={copiado} abrirModal={(id) => CarregarEdicao(id)}
            abrirPersonalizado={() => { setPersonalizadoEditando(null); setPersonalizadoAberto(true); }}
            editarInformacoesPdf={editarInformacoesPdf} salvarPdf={salvarPdf} gerandoPdf={gerandoPdf} erroPdf={erroPdf}
            importarPdf={importarPdf} importandoPdf={importandoPdf} avisoPdf={avisoPdf}
            moverItem={(id, passo, grupoId) => {
              setItens(atuais => moverLinhaOrcamento(atuais, grupos, id, passo, grupoId));
              setCopiado(false);
            }}
            abrirVenda={() => aoGerarVenda ? aoGerarVenda(itensConsolidados(itens, []), clienteOrcamento) : itensVenda ? setVendaAberta(true) : prepararVenda()}
            renomear={(id, nome) => {
              setItens(atuais => atuais.map(item => item.id === id ? renomearItem(item, nome) : item));
              setCopiado(false);
            }}
            alterarPreco={(id, valor) => {
              setItens(atuais => atuais.map(item => item.id === id ? alterarTotalItem(item, valor) : item));
              setCopiado(false);
            }}
            agrupar={(ids, nome) => {
              const id = `grupo-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
              setGrupos(atuais => [...atuais, { id, nome }]);
              setItens(atuais => atuais.map(item => ids.includes(item.id) && !item.grupoId ? { ...item, grupoId: id } : item));
              setCopiado(false);
              return id;
            }}
            renomearGrupo={(id, nome) => {
              setGrupos(atuais => atuais.map(grupo => grupo.id === id ? { ...grupo, nome } : grupo));
              setCopiado(false);
            }}
            desagrupar={id => {
              setGrupos(atuais => atuais.filter(grupo => grupo.id !== id));
              setItens(atuais => atuais.map(item => item.grupoId === id ? { ...item, grupoId: undefined } : item));
              setCopiado(false);
            }}
          />
        </div>
      </div>
      {personalizadoAberto && <ModalItemPersonalizado
        item={personalizadoEditando}
        onClose={() => { setPersonalizadoAberto(false); setPersonalizadoEditando(null); }}
        onSalvar={salvarPersonalizado}
      />}
      <ModalOrcamentoPdf isOpen={pdfAberto} itens={consolidados} formulario={formularioPdf} imagem={imagemPdf} setImagem={setImagemPdf}
        onClose={() => setPdfAberto(false)} aoEditar={(campo, valor) => {
          setErroPdf('');
          setFormularioPdf(atual => ({ ...atual, [campo]: valor }));
          if (typeof valor === 'string' && (campo === 'clienteNome' || campo === 'clienteDocumento' || campo === 'clienteContato')) {
            setClienteOrcamento(atual => ({ ...atual, [campo]: valor }));
          }
        }} />
      {itensVenda && <ModalGerarVenda key={versaoVenda} itens={itensVenda} aberto={vendaAberta} cliente={clienteOrcamento}
        fechar={preservar => {
          setVendaAberta(false);
          if (!preservar) setItensVenda(null);
        }}
        novaVenda={itens.length ? prepararVenda : undefined} />}
    </>
  );
}
