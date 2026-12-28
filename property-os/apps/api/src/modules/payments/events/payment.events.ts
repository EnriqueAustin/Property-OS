export const PAYMENT_EVENTS = {
  COMPLETED: 'payment.completed',
  FAILED: 'payment.failed',
  REFUNDED: 'payment.refunded',
  UNPLACED: 'payment.unplaced',
  UNMATCHED: 'payment.unmatched',
  NO_METHOD: 'payment.no_method',
  BALANCE_DUE: 'payment.balance_due',
  INVOICE_GENERATED: 'payment.invoice_generated',
  INVOICE_SEND_REQUESTED: 'invoice.send_requested',
  INVOICE_FAILED: 'payment.invoice_failed',
} as const;

export class PaymentCompletedEvent {
  constructor(
    public readonly bookingId: string,
    public readonly amount: number,
    public readonly method: string,
  ) {}
}

export class PaymentFailedEvent {
  constructor(
    public readonly bookingId: string,
    public readonly amount: number,
    public readonly reason: string,
  ) {}
}

export class PaymentRefundedEvent {
  constructor(
    public readonly bookingId: string,
    public readonly amount: number,
    public readonly reason: string,
  ) {}
}

/** Money arrived for a booking whose hold ran out and whose room has since been sold. */
export class PaymentUnplacedEvent {
  constructor(
    public readonly propertyId: string,
    public readonly bookingId: string,
    public readonly referenceNumber: string,
    public readonly amount: number,
    public readonly method: string,
  ) {}
}

/** PayFast took a payment that could not be matched to what was asked for, so nothing was recorded. */
export class PaymentUnmatchedEvent {
  constructor(
    public readonly propertyId: string,
    public readonly bookingId: string,
    public readonly paymentId: string,
    public readonly receivedAmount: string,
    public readonly problem: string,
  ) {}
}

/** A guest owes a deposit but the property has no payment method switched on. */
export class PaymentNoMethodEvent {
  constructor(
    public readonly propertyId: string,
    public readonly bookingId: string,
    public readonly referenceNumber: string,
    public readonly holdExpiresAt: Date | null,
  ) {}
}

export class BalanceDueEvent {
  constructor(
    public readonly bookingId: string,
    public readonly balanceAmount: number,
    public readonly dueDate: string,
    public readonly guestEmail: string,
  ) {}
}

export class InvoiceGeneratedEvent {
  constructor(
    public readonly bookingId: string,
    public readonly invoiceId: string,
    public readonly invoiceNumber: string,
  ) {}
}

/** Emitted when staff ask for an invoice to be emailed; the notifications module delivers it. */
export class InvoiceSendRequestedEvent {
  constructor(
    public readonly propertyId: string,
    public readonly bookingId: string,
    public readonly invoiceId: string,
    public readonly invoiceNumber: string,
    public readonly toEmail: string,
    public readonly guestName: string,
    public readonly total: number,
    public readonly currency: string,
    public readonly dueDate: string,
    public readonly propertyName: string,
  ) {}
}

/** Emitted when invoice generation on checkout fails (so alerts/ops can surface it). */
export class InvoiceFailedEvent {
  constructor(
    public readonly propertyId: string,
    public readonly bookingId: string,
    public readonly reason: string,
  ) {}
}
