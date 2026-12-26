import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { addDays } from '../../common/dates';
import { AuditService } from '../audit/audit.service';
import { BookingsService } from '../bookings/bookings.service';
import { holdExpiryOf } from '../bookings/booking-holds';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity';
import { GuestAccessService } from '../bookings/guest-access/guest-access.service';
import { ConsentType } from '../guests/entities/guest-consent.entity';
import { PopiaService } from '../guests/popia.service';
import { EmailProvider } from '../notifications/providers/email.provider';
import { quoteEmail } from '../notifications/templates/email.templates';
import { fromCents, toCents } from '../payments/utils/money';
import { Property } from '../properties/entities/property.entity';
import { AcceptQuoteDto, QuotePreviewDto, SendQuoteDto } from './dto/quote.dto';
import { EnquiriesService } from './enquiries.service';
import { Enquiry, EnquiryStatus } from './entities/enquiry.entity';
import { EnquiryQuote, QuoteStatus } from './entities/enquiry-quote.entity';
import { QuoteState, quoteState } from './quote-state';
import {
  QuoteText,
  formatDay,
  formatMoment,
  formatMoney,
  quoteWhatsappMessage,
  startOfDay,
  whatsappUrl,
} from './quote-text';

const DEFAULT_VALID_DAYS = 3;
const ACCEPT_ATTEMPTS = 5;
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
/** Exclusion, serialization, deadlock and unique violations: someone else got there first. */
const RACE_CODES = ['23P01', '40001', '40P01', '23505'];

const CLOSED_MESSAGES: Record<
  Exclude<QuoteState, 'open' | 'accepted'>,
  string
> = {
  expired: 'This quote has expired. Please ask the property for a new one.',
  replaced:
    'The property has sent you a newer quote. Please use the latest link.',
  withdrawn: 'This quote is no longer available. Please contact the property.',
};

export interface QuoteSender {
  userId?: string;
  canOverridePrice: boolean;
}

export interface QuoteClient {
  ip?: string;
  userAgent?: string;
}

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class QuotesService {
  private readonly logger = new Logger(QuotesService.name);

  constructor(
    @InjectRepository(EnquiryQuote)
    private readonly quotes: Repository<EnquiryQuote>,
    private readonly enquiries: EnquiriesService,
    private readonly bookings: BookingsService,
    private readonly guestAccess: GuestAccessService,
    private readonly popia: PopiaService,
    private readonly email: EmailProvider,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
  ) {}

  async preview(propertyId: string, dto: QuotePreviewDto) {
    const stay = await this.bookings.previewStay(propertyId, dto);
    return {
      roomType: { id: stay.roomType.id, name: stay.roomType.name },
      nights: stay.nights,
      currency: stay.property.currency,
      suggestedTotal: stay.total,
      depositAmount: this.defaultDeposit(stay.property, stay.total),
      tourismLevy: await this.bookings.guestLevy(
        propertyId,
        stay.nights,
        dto.guestCount,
        stay.total,
      ),
      available: stay.freeRooms > 0,
      freeRooms: stay.freeRooms,
      restrictions: stay.restrictions,
    };
  }

  async send(
    propertyId: string,
    enquiryId: string,
    dto: SendQuoteDto,
    sender: QuoteSender,
  ) {
    const enquiry = await this.enquiries.findOwn(propertyId, enquiryId);
    const stay = await this.bookings.previewStay(propertyId, dto);
    if (stay.restrictions.length > 0)
      throw new BadRequestException(stay.restrictions.join('. '));
    if (stay.freeRooms === 0) {
      throw new ConflictException(
        `No ${stay.roomType.name} is free for those dates`,
      );
    }

    const total = dto.total ?? stay.total;
    const priceChanged = toCents(total) !== toCents(stay.total);
    if (priceChanged && !sender.canOverridePrice) {
      throw new ForbiddenException(
        'Changing the price needs the payments permission',
      );
    }
    const deposit =
      dto.depositAmount ?? this.defaultDeposit(stay.property, total);
    if (toCents(deposit) > toCents(total)) {
      throw new BadRequestException(
        'The deposit cannot be more than the total',
      );
    }

    const token = randomBytes(32).toString('hex');
    const quote = await this.dataSource.transaction(async (manager) => {
      const locked = await manager.findOneOrFail(Enquiry, {
        where: { id: enquiry.id, property_id: propertyId },
        lock: { mode: 'pessimistic_write' },
      });
      this.assertQuotable(locked);
      await manager.update(
        EnquiryQuote,
        { enquiry_id: locked.id, status: QuoteStatus.SENT },
        { status: QuoteStatus.REPLACED },
      );
      await manager.update(Enquiry, locked.id, {
        status: EnquiryStatus.QUOTED,
        ...(!locked.check_in && {
          check_in: dto.checkIn,
          check_out: dto.checkOut,
        }),
        ...(!locked.room_type_id && { room_type_id: dto.roomTypeId }),
      });
      return manager.save(
        manager.create(EnquiryQuote, {
          property_id: propertyId,
          enquiry_id: locked.id,
          room_type_id: dto.roomTypeId,
          rate_plan_id: dto.ratePlanId ?? null,
          check_in: dto.checkIn,
          check_out: dto.checkOut,
          nights: stay.nights,
          guest_count: dto.guestCount,
          currency: stay.property.currency,
          suggested_total: stay.total,
          total,
          deposit_amount: deposit,
          note: dto.note ?? null,
          terms: stay.property.cancellation_policy || null,
          expires_at: this.expiry(dto, stay.property),
          token_hash: hashToken(token),
          token_encrypted: token,
          created_by: sender.userId ?? null,
        }),
      );
    });

    if (priceChanged) await this.auditPrice(quote, stay.total, sender.userId);
    const text = await this.describe(
      quote,
      enquiry,
      stay.property,
      stay.roomType.name,
      token,
    );
    const emailed =
      dto.sendEmail !== false &&
      (await this.sendEmail(quote, enquiry.email, text));
    return { ...(await this.get(propertyId, enquiryId)), emailed };
  }

  /** The enquiry with its quotes, plus what staff need to pass the live quote on again. */
  async get(propertyId: string, enquiryId: string) {
    const detail = await this.enquiries.get(propertyId, enquiryId);
    const live = detail.quotes.find(
      (q) => q.state === 'open' || q.state === 'accepted',
    );
    return {
      ...detail,
      share: live ? await this.share(live.id, detail) : null,
    };
  }

  private async share(
    quoteId: string,
    enquiry: { guestName: string; phone: string | null },
  ) {
    const quote = await this.quotes
      .createQueryBuilder('q')
      .addSelect('q.token_encrypted')
      .innerJoinAndSelect('q.property', 'p')
      .innerJoinAndSelect('q.room_type', 'rt')
      .where('q.id = :quoteId', { quoteId })
      .getOneOrFail();
    // An unreadable value means the encryption key has changed since it was stored.
    if (!TOKEN_PATTERN.test(quote.token_encrypted)) return null;
    const text = await this.describe(
      quote,
      { guest_name: enquiry.guestName },
      quote.property,
      quote.room_type.name,
      quote.token_encrypted,
    );
    const message = quoteWhatsappMessage(text);
    return {
      quoteId,
      link: text.link,
      whatsapp: { message, url: whatsappUrl(enquiry.phone, message) },
    };
  }

  async publicView(token: string) {
    const quote = await this.findByToken(token);
    const { property, room_type: room, booking } = quote;
    const state = quoteState(quote, quote.enquiry.status, booking);
    const total = Number(quote.total);
    const deposit = Number(quote.deposit_amount);
    return {
      state,
      available:
        state === 'open' &&
        (await this.bookings.countFreeRooms(
          quote.property_id,
          quote.room_type_id,
          quote.check_in,
          quote.check_out,
        )) > 0,
      property: {
        name: property.name,
        slug: property.slug,
        location:
          [property.city, property.province].filter(Boolean).join(', ') || null,
        phone: property.phone,
        email: property.email,
        logoUrl: property.logo_url,
        coverImageUrl: property.cover_image_url,
        checkInTime: property.check_in_time,
        checkOutTime: property.check_out_time,
      },
      room: {
        name: room.name,
        description: room.description,
        photos: room.photos ?? [],
      },
      checkIn: quote.check_in,
      checkOut: quote.check_out,
      nights: quote.nights,
      guestCount: quote.guest_count,
      currency: quote.currency,
      total,
      depositAmount: deposit,
      balanceAmount: fromCents(toCents(total) - toCents(deposit)),
      tourismLevy: await this.bookings.guestLevy(
        quote.property_id,
        quote.nights,
        quote.guest_count,
        total,
      ),
      note: quote.note,
      terms: quote.terms,
      expiresAt: quote.expires_at,
      booking:
        state === 'accepted' && booking
          ? {
              referenceNumber: booking.reference_number,
              status: booking.status,
              holdExpiresAt: holdExpiryOf(booking),
            }
          : null,
    };
  }

  /**
   * Turns the quote into one booking. Pressing accept twice, even at the same
   * moment, returns the same booking: whoever loses the race reads the winner's.
   */
  async accept(token: string, dto: AcceptQuoteDto, client: QuoteClient) {
    for (let attempt = 1; ; attempt++) {
      const quote = await this.findByToken(token);
      const state = quoteState(quote, quote.enquiry.status, quote.booking);
      if (state === 'accepted' && quote.booking)
        return this.accepted(quote, quote.booking.id, dto.email);
      this.assertOpen(state);
      try {
        const booking = await this.book(quote, dto);
        await this.recordConsent(booking, dto, client);
        return await this.accepted(quote, booking.id, dto.email);
      } catch (err) {
        if (!isRace(err)) throw err;
        if (attempt < ACCEPT_ATTEMPTS) {
          await new Promise((resolve) =>
            setTimeout(resolve, 20 + Math.random() * 80 * attempt),
          );
          continue;
        }
        throw new ConflictException(
          'Sorry, this room has just been taken for these dates. Nothing has been booked or charged. ' +
            'Please contact the property for another option.',
        );
      }
    }
  }

  private book(quote: EnquiryQuote, dto: AcceptQuoteDto): Promise<Booking> {
    return this.bookings.createBookingFromQuote(
      {
        propertyId: quote.property_id,
        roomTypeId: quote.room_type_id,
        ratePlanId: quote.rate_plan_id,
        checkIn: quote.check_in,
        checkOut: quote.check_out,
        guestCount: quote.guest_count,
        guest: {
          firstName: dto.firstName,
          lastName: dto.lastName,
          email: dto.email,
          phone: dto.phone ?? undefined,
        },
        specialRequests: dto.specialRequests ?? undefined,
      },
      { total: Number(quote.total), deposit: Number(quote.deposit_amount) },
      {
        beforeCreate: (manager) => this.lockOpenQuote(manager, quote.id),
        afterCreate: async (manager, booking) => {
          await manager.update(EnquiryQuote, quote.id, {
            status: QuoteStatus.ACCEPTED,
            accepted_at: new Date(),
            booking_id: booking.id,
          });
          await manager.update(Enquiry, quote.enquiry_id, {
            status:
              booking.status === BookingStatus.CONFIRMED
                ? EnquiryStatus.BOOKED
                : EnquiryStatus.ACCEPTED,
          });
        },
      },
    );
  }

  private async lockOpenQuote(
    manager: EntityManager,
    quoteId: string,
  ): Promise<void> {
    const quote = await manager
      .createQueryBuilder(EnquiryQuote, 'q')
      .innerJoinAndSelect('q.enquiry', 'e')
      .leftJoinAndSelect('q.booking', 'b')
      .where('q.id = :quoteId', { quoteId })
      .setLock('pessimistic_write', undefined, ['q', 'e'])
      .getOneOrFail();
    const state = quoteState(quote, quote.enquiry.status, quote.booking);
    if (state === 'accepted')
      throw new ConflictException('This quote has already been accepted');
    this.assertOpen(state);
  }

  private async accepted(
    quote: EnquiryQuote,
    bookingId: string,
    email: string,
  ) {
    const booking = await this.dataSource.getRepository(Booking).findOneOrFail({
      where: { id: bookingId },
      relations: { guest: true },
    });
    const isGuest = booking.guest.email?.toLowerCase() === email.toLowerCase();
    const newGuest = isGuest && (await this.isFirstContact(quote, booking));
    if (isGuest && !newGuest) {
      await this.guestAccess.requestAccessLink(booking.reference_number, email);
    }
    return {
      referenceNumber: booking.reference_number,
      status: booking.status,
      holdExpiresAt: holdExpiryOf(booking),
      checkIn: booking.check_in,
      checkOut: booking.check_out,
      currency: booking.currency,
      total: Number(booking.total_price),
      depositAmount: Number(booking.deposit_amount),
      guestSession: newGuest
        ? await this.guestAccess.issueSession(booking, booking.guest.email)
        : null,
      accessLinkEmailed: isGuest && !newGuest,
    };
  }

  /**
   * A guest session also opens the guest's past stays and personal details, so it
   * is only given straight away when this quote is all the property knows of them.
   * Returning guests get the usual emailed link instead.
   */
  private async isFirstContact(
    quote: EnquiryQuote,
    booking: Booking,
  ): Promise<boolean> {
    if (booking.guest.created_at < quote.created_at) return false;
    const others: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM bookings
        WHERE guest_id = $1 AND id <> $2
          AND NOT (status = 'cancelled' AND COALESCE(cancellation_reason, '') LIKE 'Auto-cancelled:%')
        LIMIT 1`,
      [booking.guest_id, booking.id],
    );
    return others.length === 0;
  }

  private async recordConsent(
    booking: Booking,
    dto: AcceptQuoteDto,
    client: QuoteClient,
  ) {
    const types = [ConsentType.DATA_PROCESSING];
    if (dto.marketingConsent) types.push(ConsentType.MARKETING_EMAIL);
    try {
      await this.popia.grantConsent(
        booking.reference_number,
        dto.email,
        types,
        client.ip,
        client.userAgent,
      );
    } catch (err) {
      this.logger.error(
        `Consent for booking ${booking.id} was not stored: ${(err as Error).message}`,
      );
    }
  }

  private async findByToken(token: string): Promise<EnquiryQuote> {
    const quote = TOKEN_PATTERN.test(token)
      ? await this.quotes.findOne({
          where: {
            token_hash: hashToken(token),
            property: { is_active: true },
          },
          relations: {
            property: true,
            room_type: true,
            enquiry: true,
            booking: true,
          },
        })
      : null;
    if (!quote)
      throw new NotFoundException('Quote not found. Please check the link.');
    return quote;
  }

  private assertOpen(state: QuoteState): void {
    if (state !== 'open' && state !== 'accepted')
      throw new GoneException(CLOSED_MESSAGES[state]);
  }

  private assertQuotable(enquiry: Enquiry): void {
    if (enquiry.status === EnquiryStatus.LOST) {
      throw new ConflictException('Reopen this enquiry before sending a quote');
    }
    if (
      enquiry.status === EnquiryStatus.ACCEPTED ||
      enquiry.status === EnquiryStatus.BOOKED
    ) {
      throw new ConflictException('This enquiry already has a booking');
    }
  }

  private defaultDeposit(property: Property, total: number): number {
    if (!property.deposit_required) return 0;
    const percent = Math.max(
      0,
      Math.min(100, Number(property.deposit_percentage) || 0),
    );
    return fromCents((toCents(total) * percent) / 100);
  }

  /** Never later than the end of the arrival day. */
  private expiry(dto: SendQuoteDto, property: Property): Date {
    const wanted =
      Date.now() + (dto.validForDays ?? DEFAULT_VALID_DAYS) * 86_400_000;
    const arrivalDayEnds = startOfDay(
      addDays(dto.checkIn, 1),
      property.timezone,
    ).getTime();
    return new Date(Math.min(wanted, arrivalDayEnds));
  }

  private async describe(
    quote: EnquiryQuote,
    enquiry: Pick<Enquiry, 'guest_name'>,
    property: Property,
    roomName: string,
    token: string,
  ): Promise<QuoteText> {
    const total = Number(quote.total);
    const levy = await this.bookings.guestLevy(
      quote.property_id,
      quote.nights,
      quote.guest_count,
      total,
    );
    const deposit = Number(quote.deposit_amount);
    const web = (
      this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000'
    ).replace(/\/+$/, '');
    return {
      guestName: enquiry.guest_name,
      propertyName: property.name,
      roomName,
      guestCount: quote.guest_count,
      checkIn: formatDay(quote.check_in),
      checkOut: formatDay(quote.check_out),
      nights: quote.nights,
      total: formatMoney(total, quote.currency),
      tourismLevy: levy > 0 ? formatMoney(levy, quote.currency) : null,
      deposit: deposit > 0 ? formatMoney(deposit, quote.currency) : null,
      note: quote.note,
      expires: formatMoment(quote.expires_at, property.timezone),
      link: `${web}/quote/${token}`,
    };
  }

  private async sendEmail(
    quote: EnquiryQuote,
    to: string | null,
    text: QuoteText,
  ): Promise<boolean> {
    if (!to) return false;
    try {
      const { success } = await this.email.send({ to, ...quoteEmail(text) });
      if (success) await this.quotes.update(quote.id, { emailed_to: to });
      return success;
    } catch (err) {
      // The quote is already saved, and staff can still send the link themselves.
      this.logger.error(
        `Email for quote ${quote.id} failed: ${(err as Error).message}`,
      );
      return false;
    }
  }

  private async auditPrice(
    quote: EnquiryQuote,
    suggested: number,
    userId?: string,
  ): Promise<void> {
    try {
      await this.audit.log({
        propertyId: quote.property_id,
        userId,
        action: 'price_override',
        entityType: 'enquiry_quote',
        entityId: quote.id,
        oldValues: { totalPrice: suggested },
        newValues: { totalPrice: Number(quote.total) },
      });
    } catch (err) {
      this.logger.error(
        `Audit log for quote ${quote.id} failed: ${(err as Error).message}`,
      );
    }
  }
}

function isRace(err: unknown): boolean {
  if (err instanceof ConflictException) return true;
  const { code, driverError } = (err ?? {}) as {
    code?: string;
    driverError?: { code?: string };
  };
  return RACE_CODES.includes(driverError?.code ?? code ?? '');
}
