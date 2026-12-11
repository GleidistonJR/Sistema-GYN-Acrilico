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

export type DestinoOrcamento = { id: string; posicao: 'antes' | 'depois' | 'dentro' };

export function moverLinhaOrcamento(itens: ItemOrcamento[], grupos: GrupoOrcamento[], id: string, destino: DestinoOrcamento) {
  if (id === destino.id) return itens;
  const linhas = linhasOrcamento(itens, grupos);
  const idLinha = (linha: (typeof linhas)[number]) => 'item' in linha ? linha.item.id : linha.grupo.id;
  const grupoDe = (id: string) => linhas.find(linha => 'grupo' in linha && linha.itens.some(item => item.id === id));
  const origem = linhas.find(linha => idLinha(linha) === id) ?? grupoDe(id);
  const alvo = linhas.find(linha => idLinha(linha) === destino.id) ?? grupoDe(destino.id);
  if (!origem || !alvo) return itens;
  const item = 'item' in origem ? origem.item : origem.itens.find(item => item.id === id);
  const destinoInterno = 'grupo' in alvo && (alvo.grupo.id !== destino.id || destino.posicao === 'dentro');
  if ((!item && destinoInterno) || (destino.posicao === 'dentro' && !destinoInterno)) return itens;

  if (item && 'grupo' in origem) origem.itens.splice(origem.itens.indexOf(item), 1);
  else linhas.splice(linhas.indexOf(origem), 1);

  if (destinoInterno && item) {
    const indice = destino.posicao === 'dentro' ? alvo.itens.length
      : alvo.itens.findIndex(item => item.id === destino.id) + (destino.posicao === 'depois' ? 1 : 0);
    alvo.itens.splice(indice, 0, { ...item, grupoId: alvo.grupo.id });
  } else {
    const indice = linhas.indexOf(alvo) + (destino.posicao === 'depois' ? 1 : 0);
    linhas.splice(indice, 0, item ? { item: { ...item, grupoId: undefined } } : origem);
  }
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
