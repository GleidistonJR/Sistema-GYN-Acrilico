export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NODE_ENV === 'production' && process.env.GYN_QUADRO_LOCAL === '1') {
    const { iniciarArquivamentoQuadro } = await import('./lib/arquivamentoQuadro');
    iniciarArquivamentoQuadro();
    const { iniciarRespostasAutomaticas } = await import('./lib/atendimento/respostasAutomaticas');
    iniciarRespostasAutomaticas();
  }
}
