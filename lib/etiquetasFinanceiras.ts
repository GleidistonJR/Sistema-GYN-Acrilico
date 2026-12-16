export const etiquetaEntrada = 'financeiro - entrada';
export const etiquetaTotal = 'financeiro - pagamento total';

export function tipoEtiquetaFinanceira(etiqueta: { chave: string; nome: string }) {
  const nome = etiqueta.nome.trim().toLocaleLowerCase('pt-BR');
  if (etiqueta.chave === etiquetaTotal || nome === etiquetaTotal) return 'total';
  if (etiqueta.chave === etiquetaEntrada || nome === etiquetaEntrada) return 'entrada';
  return null;
}
