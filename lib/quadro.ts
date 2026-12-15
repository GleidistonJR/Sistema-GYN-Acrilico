export const LIMITE_ANEXO_QUADRO = 10 * 1024 * 1024;

export const dataEntregaQuadro = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
export const rotuloEntregaQuadro = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' });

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
