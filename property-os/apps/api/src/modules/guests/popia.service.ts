import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { runExclusive } from '../../common/locks/lock.service';
import { createHash, randomBytes } from 'crypto';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import {
  GuestConsent,
  ConsentStatus,
  ConsentType,
} from './entities/guest-consent.entity';
import { DataRetentionSettings } from './entities/data-retention-settings.entity';
import {
  ErasureRequest,
  ErasureRequestStatus,
} from './entities/erasure-request.entity';
import { Guest } from '../bookings/entities/guest.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { EmailProvider } from '../notifications/providers/email.provider';
import { erasureConfirmationEmail } from '../notifications/templates/email.templates';
import { safeUrl } from '../notifications/templates/html-escape.util';
import { AuditService } from '../audit/audit.service';
import { maskIdNumber } from './pii-mask.util';

/** Booking statuses that block erasure and retention anonymisation. */
const ACTIVE_BOOKING_STATUSES = ['pending', 'confirmed', 'checked_in'];

const ERASED_EMAIL_SUFFIX = '@anonymised.local';

@Injectable()
export class PopiaService {
  private readonly logger = new Logger(PopiaService.name);

  constructor(
    @InjectRepository(GuestConsent)
    private consentRepo: Repository<GuestConsent>,
    @InjectRepository(DataRetentionSettings)
    private retentionRepo: Repository<DataRetentionSettings>,
    @InjectRepository(Guest)
    private guestsRepo: Repository<Guest>,
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    @InjectRepository(ErasureRequest)
    private erasureRepo: Repository<ErasureRequest>,
    private readonly emailProvider: EmailProvider,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private get graceDays(): number {
    return parseInt(
      this.config.get<string>('POPIA_ERASURE_GRACE_DAYS') ?? '7',
      10,
    );
  }

  /**
   * Public consent grant. The caller is identified by the guest session
   * (reference + email from the signed JWT). This path never writes guest PII
   * fields such as id_number (UAT T07-F6).
   */
  async grantConsent(
    referenceNumber: string,
    email: string,
    consentTypes: ConsentType[],
    ip?: string,
    userAgent?: string,
  ) {
    const { guest, booking } = await this.resolveGuestFromBooking(referenceNumber, email);

    const results: GuestConsent[] = [];
    for (const type of consentTypes) {
      const existing = await this.consentRepo.findOne({
        where: {
          guest_id: guest.id,
          property_id: booking.property_id,
          consent_type: type,
          status: ConsentStatus.GRANTED,
        },
      });
      if (existing) {
        results.push(existing);
        continue;
      }

      const consent = this.consentRepo.create({
        guest_id: guest.id,
        property_id: booking.property_id,
        consent_type: type,
        status: ConsentStatus.GRANTED,
        purpose: this.getPurposeText(type),
        ip_address: ip ?? (null as any),
        user_agent: userAgent ?? (null as any),
      });
      results.push(await this.consentRepo.save(consent));
    }

    return {
      guestId: guest.id,
      consents: results.map((c) => ({
        type: c.consent_type,
        status: c.status,
        grantedAt: c.granted_at,
      })),
    };
  }

  async withdrawConsent(
    referenceNumber: string,
    email: string,
    consentTypes: ConsentType[],
  ) {
    const { guest, booking } = await this.resolveGuestFromBooking(referenceNumber, email);

    for (const type of consentTypes) {
      if (type === ConsentType.DATA_PROCESSING) {
        throw new BadRequestException(
          'Cannot withdraw data processing consent while an active booking exists. Please contact the property to discuss your options.',
        );
      }

      await this.consentRepo.update(
        {
          guest_id: guest.id,
          property_id: booking.property_id,
          consent_type: type,
          status: ConsentStatus.GRANTED,
        },
        {
          status: ConsentStatus.WITHDRAWN,
          withdrawn_at: new Date(),
        },
      );
    }

    return { message: 'Consent withdrawn successfully' };
  }

  /**
   * Step 1 of erasure (audit S5): validate ownership, then email a confirmation
   * link containing a random token (stored only as a hash, 24h expiry). Nothing
   * is anonymised here — merely holding the original request email is no longer
   * enough to erase a guest.
   */
  async requestErasure(referenceNumber: string, email: string) {
    const { guest, booking } = await this.resolveGuestFromBooking(referenceNumber, email);

    if (await this.hasActiveBookings(guest.id)) {
      throw new BadRequestException(
        'Cannot process erasure request while active bookings exist. Please cancel all bookings first.',
      );
    }

    // Supersede any earlier still-pending request for this guest.
    await this.erasureRepo.update(
      { guest_id: guest.id, status: ErasureRequestStatus.PENDING },
      { status: ErasureRequestStatus.CANCELLED, cancelled_at: new Date() },
    );

    const rawToken = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const request = this.erasureRepo.create({
      guest_id: guest.id,
      property_id: booking.property_id,
      token_hash: this.hashToken(rawToken),
      status: ErasureRequestStatus.PENDING,
      expires_at: expiresAt,
    });
    await this.erasureRepo.save(request);

    const frontendUrl = this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000';
    const confirmUrl = safeUrl(
      `${frontendUrl.replace(/\/+$/, '')}/popia/erasure/confirm?token=${rawToken}`,
    );

    if (guest.email) {
      const { subject, html } = erasureConfirmationEmail({
        guestName: `${guest.first_name || ''} ${guest.last_name || ''}`.trim() || 'Guest',
        propertyName: booking.property?.name || 'the property',
        referenceNumber,
        confirmUrl,
        graceDays: this.graceDays,
      });
      await this.emailProvider.send({ to: guest.email, subject, html });
    }

    this.logger.log(`Erasure confirmation requested for guest ${guest.id}`);
    return {
      message:
        'We have emailed you a confirmation link. Your data will only be erased after you confirm, followed by a grace period during which you can still cancel.',
    };
  }

  /**
   * Step 2: the guest clicks the emailed link. Validates the token (hash match,
   * not expired, still pending) and schedules anonymisation after the grace
   * period rather than performing it immediately.
   */
  async confirmErasure(token: string) {
    const request = await this.erasureRepo.findOne({
      where: {
        token_hash: this.hashToken(token),
        status: ErasureRequestStatus.PENDING,
      },
    });
    if (!request) {
      throw new NotFoundException('Invalid or already-used confirmation link');
    }
    if (request.expires_at.getTime() < Date.now()) {
      throw new BadRequestException('This confirmation link has expired. Please submit a new erasure request.');
    }

    const now = new Date();
    request.status = ErasureRequestStatus.CONFIRMED;
    request.confirmed_at = now;
    request.scheduled_at = new Date(now.getTime() + this.graceDays * 24 * 60 * 60 * 1000);
    await this.erasureRepo.save(request);

    this.logger.log(
      `Erasure confirmed for guest ${request.guest_id}; scheduled for ${request.scheduled_at.toISOString()}`,
    );
    return {
      message: `Your erasure request is confirmed. Your data will be anonymised on ${request.scheduled_at
        .toISOString()
        .slice(0, 10)}. You may cancel any time before then.`,
      scheduledAt: request.scheduled_at,
    };
  }

  /**
   * Step 2b: cancel a confirmed-but-not-yet-executed request. The response is
   * identical whether or not the reference/email pair or a pending request
   * exists, so this cannot be used as an oracle (UAT T07-F10).
   */
  async cancelErasure(referenceNumber: string, email: string) {
    const message =
      'If an erasure request was pending for those details, it has been cancelled and your data will be retained.';
    try {
      const { guest } = await this.resolveGuestFromBooking(referenceNumber, email);
      const result = await this.erasureRepo.update(
        { guest_id: guest.id, status: ErasureRequestStatus.CONFIRMED },
        { status: ErasureRequestStatus.CANCELLED, cancelled_at: new Date() },
      );
      if (result.affected) {
        this.logger.log(`Erasure cancelled for guest ${guest.id}`);
      }
    } catch (err) {
      if (!(err instanceof NotFoundException)) throw err;
    }
    return { message };
  }

  /**
   * Step 3: scheduled sweep that anonymises guests whose grace period has
   * elapsed. Runs hourly via the app's ScheduleModule.
   *
   * Multi-instance-safe: wrapped in a Redis distributed lock so only one API
   * instance runs the sweep per tick (audit P1 — scheduled jobs). The per-row
   * status guard also keeps it idempotent if the lock is unavailable.
   */
  @Cron('0 15 * * * *')
  async processScheduledErasures() {
    return runExclusive('cron:popia-erasures', 55 * 60 * 1000, () =>
      this.processScheduledErasuresImpl(),
    );
  }

  private async processScheduledErasuresImpl() {
    const due = await this.erasureRepo.find({
      where: {
        status: ErasureRequestStatus.CONFIRMED,
        scheduled_at: LessThanOrEqual(new Date()),
      },
    });

    let processed = 0;
    for (const request of due) {
      try {
        // Re-check at execution time: the guest may have booked again during
        // the grace period (UAT T07-F10).
        if (await this.hasActiveBookings(request.guest_id)) {
          request.status = ErasureRequestStatus.CANCELLED;
          request.cancelled_at = new Date();
          await this.erasureRepo.save(request);
          this.logger.warn(
            `Erasure for guest ${request.guest_id} cancelled: active bookings exist`,
          );
          continue;
        }
        await this.performErasure(request.guest_id);
        request.status = ErasureRequestStatus.COMPLETED;
        request.completed_at = new Date();
        await this.erasureRepo.save(request);
        processed++;
      } catch (err: any) {
        this.logger.error(
          `Failed to anonymise guest ${request.guest_id}: ${err?.message ?? err}`,
        );
      }
    }
    if (due.length) {
      this.logger.log(`Processed ${processed}/${due.length} scheduled erasure request(s)`);
    }
    return { processed };
  }

  private async hasActiveBookings(guestId: string): Promise<boolean> {
    const count = await this.bookingsRepo.count({
      where: { guest_id: guestId, status: In(ACTIVE_BOOKING_STATUSES) as any },
    });
    return count > 0;
  }

  /**
   * Daily retention sweep (UAT T07-F5). For every property with
   * auto_anonymize_expired on, anonymises guests whose record is older than
   * guest_data_retention_days, who have no active booking, and whose latest
   * check-out is outside the window. Already-anonymised guests are skipped.
   */
  @Cron('0 30 2 * * *')
  async processDataRetention() {
    return runExclusive('cron:popia-retention', 50 * 60 * 1000, () =>
      this.processDataRetentionImpl(),
    );
  }

  async processDataRetentionImpl() {
    const settings = await this.retentionRepo.find({
      where: { auto_anonymize_expired: true },
    });
    let anonymised = 0;
    for (const setting of settings) {
      const days = Number(setting.guest_data_retention_days);
      if (!Number.isFinite(days) || days < 30) continue;
      const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const cutoffDate = cutoff.toISOString().slice(0, 10);
      try {
        const rows: Array<{ id: string }> = await this.guestsRepo.query(
          `SELECT g.id FROM guests g
           WHERE g.property_id = $1
             AND g.created_at < $2
             AND g.email NOT LIKE $3
             AND NOT EXISTS (
               SELECT 1 FROM bookings b
               WHERE b.guest_id = g.id
                 AND (b.status IN ('pending','confirmed','checked_in') OR b.check_out >= $4)
             )
           LIMIT 500`,
          [setting.property_id, cutoff, `%${ERASED_EMAIL_SUFFIX}`, cutoffDate],
        );
        for (const row of rows) {
          try {
            await this.performErasure(row.id);
            anonymised++;
          } catch (err: any) {
            this.logger.error(
              `Retention anonymisation failed for guest ${row.id}: ${err?.message ?? err}`,
            );
          }
        }
      } catch (err: any) {
        this.logger.error(
          `Retention sweep failed for property ${setting.property_id}: ${err?.message ?? err}`,
        );
      }
    }
    if (anonymised) {
      this.logger.log(`Retention sweep anonymised ${anonymised} guest(s)`);
    }
    return { anonymised };
  }

  /**
   * Irreversibly anonymise a guest's personal data across every table that
   * holds it, in one transaction (UAT T07-F4). Financial amounts on bookings,
   * payments and invoices are retained; only identifying data is scrubbed.
   */
  async performErasure(guestId: string) {
    const guest = await this.guestsRepo.findOne({ where: { id: guestId } });
    if (!guest) return;

    const originalEmail = guest.email ?? null;
    const erasedEmail = `erased-${guest.id.slice(0, 8)}${ERASED_EMAIL_SUFFIX}`;

    await this.guestsRepo.manager.transaction(async (tx) => {
      // Bookings: free-text PII only. Prices, dates and status are kept.
      await tx.query(
        `UPDATE bookings
         SET special_requests = NULL,
             internal_notes = NULL,
             dietary_requirements = NULL,
             vehicle_registration = NULL,
             cancellation_reason = NULL
         WHERE guest_id = $1`,
        [guest.id],
      );

      // Notifications about the guest's bookings, or sent to their address.
      await tx.query(
        `UPDATE notifications
         SET recipient_email = NULL,
             recipient_phone = NULL,
             subject = '[erased]',
             body = '[erased]'
         WHERE booking_id IN (SELECT id FROM bookings WHERE guest_id = $1)
            OR ($2::text IS NOT NULL AND property_id = $3
                AND lower(recipient_email) = lower($2))`,
        [guest.id, originalEmail, guest.property_id],
      );

      // Abandoned-booking recovery records and magic-link tokens.
      if (originalEmail) {
        await tx.query(
          `UPDATE abandoned_bookings
           SET email = $3, first_name = NULL, last_name = NULL
           WHERE property_id = $1 AND lower(email) = lower($2)`,
          [guest.property_id, originalEmail, erasedEmail],
        );
      }
      await tx.query(
        `DELETE FROM guest_access_tokens
         WHERE booking_id IN (SELECT id FROM bookings WHERE guest_id = $1)
            OR ($2::text IS NOT NULL AND property_id = $3
                AND lower(email) = lower($2))`,
        [guest.id, originalEmail, guest.property_id],
      );

      // Enquiries: found by the guest's address or through an accepted quote.
      await tx.query(
        `WITH mine AS (
           SELECT e.id FROM enquiries e
           WHERE e.property_id = $2
             AND (($3::text IS NOT NULL AND lower(e.email) = lower($3))
               OR e.id IN (SELECT q.enquiry_id FROM enquiry_quotes q
                           JOIN bookings b ON b.id = q.booking_id WHERE b.guest_id = $1))
         ), quotes AS (
           UPDATE enquiry_quotes SET note = NULL, emailed_to = NULL
           WHERE enquiry_id IN (SELECT id FROM mine)
         ), owner_emails AS (
           UPDATE notifications n SET subject = '[erased]', body = '[erased]'
           FROM mine
           WHERE n.property_id = $2 AND n.body LIKE '%/dashboard/enquiries/' || mine.id::text || '%'
         )
         UPDATE enquiries
         SET guest_name = 'Anonymised Guest', email = NULL, phone = NULL,
             message = NULL, lost_reason = NULL
         WHERE id IN (SELECT id FROM mine)`,
        [guest.id, guest.property_id, originalEmail],
      );

      // Invoices (B5): amounts/line items kept for tax records; the guest
      // snapshot is replaced with the anonymised identity.
      await tx.query(
        `UPDATE invoices
         SET guest_details = jsonb_build_object('name', 'Anonymised Guest', 'email', $3::text)
         WHERE guest_details IS NOT NULL
           AND property_id = $2
           AND booking_id IN (SELECT id FROM bookings WHERE guest_id = $1)`,
        [guest.id, guest.property_id, erasedEmail],
      );

      // Consent evidence: keep the status trail, drop network identifiers.
      await tx.query(
        `UPDATE guest_consents
         SET status = 'withdrawn',
             withdrawn_at = COALESCE(withdrawn_at, now()),
             ip_address = NULL,
             user_agent = NULL
         WHERE guest_id = $1`,
        [guest.id],
      );

      // Review text may identify the guest; ratings are kept.
      await tx.query(`UPDATE reviews SET comment = NULL WHERE guest_id = $1`, [guest.id]);

      await tx.query(
        `UPDATE guests
         SET first_name = 'Anonymised',
             last_name = 'Guest',
             email = $2,
             phone = NULL,
             id_number = NULL,
             notes = NULL,
             country = NULL
         WHERE id = $1`,
        [guest.id, erasedEmail],
      );
    });

    this.logger.log(`Erasure completed for guest ${guest.id}`);
  }

  /** Consents for a guest, scoped to the guarded property (UAT T07-F2). */
  async getGuestConsents(guestId: string, propertyId: string) {
    const guest = await this.guestsRepo.findOne({
      where: { id: guestId, property_id: propertyId },
    });
    if (!guest) throw new NotFoundException('Guest not found');
    return this.consentRepo.find({
      where: { guest_id: guestId, property_id: propertyId },
      order: { granted_at: 'DESC' },
    });
  }

  async getPropertyConsents(propertyId: string, page = 1, limit = 20) {
    page = Number(page) || 1;
    limit = Math.min(Number(limit) || 20, 100);
    const [rows, total] = await this.consentRepo.findAndCount({
      where: { property_id: propertyId },
      relations: ['guest'],
      order: { granted_at: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    // Never expose the decrypted ID number in the embedded guest.
    const data = rows.map((c) =>
      c.guest
        ? { ...c, guest: { ...c.guest, id_number: maskIdNumber(c.guest.id_number) } }
        : c,
    );
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Explicit reveal of the full ID number. Property-scoped, and every call is
   * written to the audit log (UAT T07-F1).
   */
  async revealIdNumber(
    propertyId: string,
    guestId: string,
    actor: { userId?: string; ipAddress?: string; userAgent?: string },
  ) {
    const guest = await this.guestsRepo.findOne({
      where: { id: guestId, property_id: propertyId },
    });
    if (!guest) throw new NotFoundException('Guest not found');

    await this.audit.log({
      propertyId,
      userId: actor.userId,
      action: 'guest.id_number_revealed',
      entityType: 'guest',
      entityId: guest.id,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return { guestId: guest.id, idNumber: guest.id_number ?? null };
  }

  async getRetentionSettings(propertyId: string) {
    let settings = await this.retentionRepo.findOne({
      where: { property_id: propertyId },
    });
    if (!settings) {
      settings = this.retentionRepo.create({ property_id: propertyId });
      settings = await this.retentionRepo.save(settings);
    }
    return settings;
  }

  async updateRetentionSettings(propertyId: string, dto: any) {
    let settings = await this.getRetentionSettings(propertyId);
    if (dto.guestDataRetentionDays !== undefined)
      settings.guest_data_retention_days = dto.guestDataRetentionDays;
    if (dto.bookingDataRetentionDays !== undefined)
      settings.booking_data_retention_days = dto.bookingDataRetentionDays;
    if (dto.paymentDataRetentionDays !== undefined)
      settings.payment_data_retention_days = dto.paymentDataRetentionDays;
    if (dto.autoAnonymizeExpired !== undefined)
      settings.auto_anonymize_expired = dto.autoAnonymizeExpired;
    if (dto.privacyPolicyUrl !== undefined)
      settings.privacy_policy_url = dto.privacyPolicyUrl;
    if (dto.dataOfficerEmail !== undefined)
      settings.data_officer_email = dto.dataOfficerEmail;
    return this.retentionRepo.save(settings);
  }

  /**
   * POPIA s23 subject-access export (UAT T07-F11): profile, every booking with
   * its free-text fields and check-in details, payments, invoices,
   * notifications sent, reviews and consents. Scoped to the one guest row
   * resolved from the guest session (never across tenants).
   */
  async exportGuestData(referenceNumber: string, email: string) {
    const { guest } = await this.resolveGuestFromBooking(referenceNumber, email);

    const bookings = await this.bookingsRepo.find({
      where: { guest_id: guest.id },
      select: [
        'id', 'reference_number', 'check_in', 'check_out', 'nights',
        'status', 'source', 'guest_count', 'total_price', 'currency',
        'special_requests', 'dietary_requirements', 'vehicle_registration',
        'num_vehicles', 'expected_arrival_time', 'online_check_in_completed',
        'online_check_in_at', 'created_at',
      ] as any,
    });
    const bookingIds = bookings.map((b: any) => b.id).filter(Boolean);

    const consents = await this.consentRepo.find({
      where: { guest_id: guest.id },
    });

    const manager = this.guestsRepo.manager;
    const safeQuery = async (sql: string, params: any[]) => {
      try {
        return (await manager.query(sql, params)) ?? [];
      } catch (err: any) {
        this.logger.warn(`Export sub-query failed: ${err?.message ?? err}`);
        return [];
      }
    };

    const payments = bookingIds.length
      ? await safeQuery(
          `SELECT booking_id, amount, currency, payment_type, status, provider, paid_at, created_at
           FROM payments WHERE booking_id = ANY($1::uuid[])`,
          [bookingIds],
        )
      : [];
    const invoices = bookingIds.length
      ? await safeQuery(
          `SELECT booking_id, invoice_number, invoice_type, status, issue_date, due_date,
                  subtotal, vat_amount, total, currency, amount_paid
           FROM invoices WHERE booking_id = ANY($1::uuid[])`,
          [bookingIds],
        )
      : [];
    const notifications = bookingIds.length
      ? await safeQuery(
          `SELECT booking_id, channel, template, subject, status, sent_at
           FROM notifications WHERE booking_id = ANY($1::uuid[])`,
          [bookingIds],
        )
      : [];
    const enquiries = await safeQuery(
      `SELECT e.guest_name, e.email, e.phone, e.message, e.check_in, e.check_out,
              e.guest_count, e.status, e.created_at
       FROM enquiries e
       WHERE e.property_id = $2
         AND (lower(e.email) = lower($3)
           OR e.id IN (SELECT q.enquiry_id FROM enquiry_quotes q
                       JOIN bookings b ON b.id = q.booking_id WHERE b.guest_id = $1))`,
      [guest.id, guest.property_id, guest.email],
    );
    const reviews = await safeQuery(
      `SELECT booking_id, overall_rating, comment, status, created_at
       FROM reviews WHERE guest_id = $1`,
      [guest.id],
    );

    return {
      personalData: {
        firstName: guest.first_name,
        lastName: guest.last_name,
        email: guest.email,
        phone: guest.phone,
        country: guest.country,
        idNumber: maskIdNumber(guest.id_number),
        notes: guest.notes ?? null,
        createdAt: guest.created_at,
      },
      bookings: bookings.map((b: any) => ({
        reference: b.reference_number,
        checkIn: b.check_in,
        checkOut: b.check_out,
        nights: b.nights,
        guests: b.guest_count,
        status: b.status,
        source: b.source,
        total: Number(b.total_price),
        currency: b.currency,
        specialRequests: b.special_requests ?? null,
        dietaryRequirements: b.dietary_requirements ?? null,
        vehicleRegistration: b.vehicle_registration ?? null,
        expectedArrivalTime: b.expected_arrival_time ?? null,
        onlineCheckInCompleted: b.online_check_in_completed ?? false,
        onlineCheckInAt: b.online_check_in_at ?? null,
        createdAt: b.created_at,
      })),
      payments,
      invoices,
      notifications,
      reviews,
      enquiries,
      consents: consents.map((c) => ({
        type: c.consent_type,
        status: c.status,
        grantedAt: c.granted_at,
        withdrawnAt: c.withdrawn_at,
        ipAddress: c.ip_address ?? null,
        userAgent: c.user_agent ?? null,
      })),
      exportedAt: new Date().toISOString(),
    };
  }

  private async resolveGuestFromBooking(referenceNumber: string, email: string) {
    const booking = await this.bookingsRepo.findOne({
      where: { reference_number: referenceNumber },
      relations: ['guest', 'property'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.guest?.email?.toLowerCase() !== email.toLowerCase()) {
      throw new NotFoundException('Booking not found');
    }
    return { guest: booking.guest, booking };
  }

  private getPurposeText(type: ConsentType): string {
    switch (type) {
      case ConsentType.DATA_PROCESSING:
        return 'Processing of personal data for booking management and guest services as required under POPIA.';
      case ConsentType.MARKETING_EMAIL:
        return 'Receiving marketing communications via email about promotions and offers.';
      case ConsentType.MARKETING_WHATSAPP:
        return 'Receiving marketing communications via WhatsApp about promotions and offers.';
      case ConsentType.THIRD_PARTY_SHARING:
        return 'Sharing of personal data with third-party service providers for booking fulfillment.';
    }
  }
}
