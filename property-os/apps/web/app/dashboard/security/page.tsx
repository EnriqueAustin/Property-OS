"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import {
  Button,
  Field,
  Input,
  Notice,
  PageHeader,
  Panel,
  Status,
} from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { errorText } from "../_catalog/use-load";

export default function SecurityPage() {
  const { user, refreshUser } = useAuth();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Sign-in"
        description="Your own password and the extra code that protects your account."
      />
      <ChangePassword />
      <TwoFactor enabled={!!user?.twoFactorEnabled} onChange={refreshUser} />
    </div>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const mismatch = again.length > 0 && next !== again;
  const tooShort = next.length > 0 && next.length < 8;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (mismatch || tooShort) return;
    setBusy(true);
    setError("");
    setDone(false);
    try {
      await api.post("/auth/change-password", {
        currentPassword: current,
        newPassword: next,
      });
      setDone(true);
      setCurrent("");
      setNext("");
      setAgain("");
    } catch (err) {
      setError(errorText(err, "Your password was not changed. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="Change password"
      description="You will be signed out on your other devices."
    >
      <form onSubmit={submit} className="space-y-4">
        {done && (
          <Notice tone="positive">
            Password changed. Your other devices have been signed out.
          </Notice>
        )}
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Current password">
          <Input
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            required
          />
        </Field>
        <Field
          label="New password"
          hint="At least 8 characters."
          error={tooShort ? "Use at least 8 characters." : undefined}
        >
          <Input
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            required
          />
        </Field>
        <Field
          label="New password again"
          error={mismatch ? "These two do not match." : undefined}
        >
          <Input
            type="password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            autoComplete="new-password"
            required
          />
        </Field>
        <Button
          type="submit"
          loading={busy}
          disabled={!current || !next || !again || mismatch || tooShort}
        >
          Change password
        </Button>
      </form>
    </Panel>
  );
}

type Step = "idle" | "setup" | "recovery";

function TwoFactor({
  enabled,
  onChange,
}: {
  enabled: boolean;
  onChange: () => Promise<void>;
}) {
  const [step, setStep] = useState<Step>("idle");
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [disableValue, setDisableValue] = useState("");

  const guard = async (action: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const begin = () =>
    guard(async () => {
      const res = await api.post<{ otpauthUrl: string; qrDataUrl: string }>(
        "/auth/2fa/setup",
      );
      setQr(res.qrDataUrl);
      setSecret(new URL(res.otpauthUrl).searchParams.get("secret") ?? "");
      setStep("setup");
    }, "Setup did not start. Try again.");

  const confirm = (e: FormEvent) => {
    e.preventDefault();
    void guard(async () => {
      const res = await api.post<{ recoveryCodes: string[] }>(
        "/auth/2fa/enable",
        { code: code.trim() },
      );
      setCodes(res.recoveryCodes);
      setCode("");
      setStep("recovery");
      await onChange();
    }, "That code did not work. Check the app and try again.");
  };

  const disable = (e: FormEvent) => {
    e.preventDefault();
    void guard(async () => {
      const value = disableValue.trim();
      // Six digits is a code from the app; anything else is taken as the password.
      await api.post(
        "/auth/2fa/disable",
        /^\d{6}$/.test(value) ? { code: value } : { password: value },
      );
      setDisableValue("");
      await onChange();
    }, "The extra code was not turned off. Check what you entered.");
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      setError("Copying did not work. Write the codes down instead.");
    }
  };

  if (step === "recovery") {
    return (
      <Panel title="Save your recovery codes">
        <div className="space-y-4">
          <Notice tone="positive">The extra code is now on.</Notice>
          <p className="text-sm">
            Each code works once if you lose your phone. They are not shown
            again, so keep them somewhere safe.
          </p>
          <ul className="grid grid-cols-2 gap-2 rounded-md bg-sunken p-3 font-mono text-sm">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          {error && <Notice tone="critical">{error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={copy}>
              {copied ? "Copied" : "Copy codes"}
            </Button>
            <Button
              onClick={() => {
                setStep("idle");
                setCodes([]);
                setCopied(false);
              }}
            >
              I have saved them
            </Button>
          </div>
        </div>
      </Panel>
    );
  }

  if (enabled) {
    return (
      <Panel
        title="Extra sign-in code"
        actions={<Status value="on" label="On" tone="positive" />}
        description="You enter a code from your authenticator app each time you sign in."
      >
        <form onSubmit={disable} className="space-y-4">
          {error && <Notice tone="critical">{error}</Notice>}
          <Field label="To turn it off, enter a current code or your password">
            <Input
              value={disableValue}
              onChange={(e) => setDisableValue(e.target.value)}
              autoComplete="off"
              required
            />
          </Field>
          <Button
            type="submit"
            variant="danger"
            loading={busy}
            disabled={!disableValue.trim()}
          >
            Turn off extra code
          </Button>
        </form>
      </Panel>
    );
  }

  return (
    <Panel
      title="Extra sign-in code"
      description="Use an authenticator app such as Google Authenticator, Authy or 1Password. Anyone who gets your password still cannot sign in without it."
    >
      {error && (
        <Notice tone="critical" className="mb-4">
          {error}
        </Notice>
      )}
      {step === "idle" ? (
        <Button loading={busy} onClick={begin}>
          Set up extra code
        </Button>
      ) : (
        <form onSubmit={confirm} className="space-y-4">
          <p className="text-sm">1. Scan this with your authenticator app.</p>
          {qr && (
            <img
              src={qr}
              alt="QR code for your authenticator app"
              className="size-44 rounded-md border border-border bg-white"
            />
          )}
          {secret && (
            <p className="text-sm text-muted">
              Cannot scan? Enter this key instead:{" "}
              <code className="break-all font-mono text-ink">{secret}</code>
            </p>
          )}
          <Field label="2. Enter the 6-digit code the app shows">
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="sm:max-w-48"
              required
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              loading={busy}
              disabled={code.trim().length < 6}
            >
              Turn on
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                setStep("idle");
                setError("");
                setCode("");
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}
