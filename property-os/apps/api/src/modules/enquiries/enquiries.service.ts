import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { daysBetween, todayIn } from '../../common/dates';
import { BOOKING_EVENTS } from '../bookings/events/booking.events';
import type {
  BookingCancelledEvent,
  BookingModifiedEvent,
} from '../bookings/events/booking.events';
import { holdExpiryOf, isAutoCancelled } from '../bookings/booking-holds';
import { Booking, BookingStatus } from '../bookings/entities/booking.entity';
import { Property } from '../properties/entities/property.entity';
import { RoomType } from '../inventory/entities/room-type.entity';
import {
  CreateEnquiryDto,
  ListEnquiriesQueryDto,
  UpdateEnquiryDto,
  WebsiteEnquiryDto,
} from './dto/enquiry.dto';
import {
  Enquiry,
  EnquiryChannel,
  EnquiryStatus,
} from './entities/enquiry.entity';
import { EnquiryQuote, QuoteStatus } from './entities/enquiry-quote.entity';
import { quoteState } from './quote-state';

const FOLLOW_UP_STATUSES = [
  EnquiryStatus.NEW,
  EnquiryStatus.QUOTED,
  EnquiryStatus.ACCEPTED,
];
const LONGEST_STAY_NIGHTS = 365;
export const WEBSITE_ENQUIRY_EVENT = 'enquiry.website';
const RECEIVED = { received: true };

@Injectable()
export class EnquiriesService {
  private readonly logger = new Logger(EnquiriesService.name);

  constructor(
    @InjectRepository(Enquiry) private readonly enquiries: Repository<Enquiry>,
    @InjectRepository(EnquiryQuote)
    private readonly quotes: Repository<EnquiryQuote>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(RoomType)
    private readonly roomTypes: Repository<RoomType>,
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async list(propertyId: string, query: ListEnquiriesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const today = await this.todayAt(propertyId);

    const qb = this.enquiries
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.room_type', 'rt')
      .where('e.property_id = :propertyId', { propertyId });
    if (query.status)
      qb.andWhere('e.status = :status', { status: query.status });
    if (query.followUp === 'due') {
      qb.andWhere('e.follow_up_on <= :today AND e.status IN (:...active)', {
        today,
        active: FOLLOW_UP_STATUSES,
      });
      qb.orderBy('e.follow_up_on', 'ASC');
    }
    const term = query.search?.trim();
    if (term) {
      qb.andWhere(
        '(e.guest_name ILIKE :term OR e.email ILIKE :term OR e.phone ILIKE :term OR e.message ILIKE :term)',
        { term: `%${term.replace(/[\\%_]/g, '\\$&')}%` },
      );
    }
    qb.addOrderBy('e.created_at', 'DESC').addOrderBy('e.id', 'ASC');
    const [rows, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const latest = await this.latestQuotes(rows.map((r) => r.id));
    const { counts, followUpsDue } = await this.counts(propertyId, today);
    return {
      data: rows.map((row) => ({
        ...this.view(row, today),
        latestQuote: this.quoteView(latest.get(row.id), row.status),
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        counts,
        followUpsDue,
      },
    };
  }

  async get(propertyId: string, enquiryId: string) {
    const enquiry = await this.findOwn(propertyId, enquiryId);
    const quotes = await this.quotes.find({
      where: { enquiry_id: enquiry.id, property_id: propertyId },
      relations: { room_type: true, booking: true },
      order: { created_at: 'DESC' },
    });
    const booking = quotes.find(
      (q) => q.status === QuoteStatus.ACCEPTED,
    )?.booking;
    return {
      ...this.view(enquiry, await this.todayAt(propertyId)),
      quotes: quotes.map((q) => this.quoteView(q, enquiry.status)!),
      booking: booking
        ? {
            id: booking.id,
            referenceNumber: booking.reference_number,
            status: booking.status,
            holdExpiresAt: holdExpiryOf(booking),
            depositAmount: Number(booking.deposit_amount),
          }
        : null,
    };
  }

  async create(propertyId: string, dto: CreateEnquiryDto, userId?: string) {
    await this.assertDetails(propertyId, dto);
    const saved = await this.enquiries.save(
      this.enquiries.create({
        ...this.columns(dto),
        property_id: propertyId,
        created_by: userId ?? null,
      }),
    );
    return this.get(propertyId, saved.id);
  }

  async createFromWebsite(slug: string, dto: WebsiteEnquiryDto) {
    const property = await this.properties.findOne({
      where: { slug, is_active: true, is_published: true },
    });
    if (!property) throw new NotFoundException('Property not found');
    // Automated senders get the normal answer, so they have no reason to adapt.
    if (dto.website?.trim()) return RECEIVED;
    if (!dto.email && !dto.phone) {
      throw new BadRequestException(
        'Please give an email address or phone number so we can reply',
      );
    }
    await this.assertDetails(property.id, dto);
    const saved = await this.enquiries.save(
      this.enquiries.create({
        ...this.columns(dto),
        property_id: property.id,
        channel: EnquiryChannel.WEBSITE,
      }),
    );
    this.eventEmitter.emit(WEBSITE_ENQUIRY_EVENT, saved);
    return RECEIVED;
  }

  async update(propertyId: string, enquiryId: string, dto: UpdateEnquiryDto) {
    const enquiry = await this.findOwn(propertyId, enquiryId);
    const checkIn = dto.checkIn === undefined ? enquiry.check_in : dto.checkIn;
    const checkOut =
      dto.checkOut === undefined ? enquiry.check_out : dto.checkOut;
    // Unchanged values are not re-checked: an old enquiry keeps its past dates.
    const datesChanged =
      checkIn !== enquiry.check_in || checkOut !== enquiry.check_out;
    await this.assertDetails(propertyId, {
      roomTypeId:
        dto.roomTypeId === enquiry.room_type_id ? undefined : dto.roomTypeId,
      ...(datesChanged && { checkIn, checkOut }),
    });
    const changes = this.columns(dto);
    if (Object.keys(changes).length > 0) {
      await this.enquiries.update(
        { id: enquiry.id, property_id: propertyId },
        changes,
      );
    }
    return this.get(propertyId, enquiryId);
  }

  async markLost(
    propertyId: string,
    enquiryId: string,
    reason?: string | null,
  ) {
    await this.changeStatus(propertyId, enquiryId, (enquiry) => {
      if (
        enquiry.status === EnquiryStatus.ACCEPTED ||
        enquiry.status === EnquiryStatus.BOOKED
      ) {
        throw new ConflictException(
          'This enquiry has a booking. Cancel the booking first.',
        );
      }
      return { status: EnquiryStatus.LOST, lost_reason: reason ?? null };
    });
    return this.get(propertyId, enquiryId);
  }

  async reopen(propertyId: string, enquiryId: string) {
    await this.changeStatus(propertyId, enquiryId, async (enquiry, manager) => {
      if (enquiry.status !== EnquiryStatus.LOST) {
        throw new ConflictException('Only a lost enquiry can be reopened');
      }
      const quoted = await manager.exists(EnquiryQuote, {
        where: { enquiry_id: enquiry.id },
      });
      return {
        status: quoted ? EnquiryStatus.QUOTED : EnquiryStatus.NEW,
        lost_reason: null,
      };
    });
    return this.get(propertyId, enquiryId);
  }

  @OnEvent(BOOKING_EVENTS.MODIFIED)
  async onBookingModified(event: BookingModifiedEvent) {
    if (event.changes?.status) await this.followBooking(event.bookingId);
  }

  @OnEvent(BOOKING_EVENTS.CANCELLED)
  async onBookingCancelled(event: BookingCancelledEvent) {
    await this.followBooking(event.bookingId);
  }

  private async followBooking(bookingId: string): Promise<void> {
    try {
      await this.dataSource.transaction((manager) =>
        this.matchToBooking(manager, bookingId),
      );
    } catch (err) {
      this.logger.error(
        `Enquiry for booking ${bookingId} was not updated: ${(err as Error).message}`,
      );
    }
  }

  /** Sets the enquiry from the booking as it is now, so events may repeat or arrive late. */
  private async matchToBooking(
    manager: EntityManager,
    bookingId: string,
  ): Promise<void> {
    const link = await manager.findOne(EnquiryQuote, {
      where: { booking_id: bookingId },
    });
    if (!link) return;
    const enquiry = await manager.findOneOrFail(Enquiry, {
      where: { id: link.enquiry_id },
      lock: { mode: 'pessimistic_write' },
    });
    const quote = await manager.findOne(EnquiryQuote, {
      where: { id: link.id, booking_id: bookingId },
    });
    const booking = await manager.findOne(Booking, {
      where: { id: bookingId },
    });
    if (!quote || !booking) return;

    if (booking.status === BookingStatus.CANCELLED) {
      if (
        enquiry.status !== EnquiryStatus.ACCEPTED ||
        quote.status !== QuoteStatus.ACCEPTED
      )
        return;
      await manager.update(EnquiryQuote, quote.id, {
        status: isAutoCancelled(booking)
          ? QuoteStatus.SENT
          : QuoteStatus.WITHDRAWN,
        accepted_at: null,
      });
      await manager.update(Enquiry, enquiry.id, {
        status: EnquiryStatus.QUOTED,
      });
      return;
    }

    if (quote.status !== QuoteStatus.ACCEPTED) {
      // A late payment brought the booking back: no other quote may stay open beside it.
      await manager.update(
        EnquiryQuote,
        { enquiry_id: enquiry.id, status: QuoteStatus.SENT },
        { status: QuoteStatus.REPLACED },
      );
      await manager.update(EnquiryQuote, quote.id, {
        status: QuoteStatus.ACCEPTED,
        accepted_at: new Date(),
      });
    }
    await manager.update(Enquiry, enquiry.id, {
      status:
        booking.status === BookingStatus.PENDING
          ? EnquiryStatus.ACCEPTED
          : EnquiryStatus.BOOKED,
      lost_reason: null,
    });
  }

  async findOwn(propertyId: string, enquiryId: string): Promise<Enquiry> {
    const enquiry = await this.enquiries.findOne({
      where: { id: enquiryId, property_id: propertyId },
      relations: { room_type: true },
    });
    if (!enquiry) throw new NotFoundException('Enquiry not found');
    return enquiry;
  }

  quoteView(quote: EnquiryQuote | undefined, enquiryStatus: EnquiryStatus) {
    if (!quote) return null;
    return {
      id: quote.id,
      state: quoteState(quote, enquiryStatus, quote.booking),
      roomType: { id: quote.room_type_id, name: quote.room_type?.name ?? null },
      ratePlanId: quote.rate_plan_id,
      checkIn: quote.check_in,
      checkOut: quote.check_out,
      nights: quote.nights,
      guestCount: quote.guest_count,
      currency: quote.currency,
      suggestedTotal: Number(quote.suggested_total),
      total: Number(quote.total),
      depositAmount: Number(quote.deposit_amount),
      note: quote.note,
      terms: quote.terms,
      sentAt: quote.created_at,
      emailedTo: quote.emailed_to,
      expiresAt: quote.expires_at,
      acceptedAt: quote.accepted_at,
      bookingId:
        quote.status === QuoteStatus.ACCEPTED ? quote.booking_id : null,
    };
  }

  private view(enquiry: Enquiry, today: string) {
    return {
      id: enquiry.id,
      status: enquiry.status,
      channel: enquiry.channel,
      guestName: enquiry.guest_name,
      email: enquiry.email,
      phone: enquiry.phone,
      message: enquiry.message,
      checkIn: enquiry.check_in,
      checkOut: enquiry.check_out,
      guestCount: enquiry.guest_count,
      roomType: enquiry.room_type
        ? { id: enquiry.room_type.id, name: enquiry.room_type.name }
        : null,
      followUpOn: enquiry.follow_up_on,
      followUpDue:
        !!enquiry.follow_up_on &&
        enquiry.follow_up_on <= today &&
        FOLLOW_UP_STATUSES.includes(enquiry.status),
      lostReason: enquiry.lost_reason,
      createdAt: enquiry.created_at,
      updatedAt: enquiry.updated_at,
    };
  }

  /** Only the fields that were sent; null clears a field that allows it. */
  private columns(dto: Partial<CreateEnquiryDto>): Partial<Enquiry> {
    const all: Partial<Enquiry> = {
      guest_name: dto.guestName?.trim() || undefined,
      channel: dto.channel ?? undefined,
      guest_count: dto.guestCount ?? undefined,
      email: dto.email,
      phone: dto.phone,
      message: dto.message,
      check_in: dto.checkIn,
      check_out: dto.checkOut,
      room_type_id: dto.roomTypeId,
      follow_up_on: dto.followUpOn,
    };
    return Object.fromEntries(
      Object.entries(all).filter(([, value]) => value !== undefined),
    );
  }

  private async assertDetails(
    propertyId: string,
    {
      checkIn,
      checkOut,
      roomTypeId,
    }: Pick<CreateEnquiryDto, 'checkIn' | 'checkOut' | 'roomTypeId'>,
  ): Promise<void> {
    if (checkOut && !checkIn)
      throw new BadRequestException('Please give a check-in date too');
    if (checkIn && checkIn < (await this.todayAt(propertyId))) {
      throw new BadRequestException('Check-in date cannot be in the past');
    }
    if (checkIn && checkOut) {
      if (checkOut <= checkIn)
        throw new BadRequestException('Check-out must be after check-in');
      if (daysBetween(checkIn, checkOut) > LONGEST_STAY_NIGHTS) {
        throw new BadRequestException(
          `A stay can be at most ${LONGEST_STAY_NIGHTS} nights`,
        );
      }
    }
    if (roomTypeId) {
      const found = await this.roomTypes.exists({
        where: { id: roomTypeId, property_id: propertyId, is_active: true },
      });
      if (!found)
        throw new BadRequestException(
          'Please choose a room type from the list',
        );
    }
  }

  private async changeStatus(
    propertyId: string,
    enquiryId: string,
    decide: (
      enquiry: Enquiry,
      manager: EntityManager,
    ) => Partial<Enquiry> | Promise<Partial<Enquiry>>,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const enquiry = await manager.findOne(Enquiry, {
        where: { id: enquiryId, property_id: propertyId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!enquiry) throw new NotFoundException('Enquiry not found');
      await manager.update(Enquiry, enquiry.id, await decide(enquiry, manager));
    });
  }

  private async latestQuotes(
    enquiryIds: string[],
  ): Promise<Map<string, EnquiryQuote>> {
    if (enquiryIds.length === 0) return new Map();
    const rows = await this.quotes
      .createQueryBuilder('q')
      .leftJoinAndSelect('q.room_type', 'rt')
      .leftJoinAndSelect('q.booking', 'b')
      .distinctOn(['q.enquiry_id'])
      .where('q.enquiry_id IN (:...enquiryIds)', { enquiryIds })
      .orderBy('q.enquiry_id')
      .addOrderBy('q.created_at', 'DESC')
      .getMany();
    return new Map(rows.map((q) => [q.enquiry_id, q]));
  }

  private async counts(propertyId: string, today: string) {
    const rows = await this.enquiries
      .createQueryBuilder('e')
      .select('e.status', 'status')
      .addSelect('COUNT(*)::int', 'total')
      .addSelect('COUNT(*) FILTER (WHERE e.follow_up_on <= :today)::int', 'due')
      .where('e.property_id = :propertyId', { propertyId })
      .setParameter('today', today)
      .groupBy('e.status')
      .getRawMany<{ status: EnquiryStatus; total: number; due: number }>();
    const counts = Object.fromEntries(
      Object.values(EnquiryStatus).map((s) => [
        s,
        rows.find((r) => r.status === s)?.total ?? 0,
      ]),
    ) as Record<EnquiryStatus, number>;
    const followUpsDue = rows
      .filter((r) => FOLLOW_UP_STATUSES.includes(r.status))
      .reduce((sum, r) => sum + r.due, 0);
    return { counts, followUpsDue };
  }

  private async todayAt(propertyId: string): Promise<string> {
    const property = await this.properties.findOne({
      where: { id: propertyId },
      select: { id: true, timezone: true },
    });
    return todayIn(property?.timezone);
  }
}
