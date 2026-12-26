'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { CreditCard, CheckCircle, AlertCircle, Building2, Mail, KeyRound } from 'lucide-react';
import { formatDate } from '../../lib/format';
import { formatCurrency } from '../../lib/format';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
// Shared with the guest portal (apps/web/app/guest/page.tsx) so a session
// redeemed on either page is reused on the other.
const GUEST_TOKEN_KEY = 'pos_guest_token';

interface BookingInfo {
  referenceNumber: string;
  guestName: string;
  propertyName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  totalPrice: number;
  totalPaid: number;
  balance: number;
  currency: string;
  fullyPaid: boolean;
}

interface EftDetails {
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  branchCode: string;
  reference: string;
}

export default function PaymentPage() {
  const { ref } = useParams<{ ref: string }>();
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [booking, setBooking] = useState<BookingInfo | null>(null);
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  const [requestingLink, setRequestingLink] = useState(false);
  const [paying, setPaying] = useState(false);
  const [eftDetails, setEftDetails] = useState<EftDetails | null>(null);
  // PayFast sends the guest back to /pay/{ref}?status=success|cancelled.
  const [returnStatus, setReturnStatus] = useState<'success' | 'cancelled' | null>(null);
  const [methods, setMethods] = useState<{ payfast: boolean; snapscan: boolean; eft: boolean } | null>(null);

  // Which online methods this property has enabled (hides SnapScan unless enabled).
  const loadMethods = async (token: string) => {
    try {
      const res = await fetch(`${API_URL}/public/payments/methods`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const json = await res.json();
      setMethods(json?.data || json);
    } catch { /* fall back to the default buttons */ }
  };

  // Load the full booking (incl. amounts) using a redeemed guest session.
  const loadDetails = async (token: string) => {
    const res = await fetch(`${API_URL}/public/bookings/details`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(
        body.error?.message ||
          body.message ||
          'Your secure session has expired. Please request a new link.',
      );
    }
    const json = await res.json();
    const data = json?.data || json;
    const paymentSummary = data.paymentSummary;

    setBooking({
      referenceNumber: data.referenceNumber,
      guestName: data.guest
        ? `${data.guest.firstName || ''} ${data.guest.lastName || ''}`.trim()
        : '',
      propertyName: data.property?.name || '',
      checkIn: data.checkIn,
      checkOut: data.checkOut,
      nights: data.nights,
      totalPrice: Number(data.totalPrice),
      totalPaid: paymentSummary ? Number(paymentSummary.totalPaid) : 0,
      balance: paymentSummary ? Number(paymentSummary.balance) : Number(data.totalPrice),
      currency: data.currency || 'ZAR',
      fullyPaid: paymentSummary ? paymentSummary.fullyPaid : false,
    });
    if (data.guest?.email) setEmail(data.guest.email);
    setFound(true);
    loadMethods(token);
  };

  // On load: redeem a magic-link token from the URL (?token=...), or restore an
  // existing guest session from sessionStorage.
  useEffect(() => {
    const url = new URL(window.location.href);
    const urlToken = url.searchParams.get('token');
    const status = url.searchParams.get('status');
    if (status === 'success' || status === 'cancelled') setReturnStatus(status);

    const redeem = async (rawToken: string) => {
      setRedeeming(true);
      setError('');
      try {
        const res = await fetch(`${API_URL}/public/bookings/access-link/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: rawToken }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error?.message || body.message || 'This link is invalid or has expired.');
        }
        const json = await res.json();
        const data = json?.data || json;
        const sessionToken: string = data.token;
        try { sessionStorage.setItem(GUEST_TOKEN_KEY, sessionToken); } catch { /* ignore */ }
        setGuestToken(sessionToken);
        await loadDetails(sessionToken);
      } catch (err: any) {
        setError(err.message || 'This link is invalid or has expired.');
        try { sessionStorage.removeItem(GUEST_TOKEN_KEY); } catch { /* ignore */ }
      } finally {
        setRedeeming(false);
      }
    };

    if (urlToken) {
      // Strip the token from the address bar so it isn't leaked via history.
      url.searchParams.delete('token');
      window.history.replaceState({}, '', url.pathname + url.search);
      redeem(urlToken);
      return;
    }

    let stored: string | null = null;
    try { stored = sessionStorage.getItem(GUEST_TOKEN_KEY); } catch { /* ignore */ }
    if (stored) {
      setGuestToken(stored);
      loadDetails(stored).catch(() => {
        try { sessionStorage.removeItem(GUEST_TOKEN_KEY); } catch { /* ignore */ }
        setGuestToken(null);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // No session yet: email a one-time secure link. Always a generic 200 so the
  // endpoint can't be used to enumerate bookings or email addresses.
  const requestLink = async () => {
    setRequestingLink(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/public/bookings/access-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ referenceNumber: ref, email: email.trim() }),
      });
      if (!res.ok && res.status !== 200) {
        throw new Error('Could not send the link. Please try again shortly.');
      }
      setLinkSent(true);
    } catch (err: any) {
      setError(err.message || 'Could not send the link.');
    }
    setRequestingLink(false);
  };

  const payNow = async (paymentType: string = 'balance') => {
    if (!guestToken) return;
    setPaying(true);
    setError('');
    setEftDetails(null);
    try {
      const res = await fetch(`${API_URL}/public/payments/initiate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${guestToken}`,
        },
        body: JSON.stringify({ paymentType }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error?.message || body.message || 'Payment initiation failed');
      }
      const json = await res.json();
      const result = json?.data || json;

      if (result.redirectUrl) {
        window.location.href = result.redirectUrl;
      } else if (result.eftDetails) {
        setEftDetails(result.eftDetails);
        setPaying(false);
      }
    } catch (err: any) {
      setError(err.message);
      setPaying(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-slate-900">PropertyOS</h1>
          <p className="text-sm text-slate-500 mt-1">Secure Payment</p>
        </div>

        {returnStatus === 'success' && (
          <div className="mb-4 p-4 rounded-xl bg-green-50 border border-green-200 text-green-800 text-sm flex items-start gap-2">
            <CheckCircle size={18} className="flex-shrink-0 mt-0.5" />
            <span>
              Thank you, your payment was submitted. It can take a few minutes to be confirmed;
              you&apos;ll receive an email once it has been received.
            </span>
          </div>
        )}
        {returnStatus === 'cancelled' && (
          <div className="mb-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm flex items-start gap-2">
            <AlertCircle size={18} className="flex-shrink-0 mt-0.5" />
            <span>Payment was cancelled and you have not been charged. You can try again below.</span>
          </div>
        )}

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          {redeeming ? (
            <div className="p-8 text-center">
              <span className="inline-block animate-spin w-6 h-6 border-2 border-primary border-t-transparent rounded-full" />
              <p className="text-sm text-slate-500 mt-3">Verifying your secure link…</p>
            </div>
          ) : !found ? (
            <div className="p-6">
              <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 mx-auto mb-4">
                <CreditCard size={24} className="text-primary" />
              </div>
              <h2 className="text-lg font-semibold text-center mb-1">Pay for Booking</h2>
              <p className="text-sm text-slate-500 text-center mb-6">
                Reference: <span className="font-mono font-semibold">{ref}</span>
              </p>
              {error && (
                <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center gap-2">
                  <AlertCircle size={16} /> {error}
                </div>
              )}
              {linkSent ? (
                <div className="p-4 rounded-lg bg-green-50 border border-green-200 text-green-800 text-sm flex items-start gap-2">
                  <KeyRound size={16} className="flex-shrink-0 mt-0.5" />
                  <span>
                    If a booking matches those details, a secure payment link has been emailed to
                    the address on file. It expires in 30 minutes and can only be used once. Open it
                    to continue to payment.
                  </span>
                </div>
              ) : (
                <>
                  <p className="text-sm text-slate-500 mb-4">
                    For your security, we&apos;ll email a one-time secure link to the address on your
                    booking. Open it to view your balance and pay.
                  </p>
                  <div className="mb-4">
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Confirm your email address
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="your@email.com"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                    />
                  </div>
                  <button
                    onClick={requestLink}
                    disabled={!email || requestingLink}
                    className="w-full flex items-center justify-center gap-2 py-2.5 text-sm font-medium text-white bg-primary rounded-lg hover:bg-primary/90 disabled:opacity-50"
                  >
                    {requestingLink ? (
                      <span className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
                    ) : (
                      <Mail size={16} />
                    )}
                    Email me a secure payment link
                  </button>
                </>
              )}
            </div>
          ) : booking?.fullyPaid ? (
            <div className="p-8 text-center">
              <CheckCircle size={48} className="mx-auto text-green-500 mb-4" />
              <h2 className="text-lg font-semibold">Already Paid</h2>
              <p className="text-sm text-slate-500 mt-1">This booking has been fully paid. No balance due.</p>
            </div>
          ) : booking ? (
            <div className="p-6">
              <h2 className="text-lg font-semibold mb-4">Booking Summary</h2>
              {error && (
                <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center gap-2">
                  <AlertCircle size={16} /> {error}
                </div>
              )}
              <div className="space-y-3 mb-6">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Property</span>
                  <span className="font-medium">{booking.propertyName}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Guest</span>
                  <span>{booking.guestName}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Dates</span>
                  <span>{formatDate(booking.checkIn)} — {formatDate(booking.checkOut)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Nights</span>
                  <span>{booking.nights}</span>
                </div>
                <div className="border-t border-slate-100 pt-3 flex justify-between text-sm">
                  <span className="text-slate-500">Total</span>
                  <span>{formatCurrency(booking.totalPrice, booking.currency)}</span>
                </div>
                {booking.totalPaid > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Paid</span>
                    <span className="text-green-600">- {formatCurrency(booking.totalPaid, booking.currency)}</span>
                  </div>
                )}
                <div className="border-t border-slate-100 pt-3 flex justify-between">
                  <span className="font-semibold">Balance Due</span>
                  <span className="font-bold text-lg">{formatCurrency(booking.balance, booking.currency)}</span>
                </div>
              </div>

              {eftDetails ? (
                <div className="bg-slate-50 rounded-lg p-4 mb-4">
                  <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
                    <Building2 size={16} /> EFT Bank Details
                  </h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Bank</span>
                      <span className="font-medium">{eftDetails.bankName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Account Holder</span>
                      <span className="font-medium">{eftDetails.accountHolder}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Account Number</span>
                      <span className="font-mono font-medium">{eftDetails.accountNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Branch Code</span>
                      <span className="font-mono font-medium">{eftDetails.branchCode}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Reference</span>
                      <span className="font-mono font-bold">{eftDetails.reference}</span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 mt-3">
                    Please use your booking reference as payment reference.
                  </p>
                </div>
              ) : (
                <>
                  {(!methods || methods.payfast) && (
                    <>
                      <button
                        onClick={() => payNow('balance')}
                        disabled={paying}
                        className="w-full py-2.5 text-sm font-medium text-white bg-primary rounded-lg hover:bg-primary/90 disabled:opacity-50"
                      >
                        {paying ? 'Redirecting...' : `Pay ${formatCurrency(booking.balance, booking.currency)}`}
                      </button>
                      <p className="text-xs text-slate-400 text-center mt-2">
                        Secure payment via PayFast
                      </p>
                    </>
                  )}
                  {methods?.snapscan && (
                    <button
                      onClick={() => payNow('snapscan')}
                      disabled={paying}
                      className="w-full mt-3 py-2.5 text-sm font-medium text-white bg-[#E8503A] rounded-lg hover:bg-[#D04530] disabled:opacity-50"
                    >
                      Pay with SnapScan
                    </button>
                  )}
                  {(!methods || methods.eft) && (
                  <button
                    onClick={() => payNow('eft')}
                    disabled={paying}
                    className="w-full mt-3 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50"
                  >
                    Pay via EFT (Bank Transfer)
                  </button>
                  )}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
