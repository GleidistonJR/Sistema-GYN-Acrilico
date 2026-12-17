"use client";

import type { ReactNode } from 'react';
import { calcularResumoPonto, formatarMinutos, type LinhaRelatorio } from '@/lib/relatorioPonto';
import EspelhoPonto from '../../EspelhoPonto';
import BotaoImprimir from '../../BotaoImprimir';
import TabelaHistoricoPonto from "./TabelaHistoricoPonto";
import type { Ponto } from '@prisma/client';
import FotoPerfil from './FotoPerfil';

interface PainelProps {
  role: string;
  colaborador: { id: number; nome: string; cargo: string; cpf: string; inativadoEm: Date | null; pontos: Ponto[] };
  linhasParaImpressao: LinhaRelatorio[];
  diasUteisIniciais: number;
  mesInicialValue: string;
  agoraInicial: number;
  navegacao: ReactNode;
  fotoUrl: string | null;
}

export default function PainelPerfil({
  role,
  colaborador,
  linhasParaImpressao,
  diasUteisIniciais,
  mesInicialValue,
  agoraInicial,
  navegacao,
  fotoUrl
}: PainelProps) {

  const resumo = calcularResumoPonto(linhasParaImpressao, diasUteisIniciais, new Date(agoraInicial));
  const { diasConsiderados, totalMinutosEsperadosNoMes, saldoMinutosCompleto, isPositivo,
    saldoFormatado, qtdDiasFaltas, qtdDiasJustificados, totalMinutosAtestado } = resumo;

  return (
    <>
      {/* ---------------- INTERFACE DO SISTEMA ---------------- */}
      <div className="bg-surface-hover">
        <section className="bg-surface p-4 sm:p-10 w-full max-w-5xl xl:max-w-3/4 mx-auto text-secondary print:hidden">
          <div className="flex flex-col lg:flex-row justify-between items-center mb-6 gap-4 border-b pb-4">
            <div className="text-center lg:text-left">
              <h1 className="text-2xl sm:text-3xl font-bold text-foreground">Relatorio de Pontos</h1>
              <p className="text-sm text-muted mt-1">Gestão de assiduidade, abonos médicos e banco de horas</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 w-full lg:w-auto">
              {role === "ADMIN" &&
                <BotaoImprimir />
              }
              <form method="GET" className="flex flex-wrap items-center gap-2 bg-surface p-2 rounded-lg border shadow-sm w-full sm:w-auto justify-center">
                <label htmlFor="mes" className="text-xs font-semibold uppercase text-muted tracking-wider pl-1">Período:</label>
                <input
                  type="month"
                  id="mes"
                  name="mes"
                  defaultValue={mesInicialValue}
                  className="min-w-0 max-w-full border rounded px-2 py-2 sm:py-1 text-sm bg-surface-soft focus:outline-blue-500"
                />
                <button type="submit" className="min-h-11 sm:min-h-0 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-2 sm:py-1 rounded transition-colors">
                  Buscar
                </button>
              </form>
            </div>
          </div>
          {navegacao}
          <p className="text-xl sm:text-2xl break-words font-bold text-foreground text-center mb-5">{colaborador.nome}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6 mb-8">
            <div className="min-w-0 break-words bg-surface p-4 sm:p-6 rounded-xl shadow-sm border md:col-span-1">
              <h2 className="text-xs font-bold mb-3 border-b pb-2 text-subtle uppercase tracking-wider">Dados do Contrato</h2>
              <p className="mb-1.5 text-sm"><strong>Nome:</strong> {colaborador.nome}</p>
              <p className="mb-1.5 text-sm"><strong>Cargo:</strong> {colaborador.cargo}</p>
              <p className="mb-1.5 text-sm"><strong>CPF:</strong> {colaborador.cpf}</p>
              {colaborador.inativadoEm && <p className="text-sm text-muted">
                Inativo desde {colaborador.inativadoEm.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
              </p>}
              <FotoPerfil id={colaborador.id} url={fotoUrl} />
            </div>
            <div className="bg-surface p-4 sm:p-6 rounded-xl shadow-sm border md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-info-soft/50 p-4 rounded-lg flex flex-col justify-center items-center border border-info-line">
                <span className="text-xs font-bold uppercase text-info-ink tracking-wider text-center">Horas Esperadas no Período</span>
                <span className="text-2xl sm:text-3xl font-extrabold text-info-ink mt-2">{formatarMinutos(totalMinutosEsperadosNoMes)}</span>
                <span className="text-[11px] text-info-ink text-center mt-1">Carga calculada para {diasConsiderados} dias úteis</span>
              </div>
              <div className={`p-4 rounded-lg flex flex-col justify-center items-center border transition-colors ${saldoMinutosCompleto === 0 ? 'bg-info-soft border-info-line text-info-ink' :
                isPositivo ? 'bg-success-soft border-success-line text-success-ink' : 'bg-danger-soft border-danger-line text-danger-ink'
                }`}>
                <span className="text-xs font-bold uppercase tracking-wider text-center">Saldo Real do Banco de Horas</span>
                <span className="text-2xl sm:text-3xl font-extrabold mt-2">
                  {saldoMinutosCompleto === 0 ? '0h 00m' : isPositivo ? `+ ${saldoFormatado}` : `- ${saldoFormatado}`}
                </span>
                <span className="text-[11px] font-medium mt-1 text-center">
                  Saldo dos dias encerrados
                </span>
              </div>
            </div>
          </div>
          <h2 className="text-lg sm:text-xl font-bold mb-3 text-foreground">Indicadores de Frequência do Mês</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 mb-8">
            <div className="bg-surface p-4 rounded-xl border shadow-sm border-l-4 border-l-red-500">
              <span className="text-xs font-bold text-danger-ink uppercase block">Dias de Faltas</span>
              <span className="text-2xl font-extrabold text-danger-ink block mt-1">{qtdDiasFaltas} falta(s)</span>
              <span className="text-[13px] text-muted block mt-1 leading-tight">Dias úteis sem ponto ou atestado médico</span>
            </div>
            <div className="bg-surface p-4 rounded-xl border shadow-sm border-l-4 border-l-purple-500">
              <span className="text-xs font-bold text-violet-ink uppercase block">Horas Abonadas</span>
              <span className="text-2xl font-extrabold text-violet-ink block mt-1">{formatarMinutos(totalMinutosAtestado)}</span>
              <span className="text-[13px] text-muted block mt-1 leading-tight">Tempo justificado por atestados médicos</span>
            </div>
            <div className="bg-surface p-4 rounded-xl border shadow-sm border-l-4 border-l-emerald-500">
              <span className="text-xs font-bold text-success-ink uppercase block">Dias Justificados</span>
              <span className="text-2xl font-extrabold text-success-ink block mt-1">{qtdDiasJustificados} dia(s)</span>
              <span className="text-[13px] text-muted block mt-1 leading-tight">Soma de dias trabalhados + dias com atestado</span>
            </div>
          </div>
          <TabelaHistoricoPonto
            pontosIniciais={colaborador.pontos}
            nomeColaborador={colaborador.nome}
            colaboradorId={colaborador.id}
            role={role}
            agoraInicial={agoraInicial}
            mes={mesInicialValue}
          />
        </section>
      </div>

      {role === 'ADMIN' && <EspelhoPonto colaborador={colaborador} mes={mesInicialValue} resumo={resumo} />}
    </>
  );
}
