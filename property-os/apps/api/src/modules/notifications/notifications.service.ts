import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OnEvent } from '@nestjs/event-emitter';
import { Repository } from 'typeorm';
import {
  Notification,
  NotificationChannel,
  NotificationStatus,
  NotificationTemplate,
  RecipientType,
} from './entities/notification.entity';
import { NotificationSettings } from './entities/notification-settings.entity';
import { UpdateNotificationSettingsDto } from './dto/notification-settings.dto';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity';
import { holdExpiryOf } from '../bookings/booking-holds';
import { DEFAULT_TIMEZONE } from '../../common/dates';
import { Property } from '../properties/entities/property.entity';
import {
  GuestConsent,
  ConsentType,
  ConsentStatus,
} from '../guests/entities/guest-consent.entity';
import type { WhatsappStatusUpdate } from './whatsapp-webhook.controller';
import { EmailProvider } from './providers/email.provider';
import { WhatsappProvider } from './providers/whatsapp.provider';
import type { EmailResult } from './providers/email.provider';
import { EmailTemplatesService } from './email-templates.service';
import {
  BookingTemplateData,
  bookingConfirmationEmail,
  depositDueEmail,
  bookingCancellationEmail,
  bookingModifiedEmail,
  newBookingAlertEmail,
  paymentReceivedEmail,
  invoiceEmail,
} from './templates/email.templates';
import { AlertsService } from '../alerts/alerts.service';
import { AlertSeverity, AlertType } from '../alerts/entities/smart-alert.entity';
import { escapeHtml } from './templates/html-escape.util';
import {
  BOOKING_EVENTS,
  BookingCreatedEvent,
  BookingCancelledEvent,
  BookingModifiedEvent,
} from '../bookings/events/booking.events';
import {
  PAYMENT_EVENTS,
  PaymentCompletedEvent,
} from '../payments/events/payment.events';

/** Delay between re-reads while waiting for the emitter's transaction to commit. */
const BOOKING_VISIBILITY_RETRY_MS = 500;

type EventToggles = Awaited<ReturnType<NotificationsService['getEventToggles']>>;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private notificationsRepo: Repository<Notification>,
    @InjectRepository(NotificationSettings)
    private settingsRepo: Repository<NotificationSettings>,
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    @InjectRepository(Property)
    private propertiesRepo: Repository<Property>,
    @InjectRepository(GuestConsent)
    private consentRepo: Repository<GuestConsent>,
    private emailProvider: EmailProvider,
    private whatsappProvider: WhatsappProvider,
    private emailTemplates: EmailTemplatesService,
    private alerts: AlertsService,
  ) {}

  /**
   * POPIA consent gate for marketing-type WhatsApp messages. Transactional
   * messages (booking confirmation, payment, check-in info) are operationally
   * necessary and don't require marketing consent — only call this before
   * sending a marketing message. Returns true only when the guest has an
   * active MARKETING_WHATSAPP consent for the property.
   */
  async hasWhatsappMarketingConsent(propertyId: string, guestId?: string): Promise<boolean> {
    if (!guestId) return false;
    const consent = await this.consentRepo.findOne({
      where: {
        property_id: propertyId,
        guest_id: guestId,
        consent_type: ConsentType.MARKETING_WHATSAPP,
        status: ConsentStatus.GRANTED,
      },
    });
    return !!consent;
  }

  /**
   * Apply WhatsApp delivery-status callbacks (from the Cloud API webhook) to
   * the notifications they refer to, matched by provider_ref (the wamid).
   */
  async applyWhatsappStatuses(updates: WhatsappStatusUpdate[]): Promise<void> {
    const map: Record<string, NotificationStatus> = {
      sent: NotificationStatus.SENT,
      delivered: NotificationStatus.DELIVERED,
      read: NotificationStatus.DELIVERED,
      failed: NotificationStatus.FAILED,
    };

    for (const update of updates) {
      const notification = await this.notificationsRepo.findOne({
        where: { provider_ref: update.id, channel: NotificationChannel.WHATSAPP },
      });
      if (!notification) continue;

      const mapped = map[update.status];
      if (!mapped) continue;

      // Don't regress a DELIVERED notification back to SENT on out-of-order callbacks.
      if (
        notification.status === NotificationStatus.DELIVERED &&
        mapped === NotificationStatus.SENT
      ) {
        continue;
      }

      notification.status = mapped;
      if (mapped === NotificationStatus.FAILED && update.errorMessage) {
        notification.error_message = update.errorMessage;
      }
      await this.notificationsRepo.save(notification);
    }
  }

  // -- Event listeners ---------------------------------------------------------

  // Listeners only trust the booking id from the payload and always re-load the
  // booking from the database, so they tolerate both the event-class shape
  // ({ bookingId, ... }) and a legacy { booking } shape (UAT T08-F1).
  private bookingIdOf(event: any): string | undefined {
    return event?.bookingId ?? event?.booking?.id ?? event?.id;
  }

  /**
   * Runs a notification trigger for an event. If the booking is not yet
   * visible (event emitted before the emitter's transaction committed) it
   * retries a couple of times, then logs instead of throwing from an async
   * listener.
   */
  private async runForEvent(label: string, event: any, fn: (bookingId: string) => Promise<void>) {
    const bookingId = this.bookingIdOf(event);
    if (!bookingId) {
      this.logger.warn(`${label} event without a booking id; ignoring`);
      return;
    }
    this.logger.log(`Handling ${label} event for ${bookingId}`);
    const attempts = 3;
    for (let i = 1; i <= attempts; i++) {
      try {
        await fn(bookingId);
        return;
      } catch (err: any) {
        if (err instanceof NotFoundException && i < attempts) {
          await new Promise((r) => setTimeout(r, BOOKING_VISIBILITY_RETRY_MS));
          continue;
        }
        this.logger.error(`${label} notification failed for ${bookingId}: ${err?.message ?? err}`);
        return;
      }
    }
  }

  @OnEvent(BOOKING_EVENTS.CREATED)
  async handleBookingCreated(event: BookingCreatedEvent) {
    await this.runForEvent('booking.created', event, (id) => this.onBookingCreated(id));
  }

  @OnEvent(BOOKING_EVENTS.CANCELLED)
  async handleBookingCancelled(event: BookingCancelledEvent) {
    await this.runForEvent('booking.cancelled', event, (id) =>
      this.onBookingCancelled(id, (event as any)?.reason),
    );
  }

  @OnEvent(BOOKING_EVENTS.MODIFIED)
  async handleBookingModified(event: BookingModifiedEvent) {
    await this.runForEvent('booking.modified', event, (id) =>
      this.onBookingModified(id, (event as any)?.changes ?? {}),
    );
  }

  @OnEvent(PAYMENT_EVENTS.COMPLETED)
  async handlePaymentCompleted(event: PaymentCompletedEvent) {
    await this.runForEvent('payment.completed', event, (id) =>
      this.onPaymentReceived(id, Number((event as any)?.amount ?? 0), String((event as any)?.method ?? '')),
    );
  }

  @OnEvent(PAYMENT_EVENTS.INVOICE_SEND_REQUESTED)
  async handleInvoiceSendRequested(event: any) {
    try {
      if (!event?.toEmail || !event?.propertyId) {
        this.logger.warn('invoice.send_requested without recipient/property; ignoring');
        return;
      }
      const data = {
        guestName: event.guestName || 'Guest',
        propertyName: event.propertyName || '',
        invoiceNumber: event.invoiceNumber,
        total: Number(event.total ?? 0).toFixed(2),
        currency: event.currency || 'ZAR',
        dueDate: event.dueDate ? String(event.dueDate).slice(0, 10) : '',
      };
      const { subject, html } = await this.renderEmail(
        event.propertyId,
        NotificationTemplate.INVOICE,
        data,
        invoiceEmail(data),
      );
      await this.sendEmail(
        event.propertyId,
        event.bookingId,
        NotificationTemplate.INVOICE,
        RecipientType.GUEST,
        event.toEmail,
        subject,
        html,
      );
    } catch (err: any) {
      this.logger.error(`Invoice email failed: ${err?.message ?? err}`);
    }
  }

  @OnEvent(PAYMENT_EVENTS.INVOICE_FAILED)
  async handleInvoiceFailed(event: any) {
    if (!event?.propertyId) return;
    try {
      await this.alerts.raiseAlert(event.propertyId, AlertType.INVOICE_FAILED, {
        title: 'Invoice generation failed',
        message: `An invoice could not be generated${event.bookingId ? ` for booking ${event.bookingId}` : ''}: ${event.reason ?? 'unknown reason'}`,
        severity: AlertSeverity.WARNING,
        metadata: { bookingId: event.bookingId, invoiceId: event.invoiceId, reason: event.reason },
        suggestedAction: 'Open the booking and generate the invoice manually.',
      }, event.invoiceId ?? event.bookingId ?? null);
    } catch (err: any) {
      this.logger.error(`Invoice-failed alert error: ${err?.message ?? err}`);
    }
  }

  // -- High-level event triggers ----------------------------------------------

  /**
   * B22: per-event toggles. With no settings row the entity defaults apply
   * (emails on, WhatsApp off).
   */
  async getEventToggles(propertyId: string): Promise<Pick<NotificationSettings,
    'email_booking_confirmation' | 'email_cancellation' | 'email_payment_received' |
    'email_owner_new_booking' | 'whatsapp_booking_confirmation' | 'whatsapp_owner_new_booking'>> {
    const s = await this.settingsRepo.findOne({ where: { property_id: propertyId } });
    return {
      email_booking_confirmation: s?.email_booking_confirmation ?? true,
      email_cancellation: s?.email_cancellation ?? true,
      email_payment_received: s?.email_payment_received ?? true,
      email_owner_new_booking: s?.email_owner_new_booking ?? true,
      whatsapp_booking_confirmation: s?.whatsapp_booking_confirmation ?? false,
      whatsapp_owner_new_booking: s?.whatsapp_owner_new_booking ?? false,
    };
  }

  async onBookingCreated(bookingId: string) {
    const booking = await this.loadBooking(bookingId);
    const property = await this.propertiesRepo.findOne({ where: { id: booking.property_id } });
    if (!property) return;

    const templateData = this.buildTemplateData(booking, property);
    const toggles = await this.getEventToggles(property.id);

    if (booking.status === BookingStatus.PENDING) {
      await this.sendDepositDue(booking, property, templateData, toggles);
    } else {
      await this.sendConfirmation(booking, property, templateData, toggles);
    }

    // Email alert to owner
    if (property.email && toggles.email_owner_new_booking) {
      const alertData = {
        ...templateData,
        guestEmail: booking.guest?.email,
        guestPhone: booking.guest?.phone,
      };
      const { subject, html } = await this.renderEmail(
        property.id,
        NotificationTemplate.NEW_BOOKING_ALERT,
        alertData,
        newBookingAlertEmail(alertData),
      );
      await this.sendEmail(
        property.id,
        booking.id,
        NotificationTemplate.NEW_BOOKING_ALERT,
        RecipientType.OWNER,
        property.email,
        subject,
        html,
      );
    }
  }

  private async sendConfirmation(
    booking: Booking,
    property: Property,
    templateData: BookingTemplateData,
    toggles: EventToggles,
  ) {
    if (booking.guest?.email && toggles.email_booking_confirmation) {
      const { subject, html } = await this.renderEmail(
        property.id,
        NotificationTemplate.BOOKING_CONFIRMATION,
        templateData,
        bookingConfirmationEmail(templateData),
      );
      await this.sendEmail(
        property.id,
        booking.id,
        NotificationTemplate.BOOKING_CONFIRMATION,
        RecipientType.GUEST,
        booking.guest.email,
        subject,
        html,
      );
    }

    if (booking.guest?.phone && toggles.whatsapp_booking_confirmation) {
      await this.sendWhatsapp(
        property.id,
        booking.id,
        NotificationTemplate.BOOKING_CONFIRMATION,
        RecipientType.GUEST,
        booking.guest.phone,
        'booking_confirmation',
        {
          guest_name: `${booking.guest.first_name} ${booking.guest.last_name}`,
          property: property.name,
          ref: booking.reference_number,
          check_in: booking.check_in,
          check_out: booking.check_out,
        },
      );
    }
  }

  private async sendDepositDue(
    booking: Booking,
    property: Property,
    templateData: BookingTemplateData,
    toggles: EventToggles,
  ) {
    if (!booking.guest?.email || !toggles.email_booking_confirmation) return;
    const holdEnds = holdExpiryOf(booking);
    const base = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const { subject, html } = depositDueEmail({
      ...templateData,
      amountDue: Number(booking.deposit_amount || booking.total_price).toFixed(2),
      heldUntil:
        holdEnds &&
        new Intl.DateTimeFormat('en-ZA', {
          dateStyle: 'full',
          timeStyle: 'short',
          timeZone: property.timezone || DEFAULT_TIMEZONE,
        }).format(holdEnds),
      payUrl: `${base}/pay/${encodeURIComponent(booking.reference_number)}`,
    });
    await this.sendEmail(
      property.id,
      booking.id,
      NotificationTemplate.PAYMENT_REMINDER,
      RecipientType.GUEST,
      booking.guest.email,
      subject,
      html,
    );
  }

  async onBookingCancelled(bookingId: string, reason?: string) {
    const booking = await this.loadBooking(bookingId);
    const property = await this.propertiesRepo.findOne({ where: { id: booking.property_id } });
    if (!property) return;

    const templateData = this.buildTemplateData(booking, property);
    const toggles = await this.getEventToggles(property.id);

    if (booking.guest?.email && toggles.email_cancellation) {
      const cancelData = { ...templateData, reason };
      const { subject, html } = await this.renderEmail(
        property.id,
        NotificationTemplate.BOOKING_CANCELLATION,
        cancelData,
        bookingCancellationEmail(cancelData),
      );
      await this.sendEmail(
        property.id,
        booking.id,
        NotificationTemplate.BOOKING_CANCELLATION,
        RecipientType.GUEST,
        booking.guest.email,
        subject,
        html,
      );
    }

    if (booking.guest?.phone && toggles.whatsapp_booking_confirmation) {
      await this.sendWhatsapp(
        property.id,
        booking.id,
        NotificationTemplate.BOOKING_CANCELLATION,
        RecipientType.GUEST,
        booking.guest.phone,
        'booking_cancellation',
        {
          guest_name: `${booking.guest.first_name} ${booking.guest.last_name}`,
          property: property.name,
          ref: booking.reference_number,
        },
      );
    }
  }

  async onBookingModified(bookingId: string, changes: Record<string, { old: any; new: any }>) {
    const booking = await this.loadBooking(bookingId);
    const property = await this.propertiesRepo.findOne({ where: { id: booking.property_id } });
    if (!property) return;

    const templateData = this.buildTemplateData(booking, property);

    if (changes.status?.new === BookingStatus.CONFIRMED) {
      await this.sendConfirmation(booking, property, templateData, await this.getEventToggles(property.id));
      if (Object.keys(changes).length === 1) return;
    }

    const fieldLabels: Record<string, string> = {
      check_in: 'Check-in date',
      check_out: 'Check-out date',
      guest_count: 'Number of guests',
      special_requests: 'Special requests',
    };

    const changesHtml = Object.entries(changes)
      .map(([key, { old: oldVal, new: newVal }]) => {
        const label = fieldLabels[key] || key;
        // Values can include guest-supplied text (e.g. special_requests), so
        // escape them before building the trusted HTML fragment (audit S9).
        return `<p style="margin: 4px 0; color: #475569;"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(oldVal) || '—'} → ${escapeHtml(newVal) || '—'}</p>`;
      })
      .join('');

    const modifiedData = { ...templateData, changes: changesHtml };
    if (booking.guest?.email) {
      const { subject, html } = await this.renderEmail(
        property.id,
        NotificationTemplate.BOOKING_MODIFIED,
        modifiedData,
        bookingModifiedEmail(modifiedData),
        ['changes'],
      );
      await this.sendEmail(
        property.id,
        booking.id,
        NotificationTemplate.BOOKING_MODIFIED,
        RecipientType.GUEST,
        booking.guest.email,
        subject,
        html,
      );
    }

    if (property.email) {
      const { html } = await this.renderEmail(
        property.id,
        NotificationTemplate.BOOKING_MODIFIED,
        modifiedData,
        bookingModifiedEmail(modifiedData),
        ['changes'],
      );
      await this.sendEmail(
        property.id,
        booking.id,
        NotificationTemplate.BOOKING_MODIFIED,
        RecipientType.OWNER,
        property.email,
        `Booking Modified — ${booking.reference_number}`,
        html,
      );
    }
  }

  async onPaymentReceived(bookingId: string, amount: number, method: string) {
    const booking = await this.loadBooking(bookingId);
    const property = await this.propertiesRepo.findOne({ where: { id: booking.property_id } });
    if (!property) return;

    const templateData = this.buildTemplateData(booking, property);
    const toggles = await this.getEventToggles(property.id);

    if (booking.guest?.email && toggles.email_payment_received) {
      const paymentData = {
        ...templateData,
        amountPaid: amount.toFixed(2),
        paymentMethod: method,
      };
      const { subject, html } = await this.renderEmail(
        property.id,
        NotificationTemplate.PAYMENT_RECEIVED,
        paymentData,
        paymentReceivedEmail(paymentData),
      );
      await this.sendEmail(
        property.id,
        booking.id,
        NotificationTemplate.PAYMENT_RECEIVED,
        RecipientType.GUEST,
        booking.guest.email,
        subject,
        html,
      );
    }
  }

  // -- List notifications -----------------------------------------------------

  async listForProperty(
    propertyId: string,
    query: { status?: string; channel?: string; page?: number; limit?: number },
  ) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);

    const qb = this.notificationsRepo
      .createQueryBuilder('n')
      .where('n.property_id = :propertyId', { propertyId });

    if (query.status) qb.andWhere('n.status = :status', { status: query.status });
    if (query.channel) qb.andWhere('n.channel = :channel', { channel: query.channel });

    qb.orderBy('n.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await qb.getManyAndCount();
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async listForBooking(bookingId: string, propertyId: string) {
    const owned = await this.bookingsRepo.existsBy({ id: bookingId, property_id: propertyId });
    if (!owned) throw new NotFoundException('Booking not found');
    return this.notificationsRepo.find({
      where: { booking_id: bookingId, property_id: propertyId },
      order: { created_at: 'DESC' },
    });
  }

  // -- Resend a notification --------------------------------------------------

  async resend(notificationId: string, propertyId: string) {
    const notification = await this.notificationsRepo.findOne({
      where: { id: notificationId, property_id: propertyId },
    });
    if (!notification) throw new NotFoundException('Notification not found');

    if (notification.channel === NotificationChannel.WHATSAPP) {
      if (!notification.recipient_phone) {
        throw new BadRequestException('Cannot resend: this notification has no recipient phone number');
      }
      let templateParams: Record<string, string> = {};
      try {
        templateParams = JSON.parse(notification.body || '{}');
      } catch {
        throw new BadRequestException('Cannot resend: stored WhatsApp parameters are unreadable');
      }
      const result = await this.whatsappProvider.send({
        to: notification.recipient_phone,
        templateName: notification.subject || '',
        templateParams,
      });
      notification.status = result.success ? NotificationStatus.SENT : NotificationStatus.FAILED;
      notification.sent_at = result.success ? new Date() : notification.sent_at;
      notification.error_message = result.error ?? (null as any);
      notification.provider_ref = result.providerRef || notification.provider_ref;
      return this.notificationsRepo.save(notification);
    }

    if (notification.channel !== NotificationChannel.EMAIL || !notification.recipient_email) {
      throw new BadRequestException('Cannot resend: unsupported channel or no recipient');
    }

    if (notification.channel === NotificationChannel.EMAIL && notification.recipient_email) {
      const result = await this.emailProvider.send({
        to: notification.recipient_email,
        subject: notification.subject || '',
        html: notification.body || '',
        notificationId: notification.id,
      });
      if (!result.queued) return this.applyEmailOutcome(notification, result);
      notification.status = NotificationStatus.PENDING;
      notification.error_message = null as any;
    }

    return this.notificationsRepo.save(notification);
  }

  // -- Internal send helpers --------------------------------------------------

  /** Booking-less email (notifications.booking_id is nullable). */
  async sendStandaloneEmail(
    propertyId: string,
    template: NotificationTemplate,
    recipientType: RecipientType,
    to: string,
    subject: string,
    html: string,
  ) {
    return this.sendEmail(propertyId, null, template, recipientType, to, subject, html);
  }

  /**
   * True when a guest of the property with this email has withdrawn
   * marketing-email consent (used to suppress recovery/marketing mail).
   */
  async hasOptedOutOfMarketingEmail(propertyId: string, email: string): Promise<boolean> {
    const rows = await this.consentRepo.query(
      `SELECT 1 FROM guest_consents c
         JOIN guests g ON g.id = c.guest_id
        WHERE c.property_id = $1
          AND lower(g.email) = lower($2)
          AND c.consent_type = $3
          AND c.status = $4
        LIMIT 1`,
      [propertyId, email, ConsentType.MARKETING_EMAIL, ConsentStatus.WITHDRAWN],
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  async sendEmail(
    propertyId: string,
    bookingId: string | null,
    template: NotificationTemplate,
    recipientType: RecipientType,
    to: string,
    subject: string,
    html: string,
  ) {
    const notification = this.notificationsRepo.create({
      property_id: propertyId,
      booking_id: bookingId as any,
      channel: NotificationChannel.EMAIL,
      template,
      recipient_type: recipientType,
      recipient_email: to,
      subject,
      body: html,
      status: NotificationStatus.PENDING,
    });
    const saved = await this.notificationsRepo.save(notification);

    try {
      const result = await this.emailProvider.send({ to, subject, html, notificationId: saved.id });
      if (result.queued) return saved;
      return this.applyEmailOutcome(saved, result);
    } catch (err: any) {
      return this.applyEmailOutcome(saved, { success: false, error: err.message });
    }
  }

  /** Called by the email queue once an email has gone out or has failed for good. */
  async recordEmailOutcome(notificationId: string, result: EmailResult) {
    const notification = await this.notificationsRepo.findOne({ where: { id: notificationId } });
    if (notification) await this.applyEmailOutcome(notification, result);
  }

  async applyEmailOutcome(notification: Notification, result: EmailResult): Promise<Notification> {
    notification.provider = 'email';
    notification.status = result.success ? NotificationStatus.SENT : NotificationStatus.FAILED;
    notification.error_message = result.success ? (null as any) : (result.error ?? 'Email could not be sent');
    if (result.success) notification.sent_at = new Date();
    if (result.providerRef) notification.provider_ref = result.providerRef;
    const saved = await this.notificationsRepo.save(notification);
    if (!result.success) await this.alertEmailFailed(saved);
    return saved;
  }

  /** In-app only for failed alert emails: emailing about those would fail the same way. */
  private async alertEmailFailed(n: Notification) {
    if (n.template === NotificationTemplate.SMART_ALERT) return;
    try {
      await this.alerts.raiseAlert(n.property_id, AlertType.EMAIL_FAILED, {
        title: 'Emails are not being delivered',
        message: `"${n.subject}" to ${n.recipient_email} could not be sent: ${n.error_message}`,
        severity: AlertSeverity.CRITICAL,
        metadata: { notificationId: n.id, bookingId: n.booking_id },
        suggestedAction: 'Contact the guest another way, then open Notifications to send it again.',
      });
    } catch (err: any) {
      this.logger.error(`Could not raise an email-failed alert: ${err?.message ?? err}`);
    }
  }

  private async sendWhatsapp(
    propertyId: string,
    bookingId: string,
    template: NotificationTemplate,
    recipientType: RecipientType,
    to: string,
    templateName: string,
    templateParams: Record<string, string>,
  ) {
    const notification = this.notificationsRepo.create({
      property_id: propertyId,
      booking_id: bookingId,
      channel: NotificationChannel.WHATSAPP,
      template,
      recipient_type: recipientType,
      recipient_phone: to,
      subject: templateName,
      body: JSON.stringify(templateParams),
      status: NotificationStatus.PENDING,
    });
    const saved = await this.notificationsRepo.save(notification);

    try {
      const result = await this.whatsappProvider.send({ to, templateName, templateParams });
      saved.status = result.success ? NotificationStatus.SENT : NotificationStatus.FAILED;
      if (result.success) saved.sent_at = new Date();
      saved.provider = 'whatsapp';
      if (result.providerRef) saved.provider_ref = result.providerRef;
      if (result.error) saved.error_message = result.error;
    } catch (err: any) {
      saved.status = NotificationStatus.FAILED;
      saved.error_message = err.message;
      this.logger.error(`WhatsApp send failed: ${err.message}`);
    }

    await this.notificationsRepo.save(saved);
    return saved;
  }

  // -- Notification settings ----------------------------------------------------

  async getSettings(propertyId: string): Promise<NotificationSettings> {
    let settings = await this.settingsRepo.findOne({
      where: { property_id: propertyId },
    });
    if (!settings) {
      settings = this.settingsRepo.create({ property_id: propertyId });
      settings = await this.settingsRepo.save(settings);
    }
    return settings;
  }

  async updateSettings(
    propertyId: string,
    dto: UpdateNotificationSettingsDto,
  ): Promise<NotificationSettings> {
    let settings = await this.getSettings(propertyId);
    Object.assign(settings, dto);
    await this.settingsRepo.save(settings);
    // Re-read so the response reflects every stored column (UAT T08-F10).
    return this.getSettings(propertyId);
  }

  /**
   * Render an email for a property: uses the property's active custom template
   * for this type when one exists, otherwise the built-in template
   * (UAT T08-F2 / H12).
   */
  private async renderEmail(
    propertyId: string,
    type: NotificationTemplate,
    data: Record<string, any>,
    fallback: { subject: string; html: string },
    rawVariables: string[] = [],
  ): Promise<{ subject: string; html: string }> {
    const variables: Record<string, string> = {};
    for (const [k, v] of Object.entries(data)) {
      variables[k] = v === null || v === undefined ? '' : String(v);
    }
    try {
      return await this.emailTemplates.renderTemplate(propertyId, type, variables, fallback, rawVariables);
    } catch (err: any) {
      this.logger.warn(`Custom template render failed for ${type}: ${err?.message ?? err}`);
      return fallback;
    }
  }

  private async loadBooking(bookingId: string): Promise<Booking> {
    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId },
      relations: ['guest', 'room', 'room.room_type'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  private buildTemplateData(booking: Booking, property: Property): BookingTemplateData {
    return {
      guestName: `${booking.guest?.first_name || ''} ${booking.guest?.last_name || ''}`.trim(),
      propertyName: property.name,
      referenceNumber: booking.reference_number,
      checkIn: booking.check_in,
      checkOut: booking.check_out,
      nights: booking.nights,
      roomName: booking.room?.name || 'Room',
      totalPrice: Number(booking.total_price).toFixed(2),
      currency: booking.currency,
      specialRequests: booking.special_requests,
      checkInTime: property.check_in_time,
      checkOutTime: property.check_out_time,
    };
  }
}
