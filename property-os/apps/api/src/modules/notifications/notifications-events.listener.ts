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
import { PAYMENT_EVENTS, PaymentUnplacedEvent } from '../payments/events/payment.events';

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
    try {
      const property = await this.propertiesRepo.findOne({ where: { id: e.propertyId } });
      if (!property?.email) return;
      const html =
        `<p>A ${escapeHtml(e.method)} payment of R ${escapeHtml(Number(e.amount).toFixed(2))} arrived for booking ` +
        `<strong>${escapeHtml(e.referenceNumber)}</strong> after its hold ran out, and the room is no longer free.</p>` +
        '<p>The booking is still cancelled. Refund the guest, or make a new booking and move the payment to it.</p>';
      await this.notifications.sendStandaloneEmail(
        property.id,
        NotificationTemplate.SMART_ALERT,
        RecipientType.OWNER,
        property.email,
        `Payment needs attention: booking ${e.referenceNumber}`,
        html,
      );
    } catch (err: any) {
      this.logger.error(`Unplaced-payment email failed: ${err?.message ?? err}`);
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
