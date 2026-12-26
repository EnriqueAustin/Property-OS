import {
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Repository, MoreThan, IsNull } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import { Booking } from '../entities/booking.entity';
import { holdExpiryOf } from '../booking-holds';
import { GuestAccessToken } from './entities/guest-access-token.entity';
import { EmailProvider } from '../../notifications/providers/email.provider';
import { escapeHtml, safeUrl } from '../../notifications/templates/html-escape.util';

export interface GuestSessionPayload {
  scope: 'guest';
  bookingId: string;
  propertyId: string;
  referenceNumber: string;
  email: string;
}

const GENERIC_MESSAGE =
  'If a booking matches those details, a secure access link has been emailed to the address on file.';

const TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes
const SESSION_TTL = '2h';

/**
 * Magic-link guest access (audit S4). Guests prove ownership of a booking by
 * clicking a one-time signed link emailed to the address on the booking, rather
 * than by presenting a guessable reference number plus an email address.
 */
@Injectable()
export class GuestAccessService {
  private readonly logger = new Logger(GuestAccessService.name);

  constructor(
    @InjectRepository(Booking)
    private readonly bookingsRepo: Repository<Booking>,
    @InjectRepository(GuestAccessToken)
    private readonly tokensRepo: Repository<GuestAccessToken>,
    private readonly email: EmailProvider,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  private hashToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }

  private guestSecret(): string {
    return (
      this.config.get<string>('GUEST_JWT_SECRET') ??
      this.config.get<string>('JWT_SECRET') ??
      'dev-secret'
    );
  }

  /**
   * Always resolves to the same generic message so an attacker cannot tell
   * whether a reference/email pair exists.
   */
  async requestAccessLink(
    referenceNumber: string,
    email: string,
  ): Promise<{ message: string }> {
    try {
      const booking = await this.bookingsRepo.findOne({
        where: { reference_number: referenceNumber },
        relations: ['guest', 'property'],
      });

      if (
        booking &&
        booking.guest?.email &&
        booking.guest.email.toLowerCase() === email.toLowerCase()
      ) {
        const rawToken = randomBytes(32).toString('hex');
        const tokenRow = this.tokensRepo.create({
          booking_id: booking.id,
          property_id: booking.property_id,
          token_hash: this.hashToken(rawToken),
          email: booking.guest.email,
          expires_at: new Date(Date.now() + TOKEN_TTL_MS),
          used_at: null,
        });
        await this.tokensRepo.save(tokenRow);

        const frontendUrl =
          this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
        const link = `${frontendUrl.replace(/\/$/, '')}/guest?token=${rawToken}`;
        await this.sendLinkEmail(
          booking.guest.email,
          `${booking.guest.first_name ?? ''}`.trim(),
          booking.property?.name ?? 'your booking',
          booking.reference_number,
          link,
        );
      }
    } catch (err: any) {
      // Never surface internal errors to the caller (still generic 200).
      this.logger.error(`requestAccessLink failed: ${err?.message ?? err}`);
    }

    return { message: GENERIC_MESSAGE };
  }

  private async sendLinkEmail(
    to: string,
    firstName: string,
    propertyName: string,
    reference: string,
    link: string,
  ) {
    const safeName = escapeHtml(firstName || 'there');
    const safeProperty = escapeHtml(propertyName);
    const safeRef = escapeHtml(reference);
    const href = safeUrl(link);
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color:#0f172a;">Manage your booking</h2>
        <p>Hi ${safeName},</p>
        <p>You asked to manage your booking <strong>${safeRef}</strong> at
          <strong>${safeProperty}</strong>. Use the secure link below to view
          details, check in, modify, pay or cancel. It expires in 30 minutes and
          can only be used once.</p>
        <p style="margin:24px 0;">
          <a href="${href}" style="background:#2563eb;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block;">Manage my booking</a>
        </p>
        <p style="font-size:12px;color:#64748b;">If you didn't request this, you can safely ignore this email.</p>
      </div>
    `;
    await this.email.send({
      to,
      subject: `Your secure booking link (${reference})`,
      html,
    });
  }

  /**
   * Exchanges a valid, unused, unexpired token for a short-lived guest session
   * JWT. The token is consumed (single use) even on the happy path.
   */
  async redeemAccessLink(
    rawToken: string,
  ): Promise<{ token: string; bookingId: string; referenceNumber: string; expiresIn: string }> {
    const tokenHash = this.hashToken(rawToken);
    const row = await this.tokensRepo.findOne({
      where: {
        token_hash: tokenHash,
        used_at: IsNull(),
        expires_at: MoreThan(new Date()),
      },
    });

    if (!row) {
      throw new UnauthorizedException('This link is invalid or has expired.');
    }

    // Consume it immediately (single use).
    row.used_at = new Date();
    await this.tokensRepo.save(row);

    const booking = await this.bookingsRepo.findOne({
      where: { id: row.booking_id },
      relations: ['guest'],
    });
    if (!booking) {
      throw new UnauthorizedException('This link is invalid or has expired.');
    }

    return this.issueSession(booking, booking.guest?.email ?? row.email);
  }

  /**
   * A session for someone who has just booked, or null when the property already
   * knew this guest: a session opens stored details, so they use the emailed link.
   * A new guest row is written in the booking's own transaction, so both share now().
   */
  async issueFirstSession(bookingId: string) {
    const booking = await this.bookingsRepo
      .createQueryBuilder('b')
      .innerJoinAndSelect('b.guest', 'g')
      .where('b.id = :bookingId AND g.created_at = b.created_at', { bookingId })
      .getOne();
    return booking?.guest.email ? this.issueSession(booking, booking.guest.email) : null;
  }

  /** Mints a guest session. Callers must already have proof the caller is this booking's guest. */
  async issueSession(
    booking: Pick<Booking, 'id' | 'property_id' | 'reference_number'>,
    email: string,
  ): Promise<{ token: string; bookingId: string; referenceNumber: string; expiresIn: string }> {
    const payload: GuestSessionPayload = {
      scope: 'guest',
      bookingId: booking.id,
      propertyId: booking.property_id,
      referenceNumber: booking.reference_number,
      email,
    };

    const token = await this.jwt.signAsync(payload, {
      secret: this.guestSecret(),
      expiresIn: SESSION_TTL,
      audience: 'guest',
    });

    return {
      token,
      bookingId: booking.id,
      referenceNumber: booking.reference_number,
      expiresIn: SESSION_TTL,
    };
  }

  /**
   * Status-only view available with just reference + email (no magic link).
   * Deliberately omits guest PII, pricing breakdown and payment details — those
   * require a redeemed guest session.
   */
  async minimalLookup(referenceNumber: string, email: string) {
    const booking = await this.bookingsRepo.findOne({
      where: { reference_number: referenceNumber },
      relations: ['guest', 'property'],
    });
    if (
      !booking ||
      booking.guest?.email?.toLowerCase() !== email.toLowerCase()
    ) {
      // Same response whether missing or email mismatch (no enumeration).
      return {
        found: false,
        message:
          'No booking matches those details. Request a secure link to manage your booking.',
      };
    }

    return {
      found: true,
      referenceNumber: booking.reference_number,
      status: booking.status,
      holdExpiresAt: holdExpiryOf(booking),
      checkIn: booking.check_in,
      checkOut: booking.check_out,
      propertyName: booking.property?.name,
      requiresSecureLink: true,
    };
  }
}
