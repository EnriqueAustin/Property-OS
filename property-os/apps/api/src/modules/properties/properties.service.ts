import { Permission } from '../../common/permissions/permissions.enum';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Property } from './entities/property.entity';
import {
  PropertyUser,
  PropertyUserRole,
} from './entities/property-user.entity';
import { CreatePropertyDto } from './dto/create-property.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { UpdateBookingSettingsDto } from './dto/booking-settings.dto';
import { CacheService } from '../../common/cache/cache.service';
import { slugify } from './utils/slugify';
import { addDays, todayIn } from '../../common/dates';
import { computeLedgers } from '../payments/utils/ledger';
import { fromCents, toCents } from '../payments/utils/money';

/** Shared by the dashboard and the portfolio so both count the same check-ins. */
export const ARRIVAL_STATUSES = ['confirmed', 'checked_in'];
const DEPARTURE_STATUSES = ['checked_in', 'checked_out'];

interface TodayRow {
  id: string;
  reference_number: string;
  check_in: string;
  check_out: string;
  nights: number;
  guest_count: number;
  status: string;
  total_price: string | number;
  deposit_amount: string | number;
  expected_arrival_time: string | null;
  online_check_in_completed: boolean;
  room_id: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  room_name: string | null;
}

export interface TodayItem {
  bookingId: string;
  reference: string;
  guestName: string;
  guestPhone: string | null;
  roomName: string | null;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestCount: number;
  status: string;
  balanceDue: number | null;
  depositDue: number | null;
  onlineCheckInCompleted: boolean;
  expectedArrivalTime: string | null;
  roomReady: boolean;
}

export interface DashboardResult {
  property: { id: string; name: string };
  kpis: {
    occupancy_rate: number;
    revenue_mtd: number | null;
    todays_checkins: number;
    todays_checkouts: number;
    total_bookings: number;
  };
  revenue: { amount: number; periodStart: string; periodEnd: string; basis: 'payments_received' } | null;
  today: { date: string; arrivals: TodayItem[]; departures: TodayItem[]; inHouse: TodayItem[] };
  next7: Array<{ date: string; occupied: number; totalRooms: number }>;
  attention: { pendingDeposits: number; unpaidInHouse: number; roomsToClean: number };
  todays_activity: Array<{
    bookingId: string;
    reference: string;
    guestName: string;
    roomName: string | null;
    type: 'check_in' | 'check_out';
    status: string;
  }>;
  booking_sources: Array<{ source: string; count: number; revenue: number | null }>;
  recent_bookings: Array<{
    id: string;
    reference: string;
    guestName: string;
    roomName: string | null;
    checkIn: string;
    checkOut: string;
    status: string;
    totalPrice: number | null;
    source: string;
  }>;
}

/** The guest Wi-Fi password is for people who deal with guests, not every member. */
function detailsFor(link: PropertyUser): Property {
  if (![Permission.BOOKINGS_VIEW, Permission.SETTINGS_VIEW].some((p) => link.hasPermission(p))) link.property.wifi_password = null as any;
  return link.property;
}

function withoutGuests(result: DashboardResult): DashboardResult {
  return {
    ...result,
    today: { ...result.today, arrivals: [], departures: [], inHouse: [] },
    todays_activity: [],
    recent_bookings: [],
  };
}

@Injectable()
export class PropertiesService {
  constructor(
    @InjectRepository(Property)
    private propertiesRepository: Repository<Property>,
    @InjectRepository(PropertyUser)
    private propertyUsersRepository: Repository<PropertyUser>,
    private dataSource: DataSource,
    private cache: CacheService,
  ) {}

  async create(userId: string, dto: CreatePropertyDto): Promise<Property> {
    const slug = await this.generateUniqueSlug(dto.name);

    return this.dataSource.transaction(async (manager) => {
      const property = manager.create(Property, { ...dto, slug });
      const saved = await manager.save(property);

      const link = manager.create(PropertyUser, {
        property_id: saved.id,
        user_id: userId,
        role: PropertyUserRole.OWNER,
        is_active: true,
      });
      await manager.save(link);

      return saved;
    });
  }

  async listForUser(userId: string): Promise<Property[]> {
    const links = await this.propertyUsersRepository.find({
      where: { user_id: userId, is_active: true },
      relations: ['property'],
    });
    return links.filter((l) => l.property).map(detailsFor);
  }

  async findOneForUser(userId: string, propertyId: string): Promise<Property> {
    const link = await this.propertyUsersRepository.findOne({
      where: { user_id: userId, property_id: propertyId, is_active: true },
      relations: ['property'],
    });
    if (!link) throw new ForbiddenException('No access to this property');
    if (!link.property) throw new NotFoundException('Property not found');
    return detailsFor(link);
  }

  async update(
    propertyId: string,
    dto: UpdatePropertyDto,
  ): Promise<Property> {
    const property = await this.propertiesRepository.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');

    // Once published the address is on websites and in sent messages, so a new name keeps it.
    if (dto.name && dto.name !== property.name && !property.is_published) {
      property.slug = await this.generateUniqueSlug(dto.name, propertyId);
    }

    Object.assign(property, dto);
    return this.propertiesRepository.save(property);
  }

  async getDashboard(propertyId: string, opts: { canViewMoney?: boolean; canViewBookings?: boolean } = {}) {
    const canViewMoney = opts.canViewMoney === true;
    const canViewBookings = opts.canViewBookings === true;
    const show = (result: DashboardResult) => (canViewBookings ? result : withoutGuests(result));
    const cacheKey = `dashboard:${propertyId}:${canViewMoney ? 'money' : 'nomoney'}`;
    const cached = await this.cache.get<DashboardResult>(cacheKey);
    if (cached) return show(cached);

    const property = await this.propertiesRepository.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');

    const today = todayIn(property.timezone);
    const monthStart = today.slice(0, 7) + '-01';

    const occupancyResult = await this.dataSource.query(
      `SELECT
        COUNT(CASE WHEN ra.status = 'booked' THEN 1 END) AS booked,
        COUNT(*) AS total
       FROM room_availability ra
       JOIN rooms r ON ra.room_id = r.id
       WHERE r.property_id = $1
         AND ra.date BETWEEN $2 AND $3`,
      [propertyId, monthStart, today],
    );
    const booked = parseInt(occupancyResult[0]?.booked || '0', 10);
    const total = parseInt(occupancyResult[0]?.total || '1', 10);
    const occupancyRate = total > 0 ? Math.round((booked / total) * 1000) / 10 : 0;

    const revenueResult = await this.dataSource.query(
      `SELECT COALESCE(SUM(p.amount), 0) AS revenue
       FROM payments p
       WHERE p.property_id = $1
         AND p.status = 'completed'
         AND p.payment_type != 'refund'
         AND p.paid_at >= $2::date
         AND p.paid_at < ($3::date + INTERVAL '1 day')`,
      [propertyId, monthStart, today],
    );
    const revenueMtd = parseFloat(revenueResult[0]?.revenue || '0');

    const todayRows: TodayRow[] = await this.dataSource.query(
      `SELECT
        b.id, b.reference_number, b.check_in::text AS check_in, b.check_out::text AS check_out,
        b.nights, b.guest_count, b.status, b.total_price, b.deposit_amount,
        b.expected_arrival_time, b.online_check_in_completed, b.room_id,
        g.first_name, g.last_name, g.phone,
        r.name AS room_name
       FROM bookings b
       LEFT JOIN guests g ON b.guest_id = g.id
       LEFT JOIN rooms r ON b.room_id = r.id
       WHERE b.property_id = $1
         AND (
           (b.check_in = $2 AND b.status = ANY($3))
           OR (b.check_out = $2 AND b.status = ANY($4))
           OR b.status = 'checked_in'
         )
       ORDER BY b.check_in, b.created_at`,
      [propertyId, today, ARRIVAL_STATUSES, DEPARTURE_STATUSES],
    );

    const arrivalRows = todayRows.filter((b) => b.check_in === today && ARRIVAL_STATUSES.includes(b.status));
    const departureRows = todayRows.filter((b) => b.check_out === today && DEPARTURE_STATUSES.includes(b.status));
    const inHouseRows = todayRows.filter((b) => b.status === 'checked_in');

    const ledgers = await computeLedgers(this.dataSource, propertyId, todayRows.map((b) => ({ id: b.id, total_price: b.total_price })));
    const notReadyRoomIds = await this.roomsNeedingClean(propertyId, today);

    const toTodayItem = (b: TodayRow) => {
      const ledger = ledgers[b.id];
      const depositDueCents = Math.max(0, toCents(b.deposit_amount) - (ledger?.paidCents ?? 0) + (ledger?.refundedCents ?? 0));
      return {
        bookingId: b.id,
        reference: b.reference_number,
        guestName: [b.first_name, b.last_name].filter(Boolean).join(' ') || 'Unknown',
        guestPhone: b.phone ?? null,
        roomName: b.room_name ?? null,
        checkIn: b.check_in,
        checkOut: b.check_out,
        nights: b.nights,
        guestCount: b.guest_count,
        status: b.status,
        balanceDue: canViewMoney ? fromCents(Math.max(0, ledger?.balanceCents ?? 0)) : null,
        depositDue: canViewMoney ? fromCents(depositDueCents) : null,
        onlineCheckInCompleted: !!b.online_check_in_completed,
        expectedArrivalTime: b.expected_arrival_time ?? null,
        roomReady: b.room_id ? !notReadyRoomIds.has(b.room_id) : false,
      };
    };

    const unpaidInHouse = inHouseRows.filter((b) => (ledgers[b.id]?.balanceCents ?? 0) > 0).length;

    const pendingDepositsResult = await this.dataSource.query(
      `SELECT COUNT(*) AS cnt
       FROM bookings b
       WHERE b.property_id = $1
         AND b.status IN ('pending', 'confirmed')
         AND b.check_in >= $2
         AND b.deposit_amount > 0
         AND b.deposit_amount > COALESCE((
           SELECT SUM(CASE WHEN p.payment_type = 'refund' THEN -p.amount ELSE p.amount END)
           FROM payments p
           WHERE p.booking_id = b.id AND p.status = 'completed'
         ), 0)`,
      [propertyId, today],
    );

    const next7 = await this.nextSevenDays(propertyId, today);

    const bookingCountResult = await this.dataSource.query(
      `SELECT COUNT(*) AS cnt
       FROM bookings
       WHERE property_id = $1
         AND status NOT IN ('cancelled', 'no_show')
         AND created_at >= $2::date`,
      [propertyId, monthStart],
    );
    const totalBookings = parseInt(bookingCountResult[0]?.cnt || '0', 10);

    const sourcesResult = await this.dataSource.query(
      `SELECT source, COUNT(*) AS count,
              COALESCE(SUM(total_price), 0) AS revenue
       FROM bookings
       WHERE property_id = $1
         AND status NOT IN ('cancelled', 'no_show')
         AND created_at >= $2::date
       GROUP BY source
       ORDER BY count DESC`,
      [propertyId, monthStart],
    );

    const recentBookings = await this.dataSource.query(
      `SELECT
        b.id, b.reference_number, b.check_in::text AS check_in, b.check_out::text AS check_out,
        b.status, b.total_price, b.source, b.created_at,
        g.first_name, g.last_name,
        r.name AS room_name
       FROM bookings b
       LEFT JOIN guests g ON b.guest_id = g.id
       LEFT JOIN rooms r ON b.room_id = r.id
       WHERE b.property_id = $1
       ORDER BY b.created_at DESC
       LIMIT 10`,
      [propertyId],
    );

    const arrivals = arrivalRows.map(toTodayItem);
    const departures = departureRows.map(toTodayItem);
    const guestName = (a: { first_name?: string | null; last_name?: string | null }) =>
      [a.first_name, a.last_name].filter(Boolean).join(' ') || 'Unknown';

    const result: DashboardResult = {
      property: { id: property.id, name: property.name },
      kpis: {
        occupancy_rate: occupancyRate,
        revenue_mtd: canViewMoney ? revenueMtd : null,
        todays_checkins: arrivals.length,
        todays_checkouts: departures.length,
        total_bookings: totalBookings,
      },
      revenue: canViewMoney
        ? { amount: revenueMtd, periodStart: monthStart, periodEnd: today, basis: 'payments_received' }
        : null,
      today: {
        date: today,
        arrivals,
        departures,
        inHouse: inHouseRows.map(toTodayItem),
      },
      next7,
      attention: {
        pendingDeposits: parseInt(pendingDepositsResult[0]?.cnt || '0', 10),
        unpaidInHouse,
        roomsToClean: notReadyRoomIds.size,
      },
      todays_activity: [
        ...arrivalRows.map((a) => ({
          bookingId: a.id,
          reference: a.reference_number,
          guestName: guestName(a),
          roomName: a.room_name,
          type: 'check_in' as const,
          status: a.status,
        })),
        ...departureRows.map((a) => ({
          bookingId: a.id,
          reference: a.reference_number,
          guestName: guestName(a),
          roomName: a.room_name,
          type: 'check_out' as const,
          status: a.status,
        })),
      ],
      booking_sources: sourcesResult.map((s: any) => ({
        source: s.source,
        count: parseInt(s.count, 10),
        revenue: canViewMoney ? parseFloat(s.revenue) : null,
      })),
      recent_bookings: recentBookings.map((b: any) => ({
        id: b.id,
        reference: b.reference_number,
        guestName: guestName(b),
        roomName: b.room_name,
        checkIn: b.check_in,
        checkOut: b.check_out,
        status: b.status,
        totalPrice: canViewMoney ? parseFloat(b.total_price) : null,
        source: b.source,
      })),
    };

    await this.cache.set(cacheKey, result, 30);
    return show(result);
  }

  private async roomsNeedingClean(propertyId: string, today: string): Promise<Set<string>> {
    const rows = await this.dataSource.query(
      `SELECT DISTINCT room_id
       FROM housekeeping_tasks
       WHERE property_id = $1
         AND task_type = 'checkout_clean'
         AND status IN ('pending', 'in_progress')
         AND due_date <= $2
         AND room_id IS NOT NULL`,
      [propertyId, today],
    );
    return new Set<string>(rows.map((r: { room_id: string }) => r.room_id));
  }

  private async nextSevenDays(propertyId: string, today: string) {
    const totalRoomsRows = await this.dataSource.query(
      `SELECT COUNT(*) AS cnt FROM rooms WHERE property_id = $1 AND is_active = true`,
      [propertyId],
    );
    const totalRooms = parseInt(totalRoomsRows[0]?.cnt || '0', 10);

    const rows = await this.dataSource.query(
      `SELECT ra.date::text AS date, COUNT(*) AS occupied
       FROM room_availability ra
       JOIN rooms r ON ra.room_id = r.id
       WHERE r.property_id = $1
         AND r.is_active = true
         AND ra.status = 'booked'
         AND ra.date >= $2 AND ra.date <= $3
       GROUP BY ra.date`,
      [propertyId, today, addDays(today, 6)],
    );
    const occupiedByDate = new Map<string, number>(rows.map((r: { date: string; occupied: string }) => [r.date, parseInt(r.occupied, 10)]));
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(today, i);
      return { date, occupied: occupiedByDate.get(date) ?? 0, totalRooms };
    });
  }

  async getPortfolioOverview(userId: string) {
    const properties = await this.listForUser(userId);
    if (properties.length === 0) return { properties: [], totals: { revenue_mtd: 0, total_bookings: 0, avg_occupancy: 0 } };

    const byToday = new Map<string, string[]>();
    for (const p of properties) {
      const day = todayIn(p.timezone);
      byToday.set(day, [...(byToday.get(day) ?? []), p.id]);
    }

    const revenueMap = new Map<string, number>();
    const bookingMap = new Map<string, number>();
    const occMap = new Map<string, { booked: number; total: number }>();
    const checkinMap = new Map<string, number>();

    for (const [today, ids] of byToday) {
      const monthStart = today.slice(0, 7) + '-01';

      const revenueRows = await this.dataSource.query(
        `SELECT p.property_id, COALESCE(SUM(p.amount), 0) AS revenue
         FROM payments p
         WHERE p.property_id = ANY($1)
           AND p.status = 'completed'
           AND p.payment_type != 'refund'
           AND p.paid_at >= $2::date
           AND p.paid_at < ($3::date + INTERVAL '1 day')
         GROUP BY p.property_id`,
        [ids, monthStart, today],
      );
      revenueRows.forEach((r: any) => revenueMap.set(r.property_id, parseFloat(r.revenue)));

      const bookingRows = await this.dataSource.query(
        `SELECT property_id, COUNT(*) AS cnt
         FROM bookings
         WHERE property_id = ANY($1)
           AND status NOT IN ('cancelled', 'no_show')
           AND created_at >= $2::date
         GROUP BY property_id`,
        [ids, monthStart],
      );
      bookingRows.forEach((r: any) => bookingMap.set(r.property_id, parseInt(r.cnt, 10)));

      const occupancyRows = await this.dataSource.query(
        `SELECT r.property_id,
                COUNT(CASE WHEN ra.status = 'booked' THEN 1 END) AS booked,
                COUNT(*) AS total
         FROM room_availability ra
         JOIN rooms r ON ra.room_id = r.id
         WHERE r.property_id = ANY($1)
           AND ra.date BETWEEN $2 AND $3
         GROUP BY r.property_id`,
        [ids, monthStart, today],
      );
      occupancyRows.forEach((r: any) =>
        occMap.set(r.property_id, { booked: parseInt(r.booked, 10), total: parseInt(r.total, 10) }),
      );

      const checkinsRows = await this.dataSource.query(
        `SELECT property_id, COUNT(*) AS cnt
         FROM bookings
         WHERE property_id = ANY($1)
           AND status = ANY($3)
           AND check_in = $2
         GROUP BY property_id`,
        [ids, today, ARRIVAL_STATUSES],
      );
      checkinsRows.forEach((r: any) => checkinMap.set(r.property_id, parseInt(r.cnt, 10)));
    }

    const propertyData = properties.map((prop) => {
      const occ = occMap.get(prop.id);
      const occupancy = occ && occ.total > 0 ? Math.round((occ.booked / occ.total) * 1000) / 10 : 0;
      return {
        id: prop.id,
        name: prop.name,
        revenue_mtd: revenueMap.get(prop.id) || 0,
        bookings_mtd: bookingMap.get(prop.id) || 0,
        occupancy_rate: occupancy,
        todays_checkins: checkinMap.get(prop.id) || 0,
      };
    });

    const totalRevenue = propertyData.reduce((s, p) => s + p.revenue_mtd, 0);
    const totalBookings = propertyData.reduce((s, p) => s + p.bookings_mtd, 0);
    const avgOccupancy = propertyData.length > 0
      ? Math.round(propertyData.reduce((s, p) => s + p.occupancy_rate, 0) / propertyData.length * 10) / 10
      : 0;

    return {
      properties: propertyData,
      totals: {
        revenue_mtd: totalRevenue,
        total_bookings: totalBookings,
        avg_occupancy: avgOccupancy,
        todays_checkins: propertyData.reduce((s, p) => s + p.todays_checkins, 0),
      },
    };
  }

  async getBookingSettings(propertyId: string) {
    const property = await this.propertiesRepository.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');
    return {
      min_stay_nights: property.min_stay_nights,
      max_stay_nights: property.max_stay_nights,
      advance_booking_days: property.advance_booking_days,
      deposit_required: property.deposit_required,
      deposit_percentage: Number(property.deposit_percentage),
      cancellation_policy: property.cancellation_policy,
    };
  }

  async updateBookingSettings(propertyId: string, dto: UpdateBookingSettingsDto) {
    const property = await this.propertiesRepository.findOne({
      where: { id: propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');
    Object.assign(property, dto);
    const saved = await this.propertiesRepository.save(property);
    return this.getBookingSettings(saved.id);
  }

  private async generateUniqueSlug(
    name: string,
    ignorePropertyId?: string,
  ): Promise<string> {
    const base = slugify(name);
    let candidate = base;
    let suffix = 2;
    while (await this.slugTaken(candidate, ignorePropertyId)) {
      candidate = `${base}-${suffix++}`;
    }
    return candidate;
  }

  private async slugTaken(
    slug: string,
    ignorePropertyId?: string,
  ): Promise<boolean> {
    const existing = await this.propertiesRepository.findOne({
      where: { slug },
    });
    if (!existing) return false;
    return existing.id !== ignorePropertyId;
  }
}
