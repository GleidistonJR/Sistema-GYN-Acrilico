'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function AtualizarQuadro() {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]')
        && !document.activeElement?.matches('input, textarea, select')) router.refresh();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [router]);
  return null;
}
