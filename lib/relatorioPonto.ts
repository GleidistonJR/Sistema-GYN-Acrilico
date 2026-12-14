export interface LinhaRelatorio {
  dataObjeto: Date;
  dataStr: string;
  batidas: string[];
  trabalhado: number;
  abono: number;
  statusDia: "TRABALHADO" | "FERIADO" | "FALTA" | "ATESTADO" | "FOLGA" | "EM_ANDAMENTO";
}

export const MINUTOS_JORNADA_DIARIA = 510;
export const TOLERANCIA_JORNADA = 10;
export const FUSO_PONTO = 'America/Sao_Paulo';
export const dataPonto = (data: Date) => data.toLocaleDateString('sv-SE', { timeZone: FUSO_PONTO });

export function periodoRelatorioPonto(mes?: string, hoje = new Date()) {
  let mesInicialValue = "";
  let anoAlvo = 0;
  let mesAlvo = 0;

  if (mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    mesInicialValue = mes;
    const [anoStr, mesStr] = mes.split("-");
    anoAlvo = Number(anoStr);
    mesAlvo = Number(mesStr) - 1;
  } else {
    mesInicialValue = dataPonto(hoje).slice(0, 7);
    const [ano, mesAtual] = mesInicialValue.split('-').map(Number);
    anoAlvo = ano;
    mesAlvo = mesAtual - 1;
  }

  const ultimoDia = new Date(Date.UTC(anoAlvo, mesAlvo + 1, 0)).getUTCDate();
  const inicioMes = new Date(`${mesInicialValue}-01T00:00:00-03:00`);
  const fimMes = new Date(`${mesInicialValue}-${ultimoDia}T23:59:59.999-03:00`);

  return { mesInicialValue, anoAlvo, mesAlvo, inicioMes, fimMes, ultimoDia, hoje };
}

export function montarLinhasPonto(pontos: readonly { dataHora: Date; tipo: string }[], { anoAlvo, mesAlvo, ultimoDia, hoje }: ReturnType<typeof periodoRelatorioPonto>) {
  const pontosPorDia: { [data: string]: Date[] } = {};
  const minutosAtestadoPorDia: { [data: string]: number } = {};
  const diasComFeriado = new Set<string>();

  pontos.forEach((ponto) => {
    const dataStr = dataPonto(ponto.dataHora);
    if (ponto.tipo === "Feriado") {
      diasComFeriado.add(dataStr);
      return;
    }
    if (ponto.tipo.startsWith("Atestado")) {
      const partes = ponto.tipo.split(": ");
      minutosAtestadoPorDia[dataStr] = (minutosAtestadoPorDia[dataStr] || 0) + (partes[1] ? Number(partes[1]) : 0);
      return;
    }
    if (!pontosPorDia[dataStr]) pontosPorDia[dataStr] = [];
    pontosPorDia[dataStr].push(ponto.dataHora);
  });

  const linhasParaImpressao: LinhaRelatorio[] = [];
  let diasUteisPadraoContados = 0;

  const hojeStr = dataPonto(hoje);

  for (let dia = 1; dia <= ultimoDia; dia++) {
    const dataCorrente = new Date(anoAlvo, mesAlvo, dia, 12, 0, 0);
    const dataStr = `${anoAlvo}-${String(mesAlvo + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    const ehDiaUtil = dataCorrente.getDay() >= 1 && dataCorrente.getDay() <= 5;
    const ehFeriado = diasComFeriado.has(dataStr);
    const horarios = pontosPorDia[dataStr] || [];
    const minsAtestado = minutosAtestadoPorDia[dataStr] || 0;

    horarios.sort((a, b) => a.getTime() - b.getTime());
    let minutosTrabalhadosNoDia = 0;
    for (let i = 0; i < horarios.length; i += 2) {
      if (horarios[i + 1]) {
        minutosTrabalhadosNoDia += Math.floor((horarios[i + 1].getTime() - horarios[i].getTime()) / 1000 / 60);
      }
    }

    if (ehDiaUtil && !ehFeriado) {
      diasUteisPadraoContados++;
    }

    let statusDia: LinhaRelatorio["statusDia"] = "FOLGA";
    if (ehFeriado) statusDia = "FERIADO";
    else if (minutosTrabalhadosNoDia > 0) statusDia = "TRABALHADO";
    else if (minsAtestado > 0) statusDia = "ATESTADO";
    else if (ehDiaUtil && dataStr === hojeStr) statusDia = "EM_ANDAMENTO";
    else if (ehDiaUtil && dataStr < hojeStr) statusDia = "FALTA";

    linhasParaImpressao.push({
      dataObjeto: dataCorrente,
      dataStr,
      batidas: horarios.map(h => h.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })),
      trabalhado: minutosTrabalhadosNoDia,
      abono: minsAtestado,
      statusDia
    });
  }

  return { linhasParaImpressao, diasUteisIniciais: diasUteisPadraoContados };
}

export function formatarMinutos(minutosTotais: number) {
    const hrs = Math.floor(minutosTotais / 60);
    const mins = minutosTotais % 60;
    return `${hrs}h ${mins.toString().padStart(2, '0')}m`;
}

export function calcularResumoPonto(linhasParaImpressao: LinhaRelatorio[], diasUteisIniciais: number, hoje = new Date()) {
  const diasConsiderados = diasUteisIniciais || 21;
  const hojeStr = dataPonto(hoje);

  let totalMinutosAtestado = 0;
  let qtdDiasFaltas = 0;
  let qtdDiasJustificados = 0;

  // Variáveis para o cálculo inteligente do saldo real (até o dia de hoje)
  let saldoAcumuladoAteHoje = 0;

  linhasParaImpressao.forEach(linha => {
    totalMinutosAtestado += linha.abono;

    if (linha.statusDia === "FALTA" && linha.dataStr < hojeStr) {
      qtdDiasFaltas++;
    }
    if (linha.statusDia === "TRABALHADO" || linha.statusDia === "ATESTADO") {
      qtdDiasJustificados++;
    }

    // --- CÁLCULO INTELIGENTE DO SALDO REAL ---
    if (linha.dataStr < hojeStr) {
      if (linha.statusDia !== "FOLGA" && linha.statusDia !== "FERIADO") {

        const totalCompensadoDia = linha.trabalhado + linha.abono;
        const desvioDia = totalCompensadoDia - MINUTOS_JORNADA_DIARIA;

        // Se o desvio do dia for maior que a tolerância (ex: +11min ou -11min), acumula o saldo real
        if (Math.abs(desvioDia) > TOLERANCIA_JORNADA) {
          saldoAcumuladoAteHoje += desvioDia;
        }
        // Caso contrário (desvio de até 10min), o saldo do dia é considerado ZERO (Jornada Completa)
      } else if ((linha.statusDia === "FERIADO" || linha.statusDia === "FOLGA") && linha.trabalhado > 0) {
        // Se trabalhou em folga/feriado, todo o tempo trabalhado vira saldo positivo direto
        saldoAcumuladoAteHoje += linha.trabalhado;
      }
    }
  });

  const totalMinutosEsperadosNoMes = diasConsiderados * MINUTOS_JORNADA_DIARIA;

  // O saldo final agora herda a soma dos desvios diários que estouraram a tolerância
  const saldoMinutosCompleto = saldoAcumuladoAteHoje;
  const isPositivo = saldoMinutosCompleto >= 0;

  const saldoFormatado = formatarMinutos(Math.abs(saldoMinutosCompleto));

  const linhasComSaldoCalculado = linhasParaImpressao.map(linha => {
    if (linha.dataStr === hojeStr) return { ...linha, saldoTexto: '—' };
    let textoSaldo = "0h 00m";

    if (linha.statusDia !== "FERIADO" && linha.statusDia !== "FOLGA") {
      const totalCompensado = linha.trabalhado + linha.abono;
      const desvio = totalCompensado - MINUTOS_JORNADA_DIARIA;

      // Exibe o saldo na tabela apenas se passar da tolerância diária de 10 min
      if (Math.abs(desvio) > TOLERANCIA_JORNADA) {
        const hrs = Math.floor(Math.abs(desvio) / 60);
        const mins = Math.abs(desvio) % 60;
        textoSaldo = `${desvio > 0 ? "+" : "-"} ${hrs}h ${mins.toString().padStart(2, '0')}m`;
      }
    } else if ((linha.statusDia === "FERIADO" || linha.statusDia === "FOLGA") && linha.trabalhado > 0) {
      const hrs = Math.floor(linha.trabalhado / 60);
      const mins = linha.trabalhado % 60;
      textoSaldo = `+ ${hrs}h ${mins.toString().padStart(2, '0')}m`;
    }

    return { ...linha, saldoTexto: textoSaldo };
  });

  return { diasConsiderados, totalMinutosEsperadosNoMes, saldoMinutosCompleto, isPositivo, saldoFormatado,
    linhasComSaldoCalculado, qtdDiasFaltas, qtdDiasJustificados, totalMinutosAtestado };
}
