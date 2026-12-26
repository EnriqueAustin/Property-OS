'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../lib/auth-context';

/** Loads once the property is known; `reload` refetches without blanking the screen. */
export function useLoad<T>(fetcher: (propertyId: string) => Promise<T>) {
  const { property } = useAuth();
  const propertyId = property?.id;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const latest = useRef(fetcher);
  useEffect(() => {
    latest.current = fetcher;
  });
  const request = useRef(0);

  const reload = useCallback(async () => {
    if (!propertyId) return;
    // Only the newest request may write, so a slow earlier answer can't replace it.
    const id = ++request.current;
    try {
      const result = await latest.current(propertyId);
      if (id !== request.current) return;
      setData(result);
      setError('');
    } catch (err) {
      if (id !== request.current) return;
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    }
    setLoading(false);
  }, [propertyId]);

  useEffect(() => {
    setLoading(true);
    void reload();
  }, [reload]);

  const retry = useCallback(() => {
    setLoading(true);
    void reload();
  }, [reload]);

  return { data, error, loading, reload, retry, propertyId };
}

/** Some list endpoints return an array, others `{ data: [...] }`. */
export function asList<T>(res: T[] | { data: T[] } | null | undefined): T[] {
  if (Array.isArray(res)) return res;
  return res?.data ?? [];
}

export function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}
