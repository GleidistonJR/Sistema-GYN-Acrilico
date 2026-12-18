export type AgendaResposta = {
  dias: number[]; horarioInicio: string; horarioFim: string; dataInicio: string | null; dataFim: string | null;
};

const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

export function horarioDaResposta(regra: AgendaResposta, momento: Date) {
  const [dia, hora] = local.format(momento).split(' ');
  let referencia = dia;
  const { horarioInicio: inicio, horarioFim: fim } = regra;
  if (inicio < fim && (hora < inicio || hora >= fim)) return false;
  if (inicio > fim) {
    if (hora >= fim && hora < inicio) return false;
    if (hora < fim) referencia = new Date(Date.parse(dia + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
  }
  if (regra.dataInicio && referencia < regra.dataInicio || regra.dataFim && referencia > regra.dataFim) return false;
  return regra.dias.includes(new Date(referencia + 'T12:00:00Z').getUTCDay());
}
