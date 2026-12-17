export const LIMITE_ANEXO_QUADRO = 10 * 1024 * 1024;

export type ResponsavelQuadro = { id: string; nome: string; fotoUrl?: string };

export function nomeResponsavelQuadro(nome: string, abreviar: boolean) {
  return abreviar ? nome.split(/\s+/, 1)[0] : nome;
}

export const ordensColunaQuadro = {
  manual: 'Ordem manual',
  recentes: 'Data de criação (mais recentes primeiro)',
  antigos: 'Data de criação (mais antigos primeiro)',
  nome: 'Nome do cartão (A–Z)',
  entrega: 'Data de entrega (mais cedo primeiro)',
  entregaAntiga: 'Data de entrega (mais tarde primeiro)',
} as const;

export type OrdemColunaQuadro = keyof typeof ordensColunaQuadro;

export function ordemColunaQuadro(valor: unknown): valor is OrdemColunaQuadro {
  return typeof valor === 'string' && Object.hasOwn(ordensColunaQuadro, valor);
}

export const dataEntregaQuadro = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
export const rotuloEntregaQuadro = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' });

export function colunaConcluidoQuadro(nome: string) {
  return /^conclu[ií]dos?(?![\p{L}\p{N}])/iu.test(nome.trim());
}

export function colunaDeConclusaoQuadro(nome: string) {
  return colunaConcluidoQuadro(nome) || /^entregues?(?![\p{L}\p{N}])/iu.test(nome.trim());
}

export function manterColunaAoConcluirQuadro(nome: string) {
  return colunaDeConclusaoQuadro(nome) || /^informado\s+ao\s+cliente(?![\p{L}\p{N}])/iu.test(nome.trim());
}

export function situacaoDataEntregaQuadro(entrega: Date, hoje: string) {
  const dia = dataEntregaQuadro.format(entrega);
  return dia === hoje ? 'hoje' : dia < hoje ? 'atrasada' : 'programada';
}

export const coresEtiquetasQuadro = {
  blue: { nome: 'Azul', classe: 'bg-info-soft text-info-ink', hex: '#3b82f6' },
  green: { nome: 'Verde', classe: 'bg-success-soft text-success-ink', hex: '#22c55e' },
  yellow: { nome: 'Amarelo', classe: 'bg-warning-soft text-warning-ink', hex: '#eab308' },
  red: { nome: 'Vermelho', classe: 'bg-danger-soft text-danger-ink', hex: '#ef4444' },
  purple: { nome: 'Roxo', classe: 'bg-violet-soft text-violet-ink', hex: '#a855f7' },
  gray: { nome: 'Cinza', classe: 'bg-surface-muted text-secondary', hex: '#64748b' },
} as const;

export const corHexEtiquetaQuadro = /^#[\da-f]{6}$/i;

export function corEtiquetaQuadro(cor: string) {
  if (corHexEtiquetaQuadro.test(cor)) {
    const [r, g, b] = [1, 3, 5].map(inicio => {
      const canal = parseInt(cor.slice(inicio, inicio + 2), 16) / 255;
      return canal <= 0.04045 ? canal / 12.92 : Math.pow((canal + 0.055) / 1.055, 2.4);
    });
    const luminancia = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return { hex: cor, classe: '', estilo: { backgroundColor: cor, color: luminancia > 0.179 ? '#000' : '#fff' } };
  }
  const existente = Object.hasOwn(coresEtiquetasQuadro, cor)
    ? coresEtiquetasQuadro[cor as keyof typeof coresEtiquetasQuadro] : coresEtiquetasQuadro.gray;
  return { ...existente, estilo: undefined };
}

export function idQuadro(valor: unknown): valor is string {
  return typeof valor === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(valor);
}

export function mimePreviaQuadro(mime: string) {
  return /^(?:application\/pdf|image\/(?:png|jpeg|gif|webp|avif))$/.test(mime);
}
