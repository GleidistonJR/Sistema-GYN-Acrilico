import type { ItemOrcamento } from './constants';
import { formatarMoeda } from './formatarMoeda';
import { nomeItem } from './nomeItem';

export type GrupoOrcamento = { id: string; nome: string };

export function totalItens(itens: ItemOrcamento[]) {
  return itens.reduce((total, item) => total + Math.round(item.valorTotalItem * 100), 0) / 100;
}

export function linhasOrcamento(itens: ItemOrcamento[], grupos: GrupoOrcamento[]) {
  const nomes = new Map(grupos.map(grupo => [grupo.id, grupo]));
  const linhas: ({ item: ItemOrcamento } | { grupo: GrupoOrcamento; itens: ItemOrcamento[] })[] = [];
  const agrupados = new Map<string, ItemOrcamento[]>();
  for (const item of itens) {
    const grupo = item.grupoId && nomes.get(item.grupoId);
    if (!grupo) {
      linhas.push({ item });
      continue;
    }
    const membros = agrupados.get(grupo.id);
    if (membros) membros.push(item);
    else {
      const membros = [item];
      agrupados.set(grupo.id, membros);
      linhas.push({ grupo, itens: membros });
    }
  }
  return linhas;
}

export function alterarTotalItem(item: ItemOrcamento, valor: number): ItemOrcamento {
  const valorMaterial = valor / item.quantidade;
  const detalhe = item.quantidade === 1
    ? `Valor: R$ ${formatarMoeda(valor)}`
    : `Total: R$ ${formatarMoeda(valor)}`;
  const descricao = item.descricaoTexto.replace(/\n\s*\((?:Valor|Unitário|Total):[^\n]*\)$/, '');
  return { ...item, valorMaterial, valorTotalItem: valor, descricaoTexto: `${descricao}\n  (${detalhe})` };
}

export function moverLinhaOrcamento(itens: ItemOrcamento[], grupos: GrupoOrcamento[], id: string, passo: -1 | 1, grupoId?: string) {
  const linhas = linhasOrcamento(itens, grupos);
  function trocar<T>(lista: T[], indice: number) {
    const destino = indice + passo;
    if (indice >= 0 && destino >= 0 && destino < lista.length) {
      [lista[indice], lista[destino]] = [lista[destino], lista[indice]];
    }
  }
  if (grupoId) {
    const linha = linhas.find(linha => 'grupo' in linha && linha.grupo.id === grupoId);
    if (linha && 'grupo' in linha) trocar(linha.itens, linha.itens.findIndex(item => item.id === id));
  } else trocar(linhas, linhas.findIndex(linha => ('item' in linha ? linha.item.id : linha.grupo.id) === id));
  return linhas.flatMap(linha => 'item' in linha ? [linha.item] : linha.itens);
}

export function itensConsolidados(itens: ItemOrcamento[], grupos: GrupoOrcamento[]): ItemOrcamento[] {
  return linhasOrcamento(itens, grupos).map(linha => {
    if ('item' in linha) {
      const item = linha.item;
      if (Math.round(item.valorMaterial * 100) * item.quantidade === Math.round(item.valorTotalItem * 100)) return item;
      const titulo = `${nomeItem(item).slice(0, 970)} (${item.quantidade} un.)`;
      return alterarTotalItem({ ...item, tituloPersonalizado: titulo, quantidade: 1, descricaoTexto: `- 1x ${titulo}` }, item.valorTotalItem);
    }
    const { grupo, itens: membros } = linha;
    return alterarTotalItem({
      ...membros[0], id: grupo.id, grupoId: undefined, modoCalculo: 'custom', quantidade: 1,
      tituloPersonalizado: grupo.nome, descricaoTexto: `- 1x ${grupo.nome}`,
      composicao: membros.map(item => {
        const material = item.descricaoMaterial?.replace(/^\s*-?\s*\d+(?:[.,]\d+)?x\s*/, '');
        const nome = nomeItem(item);
        return `${item.quantidade}× ${nome}${material && material !== nome ? ` · ${material}` : ''}`;
      }),
    }, totalItens(membros));
  });
}
