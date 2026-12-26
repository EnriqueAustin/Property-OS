'use client';

import { useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { Button, Notice, Panel, buttonClass } from '../../../components/ui';
import { formatDateTime } from '../../../lib/format';
import type { EnquiryDetail } from '../types';

interface Props {
  enquiry: EnquiryDetail;
  /** Set only straight after sending: what the server did about email. */
  justSent: { emailed: boolean; wantedEmail: boolean } | null;
}

export function SharePanel({ enquiry, justSent }: Props) {
  const { share } = enquiry;
  const [copied, setCopied] = useState<'message' | 'link' | null>(null);
  const [copyError, setCopyError] = useState('');
  if (!share) return null;

  const live = enquiry.quotes.find((q) => q.id === share.quoteId);
  const copy = async (what: 'message' | 'link') => {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(what === 'message' ? share.whatsapp.message : share.link);
      setCopied(what);
      setTimeout(() => setCopied(null), 2500);
    } catch {
      setCopyError("Your browser wouldn't copy it. Select the text below and copy it by hand.");
    }
  };

  return (
    <Panel title="Send this quote to the guest" description={live ? `Valid until ${formatDateTime(live.expiresAt)}.` : undefined}>
      <div className="space-y-4">
        {justSent && (
          <Notice tone={justSent.emailed ? 'positive' : 'attention'}>
            {justSent.emailed
              ? `Quote saved and emailed to ${enquiry.email}.`
              : justSent.wantedEmail
                ? "Quote saved, but the email didn't go out. Send the guest the link yourself."
                : enquiry.email
                  ? 'Quote saved. You chose not to email it.'
                  : 'Quote saved. There is no email address, so nothing was emailed.'}
          </Notice>
        )}
        {!justSent && live?.emailedTo && <p className="text-sm text-muted">Emailed to {live.emailedTo}.</p>}
        <p className="text-sm">
          Nothing has gone to the guest on WhatsApp. Open it, check the message and press send yourself.
        </p>
        {!enquiry.phone && <p className="text-sm text-muted">No phone number is saved, so WhatsApp will ask who to send it to.</p>}

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <a href={share.whatsapp.url} target="_blank" rel="noopener noreferrer" className={buttonClass('primary')}>
            <MessageCircle size={18} aria-hidden /> Open WhatsApp with the message
          </a>
          <Button variant="secondary" icon={copied === 'message' ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />} onClick={() => copy('message')}>
            {copied === 'message' ? 'Message copied' : 'Copy message'}
          </Button>
          <Button variant="secondary" icon={copied === 'link' ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />} onClick={() => copy('link')}>
            {copied === 'link' ? 'Link copied' : 'Copy quote link'}
          </Button>
        </div>
        {copyError && <p role="alert" className="text-sm text-critical">{copyError}</p>}
        <p role="status" className="sr-only">{copied ? `${copied === 'message' ? 'Message' : 'Link'} copied` : ''}</p>

        <div>
          <p className="mb-1.5 text-sm font-medium">Message</p>
          <p className="whitespace-pre-wrap break-words rounded-md bg-sunken p-3 text-sm [overflow-wrap:anywhere]">{share.whatsapp.message}</p>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium">Quote link</p>
          <a href={share.link} target="_blank" rel="noopener noreferrer" className="break-all text-sm text-primary underline">{share.link}</a>
        </div>
      </div>
    </Panel>
  );
}
