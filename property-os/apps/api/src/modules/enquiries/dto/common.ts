import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsISO8601, Matches } from 'class-validator';

export const PHONE_PATTERN = /^\+?[\d\s()-]{7,30}$/;

/** A real calendar date written YYYY-MM-DD, never a timestamp. */
export const IsYmd = (label: string) => {
  const message = `${label} must be a date like 2027-01-31`;
  return applyDecorators(
    Matches(/^\d{4}-\d{2}-\d{2}$/, { message }),
    IsISO8601({ strict: true }, { message }),
  );
};

/** Trims text and turns an empty string into null, so a cleared form field counts as "not given". */
export const Trimmed = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  );
