import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationTemplate, RecipientType } from './entities/notification.entity';
import { escapeHtml } from './templates/html-escape.util';
import { Property } from '../properties/entities/property.entity';
import { WEBSITE_ENQUIRY_EVENT } from '../enquiries/enquiries.service';
import type { Enquiry } from '../enquiries/entities/enquiry.entity';
import { AlertsService, ALERT_CREATED_EVENT } from '../alerts/alerts.service';
import {
  ABANDONED_BOOKING_RECOVERY_EVENT,
  isValidRecoveryEmail,
} from '../bookings/abandoned-booking.service';
import { AlertSeverity, AlertType } from '../alerts/entities/smart-alert.entity';
import { PAYMENT_EVENTS, PaymentNoMethodEvent, PaymentUnmatchedEvent, PaymentUnplacedEvent } from '../payments/events/payment.events';

export interface AbandonedRecoveryPayload {
  propertyId: string;
  email: string;
  firstName?: string | null;
  checkIn?: string | Date | null;
  checkOut?: string | Date | null;
  estimatedTotal?: number | string | null;
}

/** Booking-less notifications: abandoned-booking recovery (B20) and alert emails (B22). */
@Injectable()
export class NotificationsEventsListener {
  private readonly logger = new Logger(NotificationsEventsListener.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly alerts: AlertsService,
    @InjectRepository(Property)
    private readonly propertiesRepo: Repository<Property>,
    private readonly config: ConfigService,
  ) {}

  @OnEvent(ABANDONED_BOOKING_RECOVERY_EVENT)
  async onAbandonedRecovery(p: AbandonedRecoveryPayload) {
    try {
      if (!p?.propertyId || !isValidRecoveryEmail(p.email)) return;
      const property = await this.propertiesRepo.findOne({ where: { id: p.propertyId } });
      if (!property?.slug) return;
      if (await this.notifications.hasOptedOutOfMarketingEmail(property.id, p.email)) {
        this.logger.log(`Recovery email suppressed (marketing opt-out) for property ${property.id}`);
        return;
      }
      const base = this.config.get<string>('FRONTEND_URL', 'http://localhost:3000').replace(/\/+$/, '');
      const url = `${base}/book/${encodeURIComponent(property.slug)}`;
      const day = (d: any) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : '');
      const total = p.estimatedTotal != null && Number(p.estimatedTotal) > 0
        ? `<p>Estimated total: R ${escapeHtml(Number(p.estimatedTotal).toFixed(2))}</p>` : '';
      const subject = `Complete your booking at ${property.name}`;
      const html =
        `<p>Hi ${escapeHtml(p.firstName || 'there')},</p>` +
        `<p>You started a booking at <strong>${escapeHtml(property.name)}</strong>` +
        (p.checkIn ? ` for ${escapeHtml(day(p.checkIn))} – ${escapeHtml(day(p.checkOut))}` : '') +
        ` but didn't finish. Your dates may still be available.</p>${total}` +
        `<p><a href="${escapeHtml(url)}">Complete your booking</a></p>`;
      await this.notifications.sendStandaloneEmail(
        property.id,
        NotificationTemplate.ABANDONED_BOOKING_RECOVERY,
        RecipientType.GUEST,
        p.email,
        subject,
        html,
      );
    } catch (err: any) {
      this.logger.error(`Abandoned-booking recovery email failed: ${err?.message ?? err}`);
    }
  }

  @OnEvent(PAYMENT_EVENTS.UNPLACED)
  async onPaymentUnplaced(e: PaymentUnplacedEvent) {
    const amount = `R ${Number(e.amount).toFixed(2)}`;
    await this.reportMoneyProblem(e.propertyId, `unplaced:${e.bookingId}`, {
      title: `Payment needs attention: booking ${e.referenceNumber}`,
      message: `A ${e.method} payment of ${amount} arrived for booking ${e.referenceNumber} after its hold ran out, and the room is no longer free. The booking is still cancelled.`,
      suggestedAction: 'Refund the guest, or make a new booking and move the payment to it.',
      metadata: { bookingId: e.bookingId },
    });
  }

  @OnEvent(PAYMENT_EVENTS.UNMATCHED)
  async onPaymentUnmatched(e: PaymentUnmatchedEvent) {
    await this.reportMoneyProblem(e.propertyId, `unmatched:${e.paymentId}`, {
      title: 'A PayFast payment was not recorded',
      message: `PayFast took R ${e.receivedAmount} from a guest, but it was not recorded because ${e.problem}.`,
      suggestedAction:
        'Check the payment in your PayFast dashboard, record it on the booking, and correct the PayFast details in Settings.',
      metadata: { bookingId: e.bookingId, paymentId: e.paymentId },
    });
  }

  @OnEvent(PAYMENT_EVENTS.NO_METHOD)
  async onNoPaymentMethod(e: PaymentNoMethodEvent) {
    await this.reportMoneyProblem(e.propertyId, `no-method:${e.bookingId}`, {
      title: `Booking ${e.referenceNumber} cannot pay its deposit`,
      message:
        `A guest booked and owes a deposit, but no payment method is switched on, so they cannot pay online. ` +
        (e.holdExpiresAt ? 'The room is held for now and is released if no payment is recorded.' : 'The booking is not confirmed yet.'),
      suggestedAction: 'Contact the guest to arrange payment, then set up PayFast or EFT in Settings, Payments.',
      metadata: { bookingId: e.bookingId },
    });
  }

  /** Always reaches the owner: in the app, and by email even when alert emails are switched off. */
  private async reportMoneyProblem(
    propertyId: string,
    key: string,
    alert: { title: string; message: string; suggestedAction: string; metadata: Record<string, any> },
  ) {
    try {
      const data = { ...alert, severity: AlertSeverity.CRITICAL };
      await this.alerts.raiseAlert(propertyId, AlertType.PAYMENT_PROBLEM, data, key);
      if ((await this.alerts.getSettings(propertyId))?.email_alerts) return;
      const property = await this.propertiesRepo.findOne({ where: { id: propertyId } });
      if (!property?.email) return;
      await this.notifications.sendStandaloneEmail(
        property.id,
        NotificationTemplate.SMART_ALERT,
        RecipientType.OWNER,
        property.email,
        alert.title,
        `<p>${escapeHtml(alert.message)}</p><p>${escapeHtml(alert.suggestedAction)}</p>`,
      );
    } catch (err: any) {
      this.logger.error(`Could not report a payment problem: ${err?.message ?? err}`);
    }
  }

  @OnEvent(WEBSITE_ENQUIRY_EVENT)
  async onWebsiteEnquiry(e: Enquiry) {
    try {
      const property = await this.propertiesRepo.findOne({ where: { id: e.property_id } });
      if (!property?.email) return;
      const base = this.config.get<string>('FRONTEND_URL', 'http://localhost:3000').replace(/\/+$/, '');
      const contact = [e.phone, e.email].filter(Boolean).join(', ');
      const stay = e.check_in && e.check_out ? `<p>${escapeHtml(e.check_in)} to ${escapeHtml(e.check_out)}</p>` : '';
      const html =
        `<p><strong>${escapeHtml(e.guest_name)}</strong> sent an enquiry from your website.</p>` +
        `<p>${escapeHtml(contact)}</p>` +
        stay +
        (e.message ? `<p style="white-space: pre-line;">${escapeHtml(e.message)}</p>` : '') +
        `<p><a href="${base}/dashboard/enquiries/${e.id}">Open the enquiry</a></p>`;
      await this.notifications.sendStandaloneEmail(
        property.id,
        NotificationTemplate.SMART_ALERT,
        RecipientType.OWNER,
        property.email,
        `New enquiry from ${e.guest_name}`,
        html,
      );
    } catch (err: any) {
      this.logger.warn(`Enquiry email for ${e?.id} failed: ${err?.message ?? err}`);
    }
  }

  @OnEvent(ALERT_CREATED_EVENT)
  async onAlertCreated(e: { propertyId: string; title: string; message: string; severity: string; suggestedAction?: string }) {
    try {
      if (!e?.propertyId) return;
      const settings = await this.alerts.getSettings(e.propertyId);
      if (!settings?.email_alerts) return;
      const property = await this.propertiesRepo.findOne({ where: { id: e.propertyId } });
      if (!property?.email) return;
      const html =
        `<p><strong>${escapeHtml(e.title)}</strong> (${escapeHtml(e.severity)})</p>` +
        `<p>${escapeHtml(e.message)}</p>` +
        (e.suggestedAction ? `<p>Suggested action: ${escapeHtml(e.suggestedAction)}</p>` : '');
      await this.notifications.sendStandaloneEmail(
        property.id,
        NotificationTemplate.SMART_ALERT,
        RecipientType.OWNER,
        property.email,
        `Alert: ${e.title}`,
        html,
      );
    } catch (err: any) {
      this.logger.error(`Alert email failed: ${err?.message ?? err}`);
    }
  }
}
