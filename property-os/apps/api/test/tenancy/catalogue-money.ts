import { Catalogue } from './types';

const P = '/api/properties/:propertyId';

export const moneyRoutes: Catalogue = {
  [`POST ${P}/payments/payfast`]: {
    body: (t) => ({ bookingId: t.ids.moneyBooking, paymentType: 'deposit' }),
    ids: { bookingId: { value: (t) => t.ids.moneyBooking } },
  },
  [`POST ${P}/payments/snapscan`]: {
    body: (t) => ({ bookingId: t.ids.moneyBooking, paymentType: 'deposit' }),
    ids: { bookingId: { value: (t) => t.ids.moneyBooking } },
  },
  [`POST ${P}/payments/eft`]: {
    body: (t) => ({ bookingId: t.ids.moneyBooking, paymentType: 'deposit' }),
    ids: { bookingId: { value: (t) => t.ids.moneyBooking } },
  },
  [`POST ${P}/payments/manual`]: {
    body: (t) => ({
      bookingId: t.ids.moneyBooking,
      amount: 50,
      paymentType: 'balance',
      provider: 'cash',
    }),
    ids: { bookingId: { value: (t) => t.ids.moneyBooking } },
  },
  [`PATCH ${P}/payments/:paymentId/confirm-eft`]: {
    params: (t) => ({ paymentId: t.ids.pendingEft }),
    body: () => ({ eftReference: 'SEEN' }),
  },
  [`GET ${P}/bookings/:bookingId/payments`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`GET ${P}/bookings/:bookingId/payment-summary`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`POST ${P}/bookings/:bookingId/payment-link`]: {
    params: (t) => ({ bookingId: t.ids.moneyBooking }),
  },
  [`PATCH ${P}/payment-settings`]: {
    body: () => ({
      eftBankName: 'FNB',
      eftAccountHolder: 'Example Lodge',
      eftAccountNumber: '62000000000',
      eftBranchCode: '250655',
    }),
  },

  [`POST ${P}/refunds`]: {
    body: (t) => ({
      bookingId: t.ids.booking,
      originalPaymentId: t.ids.payment,
      amount: 5,
      reason: 'overcharge',
    }),
    ids: {
      bookingId: { value: (t) => t.ids.booking },
      originalPaymentId: { value: (t) => t.ids.payment },
    },
  },
  [`GET ${P}/refunds/:refundId`]: {
    params: (t) => ({ refundId: t.ids.refund }),
  },
  [`PATCH ${P}/refunds/:refundId/approve`]: {
    params: (t) => ({ refundId: t.ids.refund }),
    body: () => ({ notes: 'ok' }),
  },
  [`PATCH ${P}/refunds/:refundId/reject`]: {
    params: (t) => ({ refundId: t.ids.refundToReject }),
    body: () => ({ reason: 'not due' }),
  },
  [`PATCH ${P}/refunds/:refundId/process`]: {
    params: (t) => ({ refundId: t.ids.approvedRefund }),
  },
  [`PATCH ${P}/refunds/:refundId/settle`]: {
    params: (t) => ({ refundId: t.ids.refundToReject }),
    body: () => ({ paid: true }),
    control: {
      status: 400,
      message: 'This refund is not waiting for an answer',
      because: 'only a refund PayFast never answered can be settled',
    },
  },

  [`POST ${P}/bookings/:bookingId/invoice`]: {
    params: (t) => ({ bookingId: t.ids.otherBooking }),
    body: () => ({}),
  },
  [`GET ${P}/bookings/:bookingId/invoice`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`POST ${P}/bookings/:bookingId/invoice/send`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`POST ${P}/bookings/:bookingId/credit-note`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
    body: (t) => ({ refundAmount: 999_999, invoiceId: t.ids.invoice }),
    ids: {
      invoiceId: {
        value: (t) => t.ids.invoice,
        status: 400,
        message: 'No active invoice exists to credit for this booking',
      },
    },
    control: {
      status: 400,
      message: 'exceeds the creditable amount',
      because: 'the amount check runs after every ownership check',
    },
  },
  [`GET ${P}/invoices/:invoiceId`]: {
    params: (t) => ({ invoiceId: t.ids.invoice }),
  },
  [`GET ${P}/invoices/by-number/:invoiceNumber`]: {
    params: (t) => ({ invoiceNumber: t.ids.invoiceNumber }),
  },
  [`PATCH ${P}/invoices/:invoiceId/cancel`]: {
    params: (t) => ({ invoiceId: t.ids.spareInvoice }),
  },

  [`POST ${P}/accounting/connections`]: {
    body: () => ({ providerType: 'sage' }),
  },
  [`GET ${P}/accounting/connections/:connectionId`]: {
    params: (t) => ({ connectionId: t.ids.accounting }),
  },
  [`GET ${P}/accounting/connections/:connectionId/accounts`]: {
    params: (t) => ({ connectionId: t.ids.accounting }),
  },
  [`GET ${P}/accounting/connections/:connectionId/callback`]: {
    params: (t) => ({ connectionId: t.ids.accounting }),
    query: () => ({ code: 'code', state: 'state' }),
    control: {
      status: 403,
      message: 'Invalid OAuth state',
      because: 'only the provider can produce a valid state',
    },
  },
  [`PATCH ${P}/accounting/connections/:connectionId/settings`]: {
    params: (t) => ({ connectionId: t.ids.accounting }),
    body: () => ({ syncPayments: true }),
  },
  [`POST ${P}/accounting/connections/:connectionId/sync`]: {
    params: (t) => ({ connectionId: t.ids.accounting }),
  },
  [`POST ${P}/accounting/connections/:connectionId/sync/invoice/:invoiceId`]: {
    params: (t) => ({
      connectionId: t.ids.accounting,
      invoiceId: t.ids.invoice,
    }),
  },
  [`POST ${P}/accounting/connections/:connectionId/sync/payment/:paymentId`]: {
    params: (t) => ({
      connectionId: t.ids.accounting,
      paymentId: t.ids.payment,
    }),
  },
  [`DELETE ${P}/accounting/connections/:connectionId`]: {
    params: (t) => ({ connectionId: t.ids.accounting }),
  },
  [`PATCH ${P}/tourism-levy/settings`]: { body: () => ({ enabled: true }) },
};
