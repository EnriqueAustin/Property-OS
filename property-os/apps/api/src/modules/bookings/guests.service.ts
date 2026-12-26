import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Guest } from './entities/guest.entity';
import { Booking } from './entities/booking.entity';
import { toYmd } from '../../common/dates';
import { UpdateGuestDto } from './dto/guest.dto';
import {
  csvSafe,
  escapeLike,
  maskIdNumber,
} from '../guests/pii-mask.util';

/** Staff-facing guest shape: the ID number is always masked (UAT T07-F1). */
function toStaffGuest<T extends { id_number?: any }>(guest: T): T {
  return { ...guest, id_number: maskIdNumber(guest.id_number) };
}

@Injectable()
export class GuestsService {
  constructor(
    @InjectRepository(Guest)
    private guestsRepo: Repository<Guest>,
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
  ) {}

  async listGuests(
    propertyId: string,
    query: { search?: string; page?: number; limit?: number },
  ) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 100);

    const qb = this.guestsRepo
      .createQueryBuilder('g')
      .leftJoin('bookings', 'b', 'b.guest_id = g.id AND b.property_id = g.property_id')
      .addSelect('COUNT(b.id)', 'booking_count')
      .addSelect("COUNT(b.id) FILTER (WHERE b.status = 'checked_out')", 'stay_count')
      .addSelect('COALESCE(SUM(b.total_price), 0)', 'total_spent')
      .where('g.property_id = :propertyId', { propertyId })
      .groupBy('g.id');

    const totalQb = this.guestsRepo
      .createQueryBuilder('g')
      .where('g.property_id = :propertyId', { propertyId });

    const search = query.search?.toString().trim();
    if (search) {
      const cond =
        "(g.first_name ILIKE :s ESCAPE '\' OR g.last_name ILIKE :s ESCAPE '\' OR g.email ILIKE :s ESCAPE '\' OR g.phone ILIKE :s ESCAPE '\')";
      const params = { s: `%${escapeLike(search)}%` };
      qb.andWhere(cond, params);
      totalQb.andWhere(cond, params);
    }

    qb.orderBy('g.last_name', 'ASC')
      .addOrderBy('g.first_name', 'ASC')
      .offset((page - 1) * limit)
      .limit(limit);

    const raw = await qb.getRawAndEntities();
    const total = await totalQb.getCount();

    const data = raw.entities.map((guest, i) => ({
      ...toStaffGuest(guest),
      bookingCount: parseInt(raw.raw[i]?.booking_count || '0', 10),
      totalSpent: parseFloat(raw.raw[i]?.total_spent || '0'),
      stayCount: parseInt(raw.raw[i]?.stay_count || '0', 10),
      isRepeatGuest: parseInt(raw.raw[i]?.stay_count || '0', 10) >= 2,
    }));

    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getGuest(guestId: string, propertyId: string) {
    const guest = await this.guestsRepo.findOne({
      where: { id: guestId, property_id: propertyId },
    });
    if (!guest) throw new NotFoundException('Guest not found');

    const bookings = await this.bookingsRepo.find({
      where: { guest_id: guestId, property_id: propertyId },
      relations: ['room', 'room.room_type'],
      order: { check_in: 'DESC' },
      take: 50,
    });

    return {
      ...toStaffGuest(guest),
      bookings: bookings.map((b) => ({
        id: b.id,
        referenceNumber: b.reference_number,
        checkIn: b.check_in,
        checkOut: b.check_out,
        nights: b.nights,
        totalPrice: Number(b.total_price),
        status: b.status,
        source: b.source,
        roomName: b.room?.name,
        roomType: b.room?.room_type?.name,
      })),
    };
  }

  async updateGuest(guestId: string, dto: UpdateGuestDto, propertyId: string) {
    const guest = await this.guestsRepo.findOne({
      where: { id: guestId, property_id: propertyId },
    });
    if (!guest) throw new NotFoundException('Guest not found');
    Object.assign(guest, dto);
    await this.guestsRepo.save(guest);
    // Re-read so the response reflects the stored record, not the partial
    // entity returned by save() (UAT T07-F12).
    const fresh = await this.guestsRepo.findOne({
      where: { id: guestId, property_id: propertyId },
    });
    return toStaffGuest(fresh ?? guest);
  }

  /**
   * Marketing CSV: only guests with an active (granted, not withdrawn)
   * marketing_email consent at this property, excluding erased guests
   * (UAT T07-F7).
   */
  async exportMarketingList(propertyId: string): Promise<string> {
    const guests = await this.guestsRepo
      .createQueryBuilder('g')
      .leftJoin('bookings', 'b', 'b.guest_id = g.id AND b.property_id = g.property_id')
      .addSelect('COUNT(b.id)', 'booking_count')
      .addSelect('COALESCE(SUM(b.total_price), 0)', 'total_spent')
      .addSelect('MAX(b.check_out)', 'last_stay')
      .where('g.property_id = :propertyId', { propertyId })
      .andWhere('g.email IS NOT NULL')
      .andWhere("g.email NOT LIKE '%@anonymised.local'")
      .andWhere(
        `EXISTS (
          SELECT 1 FROM guest_consents c
          WHERE c.guest_id = g.id
            AND c.property_id = g.property_id
            AND c.consent_type = 'marketing_email'
            AND c.status = 'granted'
        )`,
      )
      .groupBy('g.id')
      .orderBy('g.last_name', 'ASC')
      .getRawAndEntities();

    const rows: string[][] = [['First Name', 'Last Name', 'Email', 'Phone', 'Country', 'Bookings', 'Total Spent', 'Last Stay']];
    for (let i = 0; i < guests.entities.length; i++) {
      const g = guests.entities[i];
      const r = guests.raw[i];
      const lastStay = r.last_stay ? toYmd(r.last_stay) : '';
      rows.push([
        csvSafe(g.first_name),
        csvSafe(g.last_name),
        csvSafe(g.email),
        csvSafe(g.phone),
        csvSafe(g.country),
        csvSafe(r.booking_count || '0'),
        csvSafe(r.total_spent || '0'),
        lastStay,
      ]);
    }

    return rows
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
  }
}
