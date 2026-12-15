'use client';

import { useEffect, useEffectEvent, useTransition } from 'react';
import { useRouter } from 'next/navigation';

const intervalo = 4_000;

export default function AtualizarCartaoAberto({ id, versao }: { id: string; versao: string }) {
  const router = useRouter();
  const [atualizando, iniciarAtualizacao] = useTransition();
  const aplicarVersao = useEffectEvent((recebida: string | null) => {
    if (recebida !== versao && !atualizando && document.visibilityState === 'visible') {
      iniciarAtualizacao(() => router.refresh());
    }
  });

  useEffect(() => {
    let timer: number | undefined;
    let consulta: AbortController | undefined;
    let parou = false;
    let espera = intervalo;

    async function consultar() {
      if (parou || consulta || document.visibilityState !== 'visible') return;
      const controller = new AbortController();
      consulta = controller;
      const limite = window.setTimeout(() => controller.abort(), 10_000);
      try {
        const resposta = await fetch(`/api/quadro/cartao/${id}/versao`, { cache: 'no-store', signal: controller.signal });
        if (parou) return;
        if (resposta.status === 403 || resposta.status === 404) {
          parou = true;
          aplicarVersao(null);
          return;
        }
        if (!resposta.ok) throw new Error();
        const dados = await resposta.json();
        if (!parou && typeof dados.versao === 'string') aplicarVersao(dados.versao);
        espera = intervalo;
      } catch {
        espera = Math.min(espera * 2, 30_000);
      } finally {
        window.clearTimeout(limite);
        consulta = undefined;
        if (!parou && document.visibilityState === 'visible') timer = window.setTimeout(consultar, espera);
      }
    }

    function visibilidade() {
      window.clearTimeout(timer);
      if (document.visibilityState === 'visible') void consultar();
    }
    timer = window.setTimeout(consultar, intervalo);
    document.addEventListener('visibilitychange', visibilidade);
    return () => {
      parou = true;
      consulta?.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibilidade);
    };
  }, [id]);

  return null;
}
