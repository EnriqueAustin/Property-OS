"use client";

import { useState } from "react";
import {
  Button,
  DataList,
  Dialog,
  Field,
  Input,
  Notice,
  Panel,
  Status,
  Textarea,
} from "../../components/ui";
import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { ConfirmDialog } from "../_catalog/confirm-dialog";
import { useFlash } from "../_catalog/flash";
import { errorText, useLoad } from "../_catalog/use-load";

interface EmailTemplate {
  id: string;
  template_type: string;
  subject: string;
  body_html: string;
  updated_at: string;
}

const LABELS: Record<string, string> = {
  booking_confirmation: "Booking confirmation",
  booking_cancellation: "Booking cancellation",
  new_booking_alert: "New booking alert (to you)",
  payment_received: "Payment received",
  pre_arrival: "Before arrival",
  post_stay_review: "Review request after the stay",
  booking_modified: "Booking changed",
};

const label = (type: string) => LABELS[type] ?? type.replace(/_/g, " ");

export function EmailWording() {
  const flash = useFlash();
  const { data, error, loading, retry, reload, propertyId } = useLoad(
    async (id) => {
      const [templates, variables] = await Promise.all([
        api.get<EmailTemplate[]>(`/properties/${id}/email-templates`),
        api.get<Record<string, string[]>>(
          `/properties/${id}/email-templates/variables`,
        ),
      ]);
      return {
        templates: Array.isArray(templates) ? templates : [],
        variables: variables ?? {},
      };
    },
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [resetting, setResetting] = useState<EmailTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  const types = Object.keys(LABELS);
  const rows = data
    ? types.map((type) => ({
        type,
        existing: data.templates.find((t) => t.template_type === type),
      }))
    : null;
  const variables = (editing && data?.variables[editing]) || [];

  const edit = (type: string) => {
    const existing = data?.templates.find((t) => t.template_type === type);
    setSubject(existing?.subject ?? "");
    setBody(existing?.body_html ?? "");
    setFormError("");
    setEditing(type);
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setFormError("");
    try {
      await api.put(`/properties/${propertyId}/email-templates/${editing}`, {
        subject,
        bodyHtml: body,
      });
      await reload();
      flash.show(`${label(editing)} saved.`);
      setEditing(null);
    } catch (err) {
      setFormError(errorText(err, "This did not save. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!resetting) return;
    setBusy(true);
    try {
      await api.delete(
        `/properties/${propertyId}/email-templates/${resetting.id}`,
      );
      await reload();
      flash.show(
        `${label(resetting.template_type)} is back to our standard wording.`,
      );
    } catch (err) {
      flash.show(errorText(err, "This did not reset. Try again."), "critical");
    } finally {
      setBusy(false);
      setResetting(null);
    }
  };

  return (
    <>
      {flash.notice}
      <Panel flush>
        <DataList
          label="Email wording"
          rows={rows}
          loading={loading}
          error={error}
          onRetry={retry}
          rowKey={(r) => r.type}
          openLabel={(r) => `Edit ${label(r.type)}`}
          onOpen={(r) => edit(r.type)}
          columns={[
            { key: "name", header: "Email", cell: (r) => label(r.type) },
            {
              key: "state",
              header: "Wording",
              cell: (r) =>
                r.existing ? (
                  <Status value="custom" label="Your own" tone="info" />
                ) : (
                  <Status value="standard" label="Standard" tone="neutral" />
                ),
            },
            {
              key: "updated",
              header: "Last changed",
              cell: (r) =>
                r.existing ? formatDateTime(r.existing.updated_at) : "–",
              wideOnly: true,
            },
          ]}
          phone={(r) => ({
            title: label(r.type),
            aside: r.existing ? (
              <Status value="custom" label="Your own" tone="info" />
            ) : (
              <Status value="standard" label="Standard" tone="neutral" />
            ),
            detail: r.existing
              ? `Changed ${formatDateTime(r.existing.updated_at)}`
              : "Using our standard wording",
          })}
          empty={{ title: "No emails to edit" }}
        />
      </Panel>

      <Dialog
        wide
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? label(editing) : ""}
        footer={
          <>
            {editing &&
              data?.templates.some((t) => t.template_type === editing) && (
                <Button
                  variant="quiet"
                  className="mr-auto"
                  onClick={() => {
                    setResetting(
                      data.templates.find((t) => t.template_type === editing) ??
                        null,
                    );
                    setEditing(null);
                  }}
                >
                  Back to standard wording
                </Button>
              )}
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              loading={busy}
              disabled={!subject.trim() || !body.trim()}
              onClick={save}
            >
              Save wording
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field
            label="Subject"
            hint="Placeholders such as {{guestName}} are filled in for each guest."
          >
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </Field>
          <Field label="Message (HTML)">
            <Textarea
              rows={12}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="font-mono"
            />
          </Field>
          {variables.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium">
                Tap to add a placeholder
              </p>
              <div className="flex flex-wrap gap-2">
                {variables.map((v) => (
                  <Button
                    key={v}
                    variant="secondary"
                    size="sm"
                    onClick={() => setBody((b) => `${b}{{${v}}}`)}
                  >
                    {`{{${v}}}`}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {formError && <Notice tone="critical">{formError}</Notice>}
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!resetting}
        title={resetting ? `Reset ${label(resetting.template_type)}?` : ""}
        confirmLabel="Use standard wording"
        busy={busy}
        onConfirm={reset}
        onClose={() => setResetting(null)}
      >
        Your own wording for this email is deleted and guests get our standard
        wording again.
      </ConfirmDialog>
    </>
  );
}
