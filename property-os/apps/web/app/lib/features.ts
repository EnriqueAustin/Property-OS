'use client';

import { useEffect, useState } from 'react';
import { API_URL } from './api-url';

export interface Features {
  google: boolean;
  email: boolean;
  whatsapp: boolean;
  channex: boolean;
  billing: boolean;
  accounting: string[];
}

let request: Promise<Features> | null = null;

function loadFeatures(): Promise<Features> {
  request ??= fetch(`${API_URL}/features`)
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then((body: { data: Features }) => body.data)
    .catch((err) => {
      request = null;
      throw err;
    });
  return request;
}

/** Which outside services the server is connected to, or null until that is known. */
export function useFeatures(): Features | null {
  const [features, setFeatures] = useState<Features | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadFeatures().then((f) => !cancelled && setFeatures(f), () => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return features;
}
