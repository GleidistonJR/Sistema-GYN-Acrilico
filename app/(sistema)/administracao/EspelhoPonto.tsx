import { formatarMinutos, type calcularResumoPonto } from '@/lib/relatorioPonto';

export default function EspelhoPonto({ colaborador, mes, resumo }: {
  colaborador: { nome: string; cpf: string; cargo: string };
  mes: string;
  resumo: ReturnType<typeof calcularResumoPonto>;
}) {
  const { diasConsiderados, totalMinutosEsperadosNoMes, saldoMinutosCompleto, isPositivo, saldoFormatado,
    linhasComSaldoCalculado, qtdDiasFaltas, qtdDiasJustificados, totalMinutosAtestado } = resumo;
  const [ano, numeroMes] = mes.split('-').map(Number);
  const periodo = new Date(ano, numeroMes - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }).toUpperCase();

  return (
      <section className="folha-ponto hidden print:block w-full text-black bg-white font-sans p-4 text-[11px]">
        <div className="border border-black p-3 text-center mb-4">
          <h1 className="text-base font-bold uppercase tracking-wide">Goiânia Acrílico Ltda</h1>
          <p className="text-[9px] font-mono text-secondary">CNPJ: 23.650.001/0001-87 — Goiânia - GO</p>
          <div className="mt-2 bg-surface-muted border-t border-b border-black py-1 font-bold text-xs">
            ESPELHO DO REGISTRO DE PONTO — PERÍODO: {periodo}
          </div>
        </div>

        <div className="grid grid-cols-3 border border-black mb-4 text-[10px]">
          <div className="p-1.5 border-r border-b border-black"><strong>Funcionário:</strong> {colaborador.nome}</div>
          <div className="p-1.5 border-r border-b border-black"><strong>CPF:</strong> {colaborador.cpf}</div>
          <div className="p-1.5 border-b border-black"><strong>Cargo:</strong> {colaborador.cargo}</div>
          <div className="p-1.5 border-r border-black"><strong>Dias Considerados:</strong> {diasConsiderados} dias úteis</div>
          <div className="p-1.5 border-r border-black"><strong>Carga Esperada:</strong> {formatarMinutos(totalMinutosEsperadosNoMes)}</div>
          <div className="p-1.5"><strong>Regra Geral:</strong> Art. 58 CLT (Tolerância 10 min)</div>
        </div>

        <table className="w-full border-collapse border border-black text-[10px] mb-4">
          <thead>
            <tr className="bg-surface-muted font-bold border-b border-black">
              <th className="border-r border-black p-1 text-center w-20">Data / Dia</th>
              <th className="border-r border-black p-1 text-left pl-2">Pontos Registrados</th>
              <th className="border-r border-black p-1 text-center w-20">Trabalhado</th>
              <th className="border-r border-black p-1 text-center w-16">Abono</th>
              <th className="p-1 text-center w-24">Saldo Líquido</th>
            </tr>
          </thead>
          <tbody>
            {linhasComSaldoCalculado.map((j) => (
              <tr key={j.dataStr} className="border-b border-black">
                <td className="border-r border-black p-1 text-center font-medium">
                  {j.dataObjeto.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} - {j.dataObjeto.toLocaleDateString('pt-BR', { weekday: 'short' })}
                </td>
                <td className="border-r border-black p-1 pl-2 font-mono tracking-wider text-[9px]">
                  {j.statusDia === "FERIADO" ? (
                    <span className="font-sans font-bold text-secondary">FERIADO / RECESSO OFICIAL</span>
                  ) : j.statusDia === "FALTA" ? (
                    <span className="font-sans font-bold text-danger-ink">FALTA NÃO JUSTIFICADA</span>
                  ) : j.statusDia === "FOLGA" && j.batidas.length === 0 ? (
                    <span className="font-sans text-subtle">SÁBADO / DOMINGO</span>
                  ) : j.batidas.length > 0 ? (
                    j.batidas.join('   |   ')
                  ) : j.abono > 0 ? (
                    `[ATESTADO MÉDICO: ${formatarMinutos(j.abono)}]`
                  ) : (
                    '-'
                  )}
                </td>
                <td className="border-r border-black p-1 text-center font-mono">
                  {j.statusDia === "FERIADO" && j.trabalhado === 0 ? "Feriado" : formatarMinutos(j.trabalhado)}
                </td>
                <td className="border-r border-black p-1 text-center font-mono">
                  {j.abono > 0 ? formatarMinutos(j.abono) : '-'}
                </td>
                <td className="p-1 text-center font-mono font-bold">{j.saldoTexto}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="border border-black p-2 bg-surface-soft/50 mb-8 text-[10px]">
          <h3 className="font-bold uppercase border-b border-black pb-0.5 mb-1.5 text-secondary">Resumo Acumulado do Período</h3>
          <div className="grid grid-cols-4 gap-2 text-center font-mono">
            <div>
              <span className="text-[9px] font-sans block text-muted">Dias de Faltas:</span>
              <strong className="text-sm">{qtdDiasFaltas} dia(s)</strong>
            </div>
            <div>
              <span className="text-[9px] font-sans block text-muted">Dias Justificados:</span>
              <strong className="text-sm">{qtdDiasJustificados} dia(s)</strong>
            </div>
            <div>
              <span className="text-[9px] font-sans block text-muted">Total de Horas Abonadas:</span>
              <strong className="text-sm">{formatarMinutos(totalMinutosAtestado)}</strong>
            </div>
            <div>
              <span className="text-[9px] font-sans block text-muted">Saldo Líquido do Banco:</span>
              <strong className="text-sm">
                {saldoMinutosCompleto === 0 ? '0h 00m' : isPositivo ? `+ ${saldoFormatado}` : `- ${saldoFormatado}`}
              </strong>
            </div>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-2 gap-12 text-center">
          <div className="flex flex-col items-center">
            <div className="w-full border-t border-black my-1"></div>
            <span className="font-bold">{colaborador.nome}</span>
            <span className="text-[9px] text-muted">Assinatura do Funcionário</span>
            <span className="text-[9px] text-subtle mt-1">Data: ____/____/_______</span>
          </div>
          <div className="flex flex-col items-center">
            <div className="w-full border-t border-black my-1"></div>
            <span className="font-bold">Goiânia Acrílico Ltda</span>
            <span className="text-[9px] text-muted">Assinatura do Empregador / RH</span>
            <span className="text-[9px] text-subtle mt-1">Data: ____/____/_______</span>
          </div>
        </div>
      </section>
  );
}
