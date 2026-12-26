"use client";

import { useState } from "react";
import {
  Button,
  Field,
  Input,
  Notice,
  Panel,
  Select,
  Textarea,
} from "../../components/ui";
import { focusFirstInvalid } from "../../components/guest/focus-error";
import { formatTime } from "../../lib/format";
import { cancellationLabel, cancellationTone } from "./pricing";
import type { GuestForm, RatePlan } from "./types";

interface DetailsStepProps {
  form: GuestForm;
  onChange: (form: GuestForm) => void;
  /** Rates still to choose from when a specific room was picked on a room type with several. */
  ratesToChoose: RatePlan[];
  chosenPlan: RatePlan | null;
  onChoosePlan: (plan: RatePlan) => void;
  onContinue: () => void;
  continueLabel: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ARRIVAL_TIMES = [
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
  "18:00",
  "19:00",
  "20:00",
  "21:00",
  "22:00",
];

type Errors = Partial<Record<keyof GuestForm | "plan", string>>;

export function DetailsStep({
  form,
  onChange,
  ratesToChoose,
  chosenPlan,
  onChoosePlan,
  onContinue,
  continueLabel,
}: DetailsStepProps) {
  const [errors, setErrors] = useState<Errors>({});
  const set = (key: keyof GuestForm) => (e: { target: { value: string } }) => {
    onChange({ ...form, [key]: e.target.value });
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const submit = () => {
    const next: Errors = {};
    if (ratesToChoose.length > 0 && !chosenPlan)
      next.plan = "Choose a rate to continue.";
    if (!form.firstName.trim()) next.firstName = "Enter your first name.";
    if (!form.lastName.trim()) next.lastName = "Enter your last name.";
    if (!form.email.trim())
      next.email =
        "Enter your email address. We send your booking details there.";
    else if (!EMAIL.test(form.email.trim()))
      next.email = "This email address does not look right.";
    if (!form.emailConfirm.trim())
      next.emailConfirm = "Type your email address again.";
    else if (form.email.trim() !== form.emailConfirm.trim())
      next.emailConfirm = "The two email addresses do not match.";
    if (!form.phone.trim())
      next.phone = "Enter a phone number the property can reach you on.";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstInvalid();
      return;
    }
    onContinue();
  };

  return (
    <Panel title="Your details">
      <div className="space-y-4">
        {ratesToChoose.length > 0 && (
          <fieldset aria-describedby={errors.plan ? "plan-error" : undefined}>
            <legend className="mb-1.5 text-sm font-medium">Rate</legend>
            <div className="space-y-2">
              {ratesToChoose.map((plan) => (
                <label
                  key={plan.id}
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-control px-3 py-2.5 has-[:checked]:border-primary has-[:checked]:bg-primary-soft"
                >
                  <input
                    type="radio"
                    name="rate"
                    checked={chosenPlan?.id === plan.id}
                    onChange={() => onChoosePlan(plan)}
                    aria-invalid={errors.plan ? true : undefined}
                    className="mt-1 size-5 shrink-0 accent-primary"
                  />
                  <span className="text-sm">
                    <span className="block font-medium">{plan.name}</span>
                    <span className={cancellationTone(plan.cancellationPolicy)}>
                      {cancellationLabel(plan.cancellationPolicy)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {errors.plan && (
              <p
                id="plan-error"
                role="alert"
                className="mt-1.5 text-sm text-critical"
              >
                {errors.plan}
              </p>
            )}
          </fieldset>
        )}
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
          <Field label="First name" error={errors.firstName}>
            <Input
              value={form.firstName}
              onChange={set("firstName")}
              autoComplete="given-name"
            />
          </Field>
          <Field label="Last name" error={errors.lastName}>
            <Input
              value={form.lastName}
              onChange={set("lastName")}
              autoComplete="family-name"
            />
          </Field>
        </div>
        <Field label="Email" error={errors.email}>
          <Input
            type="email"
            value={form.email}
            onChange={set("email")}
            autoComplete="email"
            inputMode="email"
          />
        </Field>
        <Field label="Confirm email" error={errors.emailConfirm}>
          <Input
            type="email"
            value={form.emailConfirm}
            onChange={set("emailConfirm")}
            autoComplete="off"
            inputMode="email"
          />
        </Field>
        <Field label="Phone" error={errors.phone}>
          <Input
            type="tel"
            value={form.phone}
            onChange={set("phone")}
            autoComplete="tel"
            placeholder="+27 82 123 4567"
          />
        </Field>
        <Field label="Estimated arrival time" optional>
          <Select value={form.arrivalTime} onChange={set("arrivalTime")}>
            <option value="">Not sure yet</option>
            {ARRIVAL_TIMES.map((t) => (
              <option key={t} value={t}>
                {formatTime(t)}
              </option>
            ))}
            <option value="late">After 10 PM</option>
          </Select>
        </Field>
        <Field
          label="ID or passport number"
          optional
          hint="For the South African guest register."
        >
          <Input
            value={form.idNumber}
            onChange={set("idNumber")}
            autoComplete="off"
          />
        </Field>
        <Field label="Special requests" optional>
          <Textarea
            value={form.specialRequests}
            onChange={set("specialRequests")}
            placeholder="Late check-in, extra pillows, dietary needs"
          />
        </Field>
        {Object.values(errors).some(Boolean) && (
          <Notice tone="critical">
            Some details are missing or need checking. They are marked above.
          </Notice>
        )}
        <Button className="w-full" onClick={submit}>
          {continueLabel}
        </Button>
      </div>
    </Panel>
  );
}
