import 'server-only';
import { bling, ErroPlataforma } from './bling';

type Parcela = { id?: number; dataVencimento: string; valor: number; formaPagamento?: { id?: number }; caut?: string };
type Venda = { id: number; numero: number; total: number; contato?: { id?: number }; notaFiscal?: { id?: number };
  situacao?: { valor?: number }; parcelas: Parcela[] };
type Conta = { id: number; valor: number; vencimento: string; formaPagamento?: { id?: number }; origem?: { id?: number; tipoOrigem?: string } };
type Forma = { id: number; descricao: string; destino: number; situacao: number };
const centavos = (valor: number) => Math.round(valor * 100);
const chave = (data: string, valor: number, forma?: number) => JSON.stringify([data, centavos(valor), forma]);
const positivo = (valor?: number): valor is number => Number.isSafeInteger(valor) && Number(valor) > 0;

export async function conferirDestinoFormas(token: string, ids: number[]) {
  const formas = new Map<number, Forma>();
  for (const id of new Set(ids)) {
    const forma = await bling<Forma>(token, '/formas-pagamentos/' + id);
    if (forma.id !== id || forma.situacao !== 1 || forma.destino !== 1) {
      throw new Error('Selecione uma forma de pagamento ativa com destino Contas a Receber no Bling.');
    }
    formas.set(id, forma);
  }
  return formas;
}

export async function garantirContasDaVenda(token: string, id: string, numero: string, jaLancadas = false, confirmarLancamento = false) {
  const rota = '/pedidos/vendas/' + id;
  const lerVenda = async () => {
    const venda = await bling<Venda>(token, rota);
    if (String(venda.id) !== id || String(venda.numero) !== numero || !positivo(venda.contato?.id)
      || venda.situacao?.valor === 2 || !Array.isArray(venda.parcelas) || !venda.parcelas.length
      || venda.parcelas.some(p => !positivo(p.formaPagamento?.id) || !Number.isFinite(p.valor) || p.valor <= 0)
      || centavos(venda.total) !== venda.parcelas.reduce((soma, p) => soma + centavos(p.valor), 0)) {
      throw new Error('Confira o pedido e a soma das parcelas no Bling antes de lançar as contas.');
    }
    return venda;
  };
  let venda = await lerVenda();
  const parcelasDoCartao = () => venda.parcelas.map(p => ({ vencimento: p.dataVencimento, centavos: centavos(p.valor), formaBling: String(p.formaPagamento!.id) }));
  if (jaLancadas) return parcelasDoCartao();
  const assinatura = (v: Venda) => v.parcelas.map(p => chave(p.dataVencimento, p.valor, p.formaPagamento?.id)).sort().join('|');
  const contasLidas = async (v: Venda) => {
    const contas = new Map<number, Conta>();
    const datas = v.parcelas.map(p => p.dataVencimento).sort();
    for (let pagina = 1; pagina <= 4; pagina++) {
      const filtro = new URLSearchParams({ idContato: String(v.contato!.id), tipoFiltroData: 'V',
        dataInicial: datas[0], dataFinal: datas.at(-1)!, limite: '100', pagina: String(pagina) });
      const lote = await bling<Conta[]>(token, '/contas/receber?' + filtro);
      for (const conta of lote) {
        const origem = conta.origem;
        if (positivo(conta.id) && (origem?.tipoOrigem === 'venda' && origem.id === v.id
          || origem?.tipoOrigem === 'notafiscal' && positivo(v.notaFiscal?.id) && origem.id === v.notaFiscal.id)) contas.set(conta.id, conta);
      }
      if (lote.length < 100) return [...contas.values()];
      await new Promise(resolve => setTimeout(resolve, 350));
    }
    throw new Error('Não foi possível conferir as contas já lançadas para esse pedido.');
  };
  const contas = await contasLidas(venda);
  if (contas.length) {
    if (contas.map(c => chave(c.vencimento, c.valor, c.formaPagamento?.id)).sort().join('|') !== assinatura(venda)) {
      throw new Error('Este pedido já tem contas lançadas, mas elas divergem das parcelas. Confira os valores no Bling.');
    }
  } else {
    const formas = await conferirDestinoFormas(token, venda.parcelas.map(p => p.formaPagamento!.id!));
    const lancar = () => bling<void>(token, rota + '/lancar-contas', undefined, { metodo: 'POST' });
    try {
      await lancar();
    } catch (erro) {
      const links = venda.parcelas.filter(p => /link de pagamento/i.test(formas.get(p.formaPagamento!.id!)?.descricao ?? ''));
      if (!(erro instanceof ErroPlataforma) || erro.status !== 400 || !links.length
        || !/link de pagamento|cpf ou cnpj inválido ou não informado/i.test(erro.message)
        || positivo(venda.notaFiscal?.id) || links.some(p => !positivo(p.id) || p.caut) || (await contasLidas(venda)).length) throw erro;
      const dinheiro = await bling<Forma>(token, '/formas-pagamentos/41975');
      if (dinheiro.id !== 41975 || dinheiro.descricao.trim().toLowerCase() !== 'dinheiro' || dinheiro.destino !== 1 || dinheiro.situacao !== 1) throw erro;
      const anterior = assinatura(venda);
      const formasOriginais = new Map(links.map(p => [p.id, p.formaPagamento?.id]));
      await bling(token, rota, { parcelas: links.map(p => ({ id: p.id, formaPagamento: { id: dinheiro.id } })) }, { metodo: 'PATCH' });
      const atualizada = await lerVenda();
      const esperado = assinatura({ ...venda, parcelas: venda.parcelas.map(p =>
        formasOriginais.has(p.id) ? { ...p, formaPagamento: { id: dinheiro.id } } : p) });
      if (anterior === esperado || assinatura(atualizada) !== esperado) throw new Error('A troca para Dinheiro ainda não foi confirmada no Bling.');
      venda = atualizada;
      await lancar();
    }
    if (confirmarLancamento) {
      for (const espera of [500, 1000, 2000, 3500]) {
        await new Promise(resolve => setTimeout(resolve, espera));
        const confirmadas = await contasLidas(venda);
        if (confirmadas.map(c => chave(c.vencimento, c.valor, c.formaPagamento?.id)).sort().join('|') === assinatura(venda)) {
          return parcelasDoCartao();
        }
      }
      throw new Error('O Bling aceitou o lançamento e ainda está disponibilizando as contas a receber.');
    }
  }
  return parcelasDoCartao();
}
