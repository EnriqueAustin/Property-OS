"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import {
  Button,
  DataList,
  Dialog,
  Field,
  Input,
  PageHeader,
  Panel,
  Select,
  Status,
} from "../../components/ui";
import { useAuth } from "../../lib/auth-context";
import { api } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { ConfirmDialog } from "../_catalog/confirm-dialog";
import { useFlash } from "../_catalog/flash";
import { asList, errorText, useLoad } from "../_catalog/use-load";
import { ROLES, roleLabel } from "./roles";

interface StaffMember {
  id: string;
  role: string;
  is_active: boolean;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  last_login_at: string | null;
}

const BLANK = {
  email: "",
  first_name: "",
  last_name: "",
  phone: "",
  role: "staff",
};
const fullName = (m: StaffMember) => `${m.first_name} ${m.last_name}`.trim();

export default function StaffPage() {
  const { can, role: myRole } = useAuth();
  const canManage = can("staff:manage");
  const isOwner = myRole === "owner";
  const flash = useFlash();
  const { data, error, loading, reload, retry, propertyId } = useLoad((id) =>
    api.get<StaffMember[]>(`/properties/${id}/staff`),
  );
  const members = data ? asList(data) : null;

  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(BLANK);
  const [formError, setFormError] = useState("");
  const [open, setOpen] = useState<StaffMember | null>(null);
  const [removing, setRemoving] = useState<StaffMember | null>(null);
  const [busy, setBusy] = useState(false);

  // Only owners may hand out or change the owner and manager roles.
  const roleChoices = ROLES.filter(
    (r) => isOwner || (r.value !== "owner" && r.value !== "manager"),
  );

  const run = async (
    action: () => Promise<unknown>,
    done: string,
    after?: () => void,
  ) => {
    setBusy(true);
    try {
      await action();
      await reload();
      flash.show(done);
      after?.();
    } catch (err) {
      flash.show(errorText(err, "That did not work. Try again."), "critical");
    } finally {
      setBusy(false);
    }
  };

  const invite = async () => {
    if (!propertyId) return;
    setBusy(true);
    setFormError("");
    try {
      const body: Record<string, string> = {
        email: form.email.trim(),
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        role: form.role,
      };
      if (form.phone.trim()) body.phone = form.phone.trim();
      await api.post(`/properties/${propertyId}/staff`, body);
      await reload();
      flash.show(
        `${form.first_name.trim()} was added. We emailed them a link to set a password.`,
      );
      setAdding(false);
      setForm(BLANK);
    } catch (err) {
      setFormError(errorText(err, "Could not add this person."));
    } finally {
      setBusy(false);
    }
  };

  const ownerRowLocked = (m: StaffMember) =>
    !isOwner && (m.role === "owner" || m.role === "manager");
  const formValid =
    form.email.includes("@") && form.first_name.trim() && form.last_name.trim();
  const selectedRole = ROLES.find((r) => r.value === form.role);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Staff"
        description="Who can sign in to this property, and what they can do."
        actions={
          canManage && (
            <Button
              icon={<Plus size={16} aria-hidden />}
              onClick={() => {
                setFormError("");
                setAdding(true);
              }}
            >
              Add a person
            </Button>
          )
        }
      />
      {flash.notice}

      <Panel flush className="mb-6">
        <DataList
          label="Staff"
          rows={members}
          loading={loading}
          error={error}
          onRetry={retry}
          rowKey={(m) => m.id}
          openLabel={(m) => `Open ${fullName(m)}`}
          onOpen={canManage ? setOpen : undefined}
          columns={[
            { key: "name", header: "Name", cell: (m) => fullName(m) },
            {
              key: "email",
              header: "Email",
              cell: (m) => <span className="text-muted">{m.email}</span>,
            },
            { key: "role", header: "Role", cell: (m) => roleLabel(m.role) },
            {
              key: "last",
              header: "Last signed in",
              cell: (m) =>
                m.last_login_at
                  ? formatDate(m.last_login_at.slice(0, 10))
                  : "Not yet",
              wideOnly: true,
            },
            {
              key: "state",
              header: "Access",
              cell: (m) => (
                <Status
                  value={m.is_active ? "active" : "off"}
                  label={m.is_active ? "Can sign in" : "Switched off"}
                  tone={m.is_active ? "positive" : "neutral"}
                />
              ),
            },
          ]}
          phone={(m) => ({
            title: fullName(m),
            aside: (
              <Status
                value={m.is_active ? "active" : "off"}
                label={m.is_active ? "Can sign in" : "Switched off"}
                tone={m.is_active ? "positive" : "neutral"}
              />
            ),
            detail: `${roleLabel(m.role)} · ${m.email}`,
          })}
          empty={{
            title: "Just you so far",
            body: "Add the people who help run the property. Each gets their own sign-in.",
          }}
        />
      </Panel>

      <Panel
        title="What each role can do"
        description="Pick the smallest role that gets the job done."
      >
        <dl className="divide-y divide-border">
          {ROLES.map((r) => (
            <div key={r.value} className="py-3 first:pt-0 last:pb-0">
              <dt className="font-medium">{r.label}</dt>
              <dd className="mt-1 text-sm">{r.can}</dd>
              <dd className="mt-0.5 text-sm text-muted">{r.cannot}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add a person"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button loading={busy} disabled={!formValid} onClick={invite}>
              Add and email them
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">
              <Input
                value={form.first_name}
                onChange={(e) =>
                  setForm({ ...form, first_name: e.target.value })
                }
                autoComplete="off"
              />
            </Field>
            <Field label="Last name">
              <Input
                value={form.last_name}
                onChange={(e) =>
                  setForm({ ...form, last_name: e.target.value })
                }
                autoComplete="off"
              />
            </Field>
          </div>
          <Field
            label="Email"
            hint="They get a link to set their own password."
          >
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              autoComplete="off"
            />
          </Field>
          <Field label="Phone" optional>
            <Input
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </Field>
          <Field
            label="Role"
            hint={selectedRole && `${selectedRole.can} ${selectedRole.cannot}`}
          >
            <Select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
            >
              {roleChoices.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
          {formError && (
            <p role="alert" className="text-sm text-critical">
              {formError}
            </p>
          )}
        </div>
      </Dialog>

      <Dialog
        open={!!open}
        onClose={() => setOpen(null)}
        title={open ? fullName(open) : ""}
        footer={
          <Button variant="secondary" onClick={() => setOpen(null)}>
            Done
          </Button>
        }
      >
        {open && (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              {open.email}
              {open.phone ? ` · ${open.phone}` : ""}
            </p>
            {ownerRowLocked(open) ? (
              <p className="text-sm">
                Only an owner can change an owner or manager.
              </p>
            ) : (
              <>
                <Field
                  label="Role"
                  hint={ROLES.find((r) => r.value === open.role)?.can}
                >
                  <Select
                    value={open.role}
                    disabled={busy}
                    onChange={(e) => {
                      const role = e.target.value;
                      void run(
                        () =>
                          api.patch(
                            `/properties/${propertyId}/staff/${open.id}/role`,
                            { role },
                          ),
                        `${fullName(open)} is now ${roleLabel(role).toLowerCase()}.`,
                        () => setOpen({ ...open, role }),
                      );
                    }}
                  >
                    {roleChoices
                      .concat(
                        ROLES.filter(
                          (r) =>
                            r.value === open.role && !roleChoices.includes(r),
                        ),
                      )
                      .map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                  </Select>
                </Field>
                <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                  <Button
                    variant="secondary"
                    loading={busy}
                    onClick={() =>
                      run(
                        () =>
                          api.patch(
                            `/properties/${propertyId}/staff/${open.id}/toggle-active`,
                            {},
                          ),
                        open.is_active
                          ? `${fullName(open)} can no longer sign in.`
                          : `${fullName(open)} can sign in again.`,
                        () => setOpen({ ...open, is_active: !open.is_active }),
                      )
                    }
                  >
                    {open.is_active
                      ? "Switch off sign-in"
                      : "Switch sign-in back on"}
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => {
                      setRemoving(open);
                      setOpen(null);
                    }}
                  >
                    Remove from property
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        open={!!removing}
        title={removing ? `Remove ${fullName(removing)}?` : ""}
        confirmLabel="Remove"
        busy={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() =>
          removing &&
          run(
            () => api.delete(`/properties/${propertyId}/staff/${removing.id}`),
            `${fullName(removing)} was removed.`,
            () => setRemoving(null),
          )
        }
      >
        They lose access to this property straight away. Their past activity
        stays in the activity log.
      </ConfirmDialog>
    </div>
  );
}
