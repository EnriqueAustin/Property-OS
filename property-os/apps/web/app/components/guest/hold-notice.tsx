import { Notice } from '../ui';
import { formatCurrency, formatDateTime } from '../../lib/format';

interface HoldNoticeProps {
  status: string;
  holdExpiresAt: string | null | undefined;
  depositAmount: number;
  currency?: string;
}

/** Says what is true: a pending booking is a held room that is not confirmed until the deposit arrives. */
export function HoldNotice({ status, holdExpiresAt, depositAmount, currency }: HoldNoticeProps) {
  if (status === 'confirmed') return <Notice tone="positive">This booking is confirmed.</Notice>;
  if (status === 'cancelled' || status === 'no_show') return <Notice tone="critical">This booking is cancelled, so the room is no longer held.</Notice>;
  if (status !== 'pending') return null;

  const deposit = depositAmount > 0 ? `the deposit of ${formatCurrency(depositAmount, currency)}` : 'the payment';
  return (
    <Notice tone="attention">
      {holdExpiresAt ? (
        <>
          <strong className="font-semibold">Your room is held until {formatDateTime(holdExpiresAt)}.</strong> It is not confirmed yet. We
          need {deposit} by then, or the room is released.
        </>
      ) : (
        <>
          <strong className="font-semibold">Your room is held, but not confirmed yet.</strong> It is confirmed once {deposit} is received.
        </>
      )}
    </Notice>
  );
}
