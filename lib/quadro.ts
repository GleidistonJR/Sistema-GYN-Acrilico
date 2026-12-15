export const LIMITE_ANEXO_QUADRO = 10 * 1024 * 1024;

export type ResponsavelQuadro = { id: string; nome: string };

export function nomeResponsavelQuadro(nome: string, abreviar: boolean) {
  return abreviar ? nome.split(/\s+/, 1)[0] : nome;
}

export const ordensColunaQuadro = {
  manual: 'Ordem manual',
  recentes: 'Data de criação (mais recentes primeiro)',
  antigos: 'Data de criação (mais antigos primeiro)',
  nome: 'Nome do cartão (A–Z)',
  entrega: 'Data de entrega (mais cedo primeiro)',
} as const;

export type OrdemColunaQuadro = keyof typeof ordensColunaQuadro;

export function ordemColunaQuadro(valor: unknown): valor is OrdemColunaQuadro {
  return typeof valor === 'string' && Object.hasOwn(ordensColunaQuadro, valor);
}

export const dataEntregaQuadro = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
export const rotuloEntregaQuadro = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' });

export function situacaoDataEntregaQuadro(entrega: Date, hoje: string, colunaOriginal: string) {
  if (/^entregues?$/i.test(colunaOriginal.trim())) return 'programada';
  const dia = dataEntregaQuadro.format(entrega);
  return dia === hoje ? 'hoje' : dia < hoje ? 'atrasada' : 'programada';
}

export const coresEtiquetasQuadro = {
  blue: { nome: 'Azul', classe: 'bg-info-soft text-info-ink' },
  green: { nome: 'Verde', classe: 'bg-success-soft text-success-ink' },
  yellow: { nome: 'Amarelo', classe: 'bg-warning-soft text-warning-ink' },
  red: { nome: 'Vermelho', classe: 'bg-danger-soft text-danger-ink' },
  purple: { nome: 'Roxo', classe: 'bg-violet-soft text-violet-ink' },
  gray: { nome: 'Cinza', classe: 'bg-surface-muted text-secondary' },
} as const;

export function corEtiquetaQuadro(cor: string) {
  return Object.hasOwn(coresEtiquetasQuadro, cor) ? coresEtiquetasQuadro[cor as keyof typeof coresEtiquetasQuadro] : coresEtiquetasQuadro.gray;
}

export function idQuadro(valor: unknown): valor is string {
  return typeof valor === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(valor);
}

export function mimePreviaQuadro(mime: string) {
  return /^(?:application\/pdf|image\/(?:png|jpeg|gif|webp|avif))$/.test(mime);
}
