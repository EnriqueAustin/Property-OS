'use client';

import { useState } from 'react';
import { useAuth } from '../../lib/auth-context';
import { api } from '../../lib/api';

export default function SecurityPage() {
  const { user, refreshUser } = useAuth();

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Security</h1>
        <p className="text-sm text-muted mt-1">Manage your password and two-factor authentication.</p>
      </div>

      <ChangePasswordCard />
      <TwoFactorCard enabled={!!user?.twoFactorEnabled} onChange={refreshUser} />
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-xl border border-border shadow-sm p-6 space-y-4">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

function ChangePasswordCard() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setDone(false);
    if (next !== confirm) {
      setError('New passwords do not match');
      return;
    }
    if (next.length < 8) {
      setError('New password must be at least 8 characters');
      return;
    }
    setLoading(true);
    try {
      await api.post('/auth/change-password', { currentPassword: current, newPassword: next });
      setDone(true);
      setCurrent('');
      setNext('');
      setConfirm('');
    } catch (err: any) {
      setError(err?.message || 'Could not change password');
    }
    setLoading(false);
  };

  return (
    <Card title="Change password">
      <form onSubmit={submit} className="space-y-4">
        {error && <div className="p-3 rounded-lg bg-danger/10 text-danger text-sm">{error}</div>}
        {done && (
          <div className="p-3 rounded-lg bg-accent/10 text-accent text-sm">
            Password changed. Other devices have been signed out.
          </div>
        )}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Current password</label>
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required
            className="w-full px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">New password</label>
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8}
            className="w-full px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Confirm new password</label>
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required
            className="w-full px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
        </div>
        <button type="submit" disabled={loading}
          className="py-2 px-4 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50 transition">
          {loading ? 'Saving...' : 'Change password'}
        </button>
      </form>
    </Card>
  );
}

function TwoFactorCard({ enabled, onChange }: { enabled: boolean; onChange: () => Promise<void> }) {
  const [step, setStep] = useState<'idle' | 'setup' | 'recovery'>('idle');
  const [qr, setQr] = useState('');
  const [otpauth, setOtpauth] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [disableValue, setDisableValue] = useState('');
  const [disableError, setDisableError] = useState('');

  const beginSetup = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{ otpauthUrl: string; qrDataUrl: string }>('/auth/2fa/setup');
      setQr(res.qrDataUrl);
      setOtpauth(res.otpauthUrl);
      setStep('setup');
    } catch (err: any) {
      setError(err?.message || 'Could not start 2FA setup');
    }
    setLoading(false);
  };

  const confirmEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{ recoveryCodes: string[] }>('/auth/2fa/enable', { code: code.trim() });
      setRecoveryCodes(res.recoveryCodes);
      setStep('recovery');
      setCode('');
      await onChange();
    } catch (err: any) {
      setError(err?.message || 'Invalid code');
    }
    setLoading(false);
  };

  const disable = async (e: React.FormEvent) => {
    e.preventDefault();
    setDisableError('');
    setLoading(true);
    try {
      const value = disableValue.trim();
      // A 6-digit value is treated as a TOTP code, anything else as a password.
      const body = /^\d{6}$/.test(value) ? { code: value } : { password: value };
      await api.post('/auth/2fa/disable', body);
      setDisableValue('');
      await onChange();
    } catch (err: any) {
      setDisableError(err?.message || 'Could not disable 2FA');
    }
    setLoading(false);
  };

  if (enabled) {
    return (
      <Card title="Two-factor authentication">
        <div className="flex items-center gap-2 text-sm">
          <span className="inline-flex items-center rounded-full bg-accent/10 text-accent px-2.5 py-0.5 text-xs font-medium">Enabled</span>
          <span className="text-muted">Your account is protected by an authenticator app.</span>
        </div>
        <form onSubmit={disable} className="space-y-3 pt-2">
          {disableError && <div className="p-3 rounded-lg bg-danger/10 text-danger text-sm">{disableError}</div>}
          <label className="block text-sm font-medium text-slate-700">Disable 2FA</label>
          <p className="text-xs text-muted">Enter a current 6-digit code or your account password to turn off two-factor authentication.</p>
          <div className="flex gap-2">
            <input type="text" value={disableValue} onChange={(e) => setDisableValue(e.target.value)} required
              placeholder="Code or password"
              className="flex-1 px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
            <button type="submit" disabled={loading}
              className="py-2 px-4 bg-danger text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 transition">
              Disable
            </button>
          </div>
        </form>
      </Card>
    );
  }

  return (
    <Card title="Two-factor authentication">
      {error && <div className="p-3 rounded-lg bg-danger/10 text-danger text-sm">{error}</div>}

      {step === 'idle' && (
        <>
          <p className="text-sm text-muted">
            Add a second layer of security with an authenticator app (Google Authenticator, 1Password, Authy).
          </p>
          <button type="button" onClick={beginSetup} disabled={loading}
            className="py-2 px-4 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50 transition">
            {loading ? 'Starting...' : 'Set up 2FA'}
          </button>
        </>
      )}

      {step === 'setup' && (
        <form onSubmit={confirmEnable} className="space-y-4">
          <p className="text-sm text-muted">1. Scan this QR code with your authenticator app.</p>
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="2FA QR code" className="w-44 h-44 border border-border rounded-lg" />
          )}
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">Can&apos;t scan? Enter the setup key manually</summary>
            <code className="block mt-2 break-all bg-slate-50 p-2 rounded">{otpauth}</code>
          </details>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">2. Enter the 6-digit code</label>
            <input type="text" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required
              placeholder="123456"
              className="w-full px-3 py-2 border border-border rounded-lg text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={loading}
              className="py-2 px-4 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-50 transition">
              {loading ? 'Verifying...' : 'Enable 2FA'}
            </button>
            <button type="button" onClick={() => { setStep('idle'); setError(''); setCode(''); }}
              className="py-2 px-4 text-sm text-muted hover:text-primary transition">
              Cancel
            </button>
          </div>
        </form>
      )}

      {step === 'recovery' && (
        <div className="space-y-3">
          <div className="p-3 rounded-lg bg-accent/10 text-accent text-sm font-medium">2FA is now enabled.</div>
          <p className="text-sm text-slate-700">
            Save these recovery codes somewhere safe. Each can be used once if you lose access to your
            authenticator app. <strong>They won&apos;t be shown again.</strong>
          </p>
          <div className="grid grid-cols-2 gap-2 bg-slate-50 border border-border rounded-lg p-3 font-mono text-sm">
            {recoveryCodes.map((rc) => (
              <span key={rc}>{rc}</span>
            ))}
          </div>
          <button type="button"
            onClick={() => {
              try { navigator.clipboard?.writeText(recoveryCodes.join('\n')); } catch { /* ignore */ }
            }}
            className="py-2 px-4 border border-border rounded-lg text-sm font-medium hover:bg-slate-50 transition">
            Copy codes
          </button>
          <button type="button" onClick={() => { setStep('idle'); setRecoveryCodes([]); }}
            className="block text-sm text-primary hover:underline">
            I&apos;ve saved my codes
          </button>
        </div>
      )}
    </Card>
  );
}
