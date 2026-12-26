export interface RoleInfo {
  value: string;
  label: string;
  can: string;
  cannot: string;
}

export const ROLES: RoleInfo[] = [
  {
    value: "owner",
    label: "Owner",
    can: "Everything: settings, billing, staff, reports, and exporting your data.",
    cannot:
      "Nothing is hidden from an owner. Keep this for the people who run the business.",
  },
  {
    value: "manager",
    label: "Manager",
    can: "Runs the property day to day: bookings, guests, payments, rooms and rates, reports, accounting and housekeeping.",
    cannot: "Cannot change property settings or export your data.",
  },
  {
    value: "staff",
    label: "Front desk",
    can: "Bookings, check-in and check-out, guests, payments and invoices, and housekeeping.",
    cannot:
      "Cannot see reports or accounting, change rooms or rates, or manage staff and settings.",
  },
  {
    value: "housekeeping",
    label: "Housekeeping",
    can: "The cleaning list and room status. Can see rooms and bookings so they know what to prepare.",
    cannot: "Cannot see guests, payments or money, and cannot change bookings.",
  },
];

export const roleLabel = (value: string) =>
  ROLES.find((r) => r.value === value)?.label ?? value;
