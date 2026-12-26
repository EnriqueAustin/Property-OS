'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Notice } from '../../components/ui';

/** A short confirmation (or failure) that clears itself. */
export function useFlash(ms = 4000) {
  const [flash, setFlash] = useState<{ text: string; tone: 'positive' | 'critical' } | null>(null);
  const timer = useRef<number>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = useCallback(
    (text: string, tone: 'positive' | 'critical' = 'positive') => {
      window.clearTimeout(timer.current);
      setFlash({ text, tone });
      timer.current = window.setTimeout(() => setFlash(null), ms);
    },
    [ms],
  );

  const notice = flash ? (
    <Notice tone={flash.tone} className="mb-4">
      {flash.text}
    </Notice>
  ) : null;

  return { show, notice };
}
