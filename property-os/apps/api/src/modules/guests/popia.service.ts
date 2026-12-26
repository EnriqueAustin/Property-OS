import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { runExclusive } from '../../common/locks/lock.service';
import { createHash, randomBytes } from 'crypto';
import { In, LessThanOrEqual, Not, Repository } from 'typeorm';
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
import { EraseGuestDto } from './dto/consent.dto';
import {
  ACTIVE_BOOKING_STATUSES,
  ACTIVE_BOOKINGS_MESSAGE,
  ERASED_EMAIL_SUFFIX,
  ErasureRecord,
  eraseGuest,
  erasedEmailFor,
} from './popia-erasure';
import { buildGuestExport } from './popia-export';

export interface Actor {
  userId?: string;
  ipAddress?: string;
  userAgent?: string;
}

const plain = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
const sameName = (a: string, b: string) => plain(a) === plain(b);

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

    const rawToken = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const request = await this.erasureRepo.save(
      this.erasureRepo.create({
        guest_id: guest.id,
        property_id: booking.property_id,
        token_hash: this.hashToken(rawToken),
        status: ErasureRequestStatus.PENDING,
        expires_at: expiresAt,
      }),
    );

    const frontendUrl = this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000';
    const confirmUrl = safeUrl(
      `${frontendUrl.replace(/\/+$/, '')}/popia/erasure/confirm?token=${rawToken}`,
    );

    const { subject, html } = erasureConfirmationEmail({
      guestName: `${guest.first_name || ''} ${guest.last_name || ''}`.trim() || 'Guest',
      propertyName: booking.property?.name || 'the property',
      referenceNumber,
      confirmUrl,
      graceDays: this.graceDays,
    });
    const cancelled = { status: ErasureRequestStatus.CANCELLED, cancelled_at: new Date() };
    if (!(await this.sendEmail(guest.email, subject, html))) {
      await this.erasureRepo.update({ id: request.id }, cancelled);
      throw new ServiceUnavailableException(
        'We could not send the confirmation email, so nothing has been requested yet. Try again later, or ask the property to erase your data.',
      );
    }
    // Only the newest link may work.
    await this.erasureRepo.update(
      { guest_id: guest.id, status: ErasureRequestStatus.PENDING, id: Not(request.id) },
      cancelled,
    );

    this.logger.log(`Erasure confirmation requested for guest ${guest.id}`);
    return {
      message:
        'We have emailed you a confirmation link. Your data will only be erased after you confirm, followed by a grace period during which you can still cancel.',
    };
  }

  private async sendEmail(to: string, subject: string, html: string): Promise<boolean> {
    try {
      const result = await this.emailProvider.send({ to, subject, html });
      if (!result.success) this.logger.warn(`Erasure confirmation not sent: ${result.error}`);
      return result.success;
    } catch (err: any) {
      this.logger.error(`Erasure confirmation failed: ${err?.message ?? err}`);
      return false;
    }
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
             AND (g.email IS NULL OR g.email NOT LIKE $3)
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

  /** Anonymises a guest everywhere, in one transaction. See `eraseGuest` for what is kept. */
  async performErasure(guestId: string, record?: ErasureRecord) {
    const guest = await this.guestsRepo.findOne({ where: { id: guestId } });
    if (!guest) return;
    await this.guestsRepo.manager.transaction((tx) => eraseGuest(tx, guest, record));
    this.logger.log(`Erasure completed for guest ${guest.id}`);
  }

  /** For a guest who asks by phone or in person, or who has no email address. */
  async eraseForProperty(propertyId: string, guestId: string, dto: EraseGuestDto, actor: Actor) {
    const guest = await this.findPropertyGuest(propertyId, guestId);
    if (guest.email === erasedEmailFor(guest.id)) {
      throw new ConflictException('This guest has already been erased');
    }
    // Imported guests can lack a surname.
    const expected = guest.last_name?.trim() || guest.first_name?.trim() || 'Guest';
    if (!sameName(dto.confirm, expected)) {
      throw new BadRequestException("The name does not match this guest's surname");
    }
    if (await this.hasActiveBookings(guest.id)) {
      throw new ConflictException(ACTIVE_BOOKINGS_MESSAGE);
    }
    await this.performErasure(guest.id, { ...actor, reason: dto.reason });
    return { guestId: guest.id, erased: true };
  }

  private async findPropertyGuest(propertyId: string, guestId: string): Promise<Guest> {
    const guest = await this.guestsRepo.findOne({
      where: { id: guestId, property_id: propertyId },
    });
    if (!guest) throw new NotFoundException('Guest not found');
    return guest;
  }

  /** Consents for a guest, scoped to the guarded property (UAT T07-F2). */
  async getGuestConsents(guestId: string, propertyId: string) {
    await this.findPropertyGuest(propertyId, guestId);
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
    actor: Actor,
  ) {
    const guest = await this.findPropertyGuest(propertyId, guestId);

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

  /** The guest's own copy, for the guest named by the guest session. */
  async exportGuestData(referenceNumber: string, email: string) {
    const { guest } = await this.resolveGuestFromBooking(referenceNumber, email);
    return buildGuestExport(this.guestsRepo.manager, guest, { withStaffNotes: false });
  }

  /** The same document for the property to hand over, plus what staff wrote about the guest. */
  async exportForProperty(propertyId: string, guestId: string, actor: Actor) {
    const guest = await this.findPropertyGuest(propertyId, guestId);
    const document = await buildGuestExport(this.guestsRepo.manager, guest, { withStaffNotes: true });
    await this.audit.log({
      propertyId,
      ...actor,
      action: 'guest.data_exported',
      entityType: 'guest',
      entityId: guest.id,
    });
    return document;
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
