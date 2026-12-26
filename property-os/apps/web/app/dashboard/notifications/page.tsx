"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Button,
  DataList,
  Field,
  PageHeader,
  Panel,
  Select,
  Status,
} from "../../components/ui";
import type { Tone } from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { useFlash } from "../_catalog/flash";
import { errorText } from "../_catalog/use-load";
import { EmailWording } from "./templates";

interface MessageRecord {
  id: string;
  channel: string;
  template: string;
  recipient_email: string | null;
  recipient_phone: string | null;
  subject: string | null;
  status: string;
  sent_at: string | null;
  error_message: string | null;
  created_at: string;
}

interface Page {
  data: MessageRecord[];
  meta?: { page: number; totalPages: number; total: number };
}

const STATUS: Record<string, [string, Tone]> = {
  sent: ["Sent", "positive"],
  delivered: ["Delivered", "positive"],
  pending: ["Waiting to send", "attention"],
  failed: ["Not sent", "critical"],
};

// The API has no "is a provider connected" endpoint, so this reads the recent log instead.
const NOT_CONNECTED = /not configured|no email provider|missing/i;

function channelState(
  recent: MessageRecord[] | null,
  channel: "email" | "whatsapp",
): { label: string; tone: Tone; detail: string } {
  const latest = recent?.find((m) => m.channel.toLowerCase() === channel);
  if (!latest)
    return {
      label: "No messages yet",
      tone: "neutral",
      detail: "Nothing has been sent or tried on this channel.",
    };
  if (
    latest.status === "failed" &&
    NOT_CONNECTED.test(latest.error_message ?? "")
  ) {
    return {
      label: "Not connected",
      tone: "critical",
      detail:
        "Messages are only recorded here. No provider is set up, so guests do not receive them.",
    };
  }
  if (latest.status === "failed")
    return {
      label: "Last one failed",
      tone: "attention",
      detail: latest.error_message || "The last message did not go out.",
    };
  return {
    label: "Sending",
    tone: "positive",
    detail: `Last message ${formatDateTime(latest.sent_at ?? latest.created_at)}.`,
  };
}

export default function MessagesPage() {
  const { property, can } = useAuth();
  const propertyId = property?.id;
  const flash = useFlash();
  const [tab, setTab] = useState<"log" | "wording">("log");
  const [channel, setChannel] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Page | null>(null);
  const [recent, setRecent] = useState<MessageRecord[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [resending, setResending] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!propertyId) return;
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (channel) params.set("channel", channel);
    if (status) params.set("status", status);
    try {
      const [list, latest] = await Promise.all([
        api.get<Page>(`/properties/${propertyId}/notifications?${params}`),
        api.get<Page>(
          `/properties/${propertyId}/notifications?page=1&limit=30`,
        ),
      ]);
      setResult(list);
      setRecent([...(latest.data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)));
      setError("");
    } catch (err) {
      setError(errorText(err, "The message log did not load."));
    } finally {
      setLoading(false);
    }
  }, [propertyId, page, channel, status]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const resend = async (m: MessageRecord) => {
    setResending(m.id);
    try {
      await api.post(`/properties/${propertyId}/notifications/${m.id}/resend`);
      flash.show("Sent again.");
      await load();
    } catch (err) {
      flash.show(errorText(err, "It did not send. Try again."), "critical");
    } finally {
      setResending(null);
    }
  };

  const email = channelState(recent, "email");
  const whatsapp = channelState(recent, "whatsapp");
  const canResend = can("notifications:manage");
  const totalPages = result?.meta?.totalPages ?? 1;
  const channelName = (m: MessageRecord) => (m.channel.toLowerCase() === 'email' ? 'Email' : 'WhatsApp');
  const to = (m: MessageRecord) =>
    m.recipient_email || m.recipient_phone || "–";
  const kind = (m: MessageRecord) => m.template.replace(/_/g, " ");
  const badge = (m: MessageRecord) => {
    const [text, tone] = STATUS[m.status.toLowerCase()] ?? [m.status, "neutral" as Tone];
    return <Status value={m.status} label={text} tone={tone} />;
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Messages"
        description="Emails and WhatsApp messages to guests and to you, and what they say."
      />

      <Panel
        title="Are messages really going out?"
        description="Worked out from your last 30 messages, not a live check."
        className="mb-6"
      >
        <dl className="divide-y divide-border">
          {[
            ["Email", email],
            ["WhatsApp", whatsapp],
          ].map(([name, s]) => {
            const state = s as typeof email;
            return (
              <div
                key={name as string}
                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <dt className="font-medium">{name as string}</dt>
                  <dd className="text-sm text-muted">{state.detail}</dd>
                </div>
                <Status
                  value={state.label}
                  label={state.label}
                  tone={state.tone}
                />
              </div>
            );
          })}
        </dl>
      </Panel>

      <div role="group" aria-label="Messages view" className="mb-4 flex gap-2">
        <Button
          variant={tab === "log" ? "primary" : "secondary"}
          aria-pressed={tab === "log"}
          onClick={() => setTab("log")}
        >
          Message log
        </Button>
        <Button
          variant={tab === "wording" ? "primary" : "secondary"}
          aria-pressed={tab === "wording"}
          onClick={() => setTab("wording")}
        >
          Email wording
        </Button>
      </div>

      {tab === "wording" ? (
        <EmailWording />
      ) : (
        <>
          {flash.notice}
          <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-md">
            <Field label="Channel">
              <Select
                value={channel}
                onChange={(e) => {
                  setChannel(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All</option>
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
              </Select>
            </Field>
            <Field label="Result">
              <Select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All</option>
                <option value="sent">Sent</option>
                <option value="pending">Waiting to send</option>
                <option value="failed">Not sent</option>
              </Select>
            </Field>
          </div>
          <Panel flush>
            <DataList
              label="Message log"
              rows={result?.data ?? null}
              loading={loading}
              error={error}
              onRetry={() => {
                setLoading(true);
                void load();
              }}
              rowKey={(m) => m.id}
              columns={[
                {
                  key: "to",
                  header: "To",
                  cell: (m) => (
                    <span>{channelName(m)}: {to(m)}</span>
                  ),
                },
                {
                  key: "what",
                  header: "What",
                  cell: kind,
                },
                { key: "status", header: "Result", cell: badge },
                {
                  key: "when",
                  header: "When",
                  cell: (m) => formatDateTime(m.sent_at ?? m.created_at),
                  wideOnly: true,
                },
                {
                  key: "act",
                  header: "",
                  align: "right",
                  cell: (m) =>
                    m.status === "failed" && canResend ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={resending === m.id}
                        onClick={() => resend(m)}
                      >
                        Send again
                      </Button>
                    ) : null,
                },
              ]}
              phone={(m) => ({
                title: kind(m),
                aside: badge(m),
                detail: (
                  <span className="block">
                    {m.channel === "email" ? "Email" : "WhatsApp"} to {to(m)} ·{" "}
                    {formatDateTime(m.sent_at ?? m.created_at)}
                    {m.status === "failed" && m.error_message && (
                      <span className="block text-critical">
                        {m.error_message}
                      </span>
                    )}
                    {m.status === "failed" && canResend && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-2"
                        loading={resending === m.id}
                        onClick={() => resend(m)}
                      >
                        Send again
                      </Button>
                    )}
                  </span>
                ),
              })}
              empty={{
                title: "No messages yet",
                body: "Confirmations, reminders and review requests appear here once guests book.",
              }}
            />
          </Panel>
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between gap-3 text-sm">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Newer
              </Button>
              <span className="text-muted">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="secondary"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                Older
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
