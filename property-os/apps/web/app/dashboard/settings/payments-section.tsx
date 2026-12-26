"use client";

import { Field, Input, Notice, Select } from "../../components/ui";
import { api } from "../../lib/api";
import { CheckRow } from "../_catalog/check-row";
import { SectionPanel, useSection } from "./section";

export interface PaymentSettingsRecord {
  payfast_merchant_id?: string;
  payfast_merchant_key?: string;
  payfast_passphrase?: string;
  payfast_sandbox?: boolean;
  payfast_enabled?: boolean;
  snapscan_enabled?: boolean;
  eft_enabled?: boolean;
  eft_bank_name?: string;
  eft_account_holder?: string;
  eft_account_number?: string;
  eft_branch_code?: string;
  eft_account_type?: string;
  eft_hold_hours?: number;
}

const need = (on: boolean, value: string, message: string) =>
  on && !value.trim() ? message : undefined;

export function PaymentsSection({
  propertyId,
  canEdit,
  record,
}: {
  propertyId: string;
  canEdit: boolean;
  record: PaymentSettingsRecord;
}) {
  // An API that doesn't know the hold yet must not be sent it.
  const holdKnown = record.eft_hold_hours !== undefined;
  const hasKey = !!record.payfast_merchant_key;
  const hasPassphrase = !!record.payfast_passphrase;
  const section = useSection(
    {
      payfastEnabled: record.payfast_enabled ?? false,
      payfastSandbox: record.payfast_sandbox ?? true,
      payfastMerchantId: record.payfast_merchant_id ?? "",
      payfastMerchantKey: "",
      payfastPassphrase: "",
      snapscanEnabled: record.snapscan_enabled ?? false,
      eftEnabled: record.eft_enabled ?? false,
      eftBankName: record.eft_bank_name ?? "",
      eftAccountHolder: record.eft_account_holder ?? "",
      eftAccountNumber: record.eft_account_number ?? "",
      eftBranchCode: record.eft_branch_code ?? "",
      eftAccountType: record.eft_account_type || "cheque",
      eftHoldHours: String(record.eft_hold_hours ?? 48),
    },
    async (v) => {
      const { eftHoldHours, payfastMerchantKey, payfastPassphrase, ...rest } = v;
      // The API returns these masked, so they are only sent when retyped.
      const secrets = {
        ...(payfastMerchantKey.trim() && { payfastMerchantKey: payfastMerchantKey.trim() }),
        ...(payfastPassphrase && { payfastPassphrase }),
      };
      await api.patch(
        `/properties/${propertyId}/payment-settings`,
        holdKnown ? { ...rest, ...secrets, eftHoldHours: Number(eftHoldHours) } : { ...rest, ...secrets },
      );
    },
  );
  const v = section.value;
  const holdHours = Number(v.eftHoldHours);
  const holdBad =
    holdKnown &&
    v.eftEnabled &&
    !(Number.isInteger(holdHours) && holdHours >= 1 && holdHours <= 168);
  const errors = {
    id: need(
      v.payfastEnabled,
      v.payfastMerchantId,
      "Add your PayFast merchant ID.",
    ),
    key: need(
      v.payfastEnabled && !hasKey,
      v.payfastMerchantKey,
      "Add your PayFast merchant key.",
    ),
    bank: need(v.eftEnabled, v.eftBankName, "Add the bank name."),
    holder: need(v.eftEnabled, v.eftAccountHolder, "Add the account holder."),
    number: need(v.eftEnabled, v.eftAccountNumber, "Add the account number."),
    branch: need(v.eftEnabled, v.eftBranchCode, "Add the branch code."),
  };
  const invalid = holdBad || Object.values(errors).some(Boolean);

  return (
    <SectionPanel
      id="payments"
      title="Payments"
      description="How guests can pay a deposit or the balance."
      state={section}
      canEdit={canEdit}
      invalid={invalid}
    >
      <div className="space-y-4">
        <h3 className="text-base font-semibold">
          Card and instant payments (PayFast)
        </h3>
        <CheckRow
          label="Take card payments with PayFast"
          checked={v.payfastEnabled}
          onChange={(e) => section.set({ payfastEnabled: e.target.checked })}
        />
        {v.payfastEnabled && (
          <>
            <CheckRow
              label="Test mode"
              hint="No real money moves. Turn this off when you are ready for guests to pay."
              checked={v.payfastSandbox}
              onChange={(e) =>
                section.set({ payfastSandbox: e.target.checked })
              }
            />
            {v.payfastSandbox && (
              <Notice tone="attention">
                Test mode is on. Guests cannot pay you for real yet.
              </Notice>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Merchant ID"
                error={errors.id}
                hint="From your PayFast dashboard."
              >
                <Input
                  value={v.payfastMerchantId}
                  onChange={(e) =>
                    section.set({ payfastMerchantId: e.target.value })
                  }
                  autoComplete="off"
                />
              </Field>
              <Field label="Merchant key" error={errors.key}>
                <Input
                  placeholder={hasKey ? "Saved. Type a new key to replace it." : undefined}
                  value={v.payfastMerchantKey}
                  onChange={(e) =>
                    section.set({ payfastMerchantKey: e.target.value })
                  }
                  autoComplete="off"
                />
              </Field>
              <Field label="Passphrase" optional hint="Must match the one in your PayFast account. Needed for refunds.">
                <Input
                  type="password"
                  placeholder={hasPassphrase ? "Saved. Type a new one to replace it." : undefined}
                  value={v.payfastPassphrase}
                  onChange={(e) =>
                    section.set({ payfastPassphrase: e.target.value })
                  }
                  autoComplete="new-password"
                />
              </Field>
            </div>
            <CheckRow
              label="Let guests pay with SnapScan"
              hint="SnapScan payments go through PayFast, so PayFast must be set up above."
              checked={v.snapscanEnabled}
              onChange={(e) =>
                section.set({ snapscanEnabled: e.target.checked })
              }
            />
          </>
        )}
      </div>

      <div className="space-y-4 border-t border-border pt-4">
        <h3 className="text-base font-semibold">Bank transfer (EFT)</h3>
        <CheckRow
          label="Let guests pay by EFT"
          hint="Guests are shown the bank details below on their quote and booking page, with their booking reference to use."
          checked={v.eftEnabled}
          onChange={(e) => section.set({ eftEnabled: e.target.checked })}
        />
        {v.eftEnabled && (
          <>
            <Notice tone="info">
              Guests will see these details. Check them twice: a wrong digit
              sends their money to someone else.
            </Notice>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Bank" error={errors.bank}>
                <Input
                  value={v.eftBankName}
                  onChange={(e) => section.set({ eftBankName: e.target.value })}
                  placeholder="FNB, Standard Bank, Nedbank"
                />
              </Field>
              <Field label="Account holder" error={errors.holder}>
                <Input
                  value={v.eftAccountHolder}
                  onChange={(e) =>
                    section.set({ eftAccountHolder: e.target.value })
                  }
                />
              </Field>
              <Field label="Account number" error={errors.number}>
                <Input
                  inputMode="numeric"
                  value={v.eftAccountNumber}
                  onChange={(e) =>
                    section.set({ eftAccountNumber: e.target.value })
                  }
                  autoComplete="off"
                />
              </Field>
              <Field label="Branch code" error={errors.branch}>
                <Input
                  inputMode="numeric"
                  value={v.eftBranchCode}
                  onChange={(e) =>
                    section.set({ eftBranchCode: e.target.value })
                  }
                />
              </Field>
              <Field label="Account type">
                <Select
                  value={v.eftAccountType}
                  onChange={(e) =>
                    section.set({ eftAccountType: e.target.value })
                  }
                >
                  <option value="cheque">Cheque</option>
                  <option value="savings">Savings</option>
                </Select>
              </Field>
              {holdKnown && (
                <Field
                  label="Hold the room for (hours)"
                  error={
                    holdBad ? "Enter a whole number from 1 to 168." : undefined
                  }
                  hint="How long an unpaid booking keeps its room after the guest chooses EFT."
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={168}
                    value={v.eftHoldHours}
                    onChange={(e) =>
                      section.set({ eftHoldHours: e.target.value })
                    }
                  />
                </Field>
              )}
            </div>
          </>
        )}
      </div>
    </SectionPanel>
  );
}
