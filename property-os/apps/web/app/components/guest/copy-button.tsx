'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '../ui';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Button variant="quiet" size="sm" onClick={copy} aria-label={`Copy ${label}`} icon={copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}>
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}
