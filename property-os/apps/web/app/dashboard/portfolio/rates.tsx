"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import {
  Button,
  DataList,
  Dialog,
  Field,
  Input,
  Panel,
  Select,
  Status,
} from "../../components/ui";
import { api } from "../../lib/api";
import { signedPercent } from "../_catalog/text";
import { useFlash } from "../_catalog/flash";
import { CheckRow } from "../_catalog/check-row";
import { errorText, useLoad } from "../_catalog/use-load";

interface PricingRule {
  id: string;
  property_id: string;
  name: string;
  rule_type: string;
  modifier_percent: number;
  is_active: boolean;
}

interface AllRules {
  properties: { id: string; name: string }[];
  rules: PricingRule[];
}

const RULE_TYPES: Record<string, string> = {
  weekend: "Weekends",
  weekday: "Weekdays",
  last_minute: "Last minute",
  early_bird: "Booked early",
  length_of_stay: "Longer stays",
  occupancy: "When it is quiet",
};

const BLANK = {
  name: "",
  ruleType: "weekend",
  percent: "10",
  propertyIds: [] as string[],
};

export function RateRules({ canManage }: { canManage: boolean }) {
  const flash = useFlash();
  const { data, error, loading, retry, reload } = useLoad(() =>
    api.get<AllRules>("/pricing/all"),
  );
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(BLANK);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const properties = data?.properties ?? [];
  const nameOf = (id: string) =>
    properties.find((p) => p.id === id)?.name ?? "Unknown property";
  const percent = Number(form.percent);
  const valid =
    form.name.trim() &&
    form.propertyIds.length > 0 &&
    form.percent.trim() !== "" &&
    !Number.isNaN(percent);

  const toggle = (id: string) =>
    setForm((f) => ({
      ...f,
      propertyIds: f.propertyIds.includes(id)
        ? f.propertyIds.filter((p) => p !== id)
        : [...f.propertyIds, id],
    }));

  const submit = async () => {
    setBusy(true);
    setFormError("");
    try {
      await api.post("/pricing/bulk", {
        name: form.name.trim(),
        rule_type: form.ruleType,
        modifier_percent: percent,
        property_ids: form.propertyIds,
      });
      await reload();
      flash.show(
        `"${form.name.trim()}" was added to ${form.propertyIds.length} ${form.propertyIds.length === 1 ? "property" : "properties"}.`,
      );
      setOpen(false);
      setForm(BLANK);
    } catch (err) {
      setFormError(errorText(err, "The rule was not added. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {flash.notice}
      {canManage && (
        <div className="mb-4">
          <Button
            icon={<Plus size={16} aria-hidden />}
            onClick={() => {
              setFormError("");
              setOpen(true);
            }}
          >
            Add a rule to several properties
          </Button>
        </div>
      )}
      <Panel flush>
        <DataList
          label="Price rules across properties"
          rows={data?.rules ?? null}
          loading={loading}
          error={error}
          onRetry={retry}
          rowKey={(r) => r.id}
          columns={[
            {
              key: "property",
              header: "Property",
              cell: (r) => nameOf(r.property_id),
            },
            { key: "rule", header: "Rule", cell: (r) => r.name },
            {
              key: "type",
              header: "Applies to",
              cell: (r) => RULE_TYPES[r.rule_type] ?? r.rule_type,
            },
            {
              key: "change",
              header: "Price change",
              align: "right",
              cell: (r) => signedPercent(Number(r.modifier_percent)),
            },
            {
              key: "on",
              header: "State",
              cell: (r) => (
                <Status
                  value={r.is_active ? "on" : "off"}
                  label={r.is_active ? "On" : "Off"}
                  tone={r.is_active ? "positive" : "neutral"}
                />
              ),
            },
          ]}
          phone={(r) => ({
            title: r.name,
            aside: (
              <span className="tabular font-medium">
                {signedPercent(Number(r.modifier_percent))}
              </span>
            ),
            detail: `${nameOf(r.property_id)} · ${RULE_TYPES[r.rule_type] ?? r.rule_type}${r.is_active ? "" : " · Off"}`,
          })}
          empty={{
            title: "No price rules yet",
            body: "Add a rule here to apply it to several properties at once, or set rules on each property.",
          }}
        />
      </Panel>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Add a rule to several properties"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={busy} disabled={!valid} onClick={submit}>
              Add rule
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Rule name">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Weekend rate"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Applies to">
              <Select
                value={form.ruleType}
                onChange={(e) => setForm({ ...form, ruleType: e.target.value })}
              >
                {Object.entries(RULE_TYPES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Price change (%)" hint="Use a minus for a discount.">
              <Input
                type="number"
                inputMode="decimal"
                step="0.5"
                value={form.percent}
                onChange={(e) => setForm({ ...form, percent: e.target.value })}
              />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Add it to</legend>
            {properties.map((p) => (
              <CheckRow
                key={p.id}
                label={p.name}
                checked={form.propertyIds.includes(p.id)}
                onChange={() => toggle(p.id)}
              />
            ))}
            <Button
              variant="quiet"
              size="sm"
              onClick={() =>
                setForm({ ...form, propertyIds: properties.map((p) => p.id) })
              }
            >
              Select all
            </Button>
          </fieldset>
          {formError && (
            <p role="alert" className="text-sm text-critical">
              {formError}
            </p>
          )}
        </div>
      </Dialog>
    </>
  );
}
