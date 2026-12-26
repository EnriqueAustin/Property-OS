import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RoomType } from '../inventory/entities/room-type.entity';
import { Room } from '../inventory/entities/room.entity';
import {
  AvailabilityStatus,
  RoomAvailability,
} from '../inventory/entities/room-availability.entity';
import { PricingRule, PricingRuleType } from './entities/pricing-rule.entity';
import { CreatePricingRuleDto, UpdatePricingRuleDto, BulkCreatePricingRuleDto } from './dto/pricing-rule.dto';

@Injectable()
export class PricingService {
  constructor(
    @InjectRepository(PricingRule)
    private rulesRepo: Repository<PricingRule>,
    @InjectRepository(RoomType)
    private roomTypesRepo: Repository<RoomType>,
    @InjectRepository(Room)
    private roomsRepo: Repository<Room>,
    @InjectRepository(RoomAvailability)
    private availabilityRepo: Repository<RoomAvailability>,
  ) {}

  /** The room type (if any) must belong to the property the rule is created on. */
  private async assertRoomTypeInProperty(propertyId: string, roomTypeId?: string | null) {
    if (!roomTypeId) return;
    const rt = await this.roomTypesRepo.findOne({
      where: { id: roomTypeId, property_id: propertyId },
    });
    if (!rt) throw new BadRequestException('Room type does not belong to this property');
  }

  /** Each rule type needs its own trigger parameter, otherwise it is inert. */
  private assertTriggerParams(r: {
    rule_type?: PricingRuleType;
    days_before_checkin?: number | null;
    min_nights?: number | null;
    occupancy_threshold_percent?: number | null;
  }) {
    const missing = (v: unknown) => v === null || v === undefined;
    if (
      (r.rule_type === PricingRuleType.EARLY_BIRD ||
        r.rule_type === PricingRuleType.LAST_MINUTE) &&
      missing(r.days_before_checkin)
    ) {
      throw new BadRequestException(`${r.rule_type} rules require days_before_checkin`);
    }
    if (r.rule_type === PricingRuleType.LENGTH_OF_STAY && missing(r.min_nights)) {
      throw new BadRequestException('length_of_stay rules require min_nights');
    }
    if (r.rule_type === PricingRuleType.OCCUPANCY && missing(r.occupancy_threshold_percent)) {
      throw new BadRequestException('occupancy rules require occupancy_threshold_percent');
    }
  }

  async create(propertyId: string, dto: CreatePricingRuleDto): Promise<PricingRule> {
    await this.assertRoomTypeInProperty(propertyId, dto.room_type_id);
    this.assertTriggerParams(dto);
    const rule = this.rulesRepo.create({ ...dto, property_id: propertyId });
    return this.rulesRepo.save(rule);
  }

  list(propertyId: string): Promise<PricingRule[]> {
    return this.rulesRepo.find({
      where: { property_id: propertyId },
      relations: ['room_type'],
      order: { priority: 'DESC', created_at: 'ASC' },
    });
  }

  async update(
    ruleId: string,
    propertyId: string,
    dto: UpdatePricingRuleDto,
  ): Promise<PricingRule> {
    const rule = await this.rulesRepo.findOne({
      where: { id: ruleId, property_id: propertyId },
    });
    if (!rule) throw new NotFoundException('Pricing rule not found');
    await this.assertRoomTypeInProperty(propertyId, dto.room_type_id);
    Object.assign(rule, dto);
    this.assertTriggerParams(rule);
    return this.rulesRepo.save(rule);
  }

  async remove(ruleId: string, propertyId: string): Promise<void> {
    const rule = await this.rulesRepo.findOne({
      where: { id: ruleId, property_id: propertyId },
    });
    if (!rule) throw new NotFoundException('Pricing rule not found');
    await this.rulesRepo.remove(rule);
  }

  async bulkCreate(dto: BulkCreatePricingRuleDto): Promise<PricingRule[]> {
    const { property_ids, ...ruleData } = dto;
    // Portfolio rules are always property-wide: a room type belongs to exactly
    // one property, so a room-type scope can never be valid across several.
    // The DTO has no room_type_id (forbidNonWhitelisted rejects it) and any
    // value that slips through is dropped here, so no cross-tenant room-type
    // reference can be stored (N6).
    const { room_type_id: _ignored, ...scoped } = ruleData as typeof ruleData & { room_type_id?: string };
    void _ignored;
    this.assertTriggerParams(scoped);
    const rules = property_ids.map((pid) =>
      this.rulesRepo.create({ ...scoped, room_type_id: null as any, property_id: pid, is_active: true }),
    );
    return this.rulesRepo.save(rules);
  }

  async listAcrossProperties(propertyIds: string[]): Promise<PricingRule[]> {
    if (propertyIds.length === 0) return [];
    return this.rulesRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.room_type', 'rt')
      .where('r.property_id IN (:...ids)', { ids: propertyIds })
      .orderBy('r.property_id', 'ASC')
      .addOrderBy('r.priority', 'DESC')
      .getMany();
  }

  async calculatePrice(
    propertyId: string,
    roomTypeId: string,
    basePrice: number,
    checkInDate: string,
    nightIndex: number,
    totalNights: number,
    occupancyPercent: number,
    roomId?: string,
  ): Promise<{ price: number; appliedRules: string[] }> {
    // A manual nightly price on the availability calendar wins over every
    // seasonal/rule-based price (B13).
    const override = await this.getNightPriceOverride(
      propertyId,
      roomTypeId,
      this.nightIso(checkInDate, nightIndex),
      roomId,
    );
    if (override !== null) {
      return { price: Math.max(0, Math.round(override * 100) / 100), appliedRules: ['price_override'] };
    }

    const rules = await this.rulesRepo.find({
      where: { property_id: propertyId, is_active: true },
      order: { priority: 'DESC' },
    });

    // Length-of-stay rules do not stack: only the most specific qualifying
    // one (highest min_nights; ties go to the higher-priority rule) applies.
    let bestLos: PricingRule | null = null;
    for (const r of rules) {
      if (r.rule_type !== PricingRuleType.LENGTH_OF_STAY) continue;
      if (r.room_type_id && r.room_type_id !== roomTypeId) continue;
      if (r.min_nights == null || totalNights < r.min_nights) continue;
      if (!bestLos || r.min_nights > (bestLos.min_nights as number)) bestLos = r;
    }

    // Callers pass 0 when they do not know the occupancy, so compute it here,
    // lazily and only when an occupancy rule is reached.
    let occupancy = occupancyPercent;
    let occupancyLoaded = occupancyPercent > 0;

    let price = basePrice;
    const appliedRules: string[] = [];
    const nightDate = new Date(checkInDate);
    nightDate.setDate(nightDate.getDate() + nightIndex);
    const dayOfWeek = nightDate.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 5 || dayOfWeek === 6;
    const daysUntilCheckin = Math.ceil(
      (new Date(checkInDate).getTime() - Date.now()) / 86400000,
    );

    for (const rule of rules) {
      if (rule.room_type_id && rule.room_type_id !== roomTypeId) continue;

      let applies = false;

      switch (rule.rule_type) {
        case PricingRuleType.WEEKEND:
          applies = isWeekend;
          break;
        case PricingRuleType.WEEKDAY:
          applies = !isWeekend;
          break;
        case PricingRuleType.LAST_MINUTE:
          applies =
            rule.days_before_checkin !== null &&
            daysUntilCheckin <= rule.days_before_checkin;
          break;
        case PricingRuleType.EARLY_BIRD:
          applies =
            rule.days_before_checkin !== null &&
            daysUntilCheckin >= rule.days_before_checkin;
          break;
        case PricingRuleType.LENGTH_OF_STAY:
          applies = bestLos !== null && rule.id === bestLos.id;
          break;
        case PricingRuleType.OCCUPANCY:
          if (rule.occupancy_threshold_percent == null) break;
          if (!occupancyLoaded) {
            occupancy = await this.getOccupancyPercent(propertyId, roomTypeId, nightDate);
            occupancyLoaded = true;
          }
          applies = occupancy >= rule.occupancy_threshold_percent;
          break;
      }

      if (applies) {
        price = Math.round(price * (1 + Number(rule.modifier_percent) / 100) * 100) / 100;
        appliedRules.push(rule.name);
      }
    }

    return { price: Math.max(0, Math.round(price * 100) / 100), appliedRules };
  }

  /** YYYY-MM-DD of night `index` of a stay starting on `checkIn` (UTC-safe). */
  private nightIso(checkIn: string, index: number): string {
    const d = new Date(`${checkIn.slice(0, 10)}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + index);
    return d.toISOString().slice(0, 10);
  }

  /**
   * room_availability.price_override for a night. With a roomId the room's own
   * override is used; for a room-type quote the override applies only when
   * every active room of the type carries the same override that night.
   */
  async getNightPriceOverride(
    propertyId: string,
    roomTypeId: string,
    date: string,
    roomId?: string,
  ): Promise<number | null> {
    const qb = this.availabilityRepo
      .createQueryBuilder('a')
      .innerJoin('a.room', 'r')
      .select('a.price_override', 'price_override')
      .where('r.property_id = :propertyId', { propertyId })
      .andWhere('a.date = :date', { date });
    if (roomId) {
      qb.andWhere('r.id = :roomId', { roomId });
    } else {
      qb.andWhere('r.room_type_id = :roomTypeId', { roomTypeId }).andWhere('r.is_active = true');
    }
    const rows: { price_override: string | number | null }[] = (await qb.getRawMany()) ?? [];
    if (!rows.length) return null;
    const values = rows.map((r) => (r.price_override == null ? null : Number(r.price_override)));
    if (values.some((v) => v === null)) return null;
    const first = values[0] as number;
    return values.every((v) => v === first) ? first : null;
  }

  /** Share of active rooms (of the room type) that are booked on a night. */
  async getOccupancyPercent(
    propertyId: string,
    roomTypeId: string,
    night: Date,
  ): Promise<number> {
    const date = [
      night.getFullYear(),
      String(night.getMonth() + 1).padStart(2, '0'),
      String(night.getDate()).padStart(2, '0'),
    ].join('-');
    const total = await this.roomsRepo.count({
      where: { property_id: propertyId, room_type_id: roomTypeId, is_active: true },
    });
    if (total === 0) return 0;
    const booked = await this.availabilityRepo
      .createQueryBuilder('a')
      .innerJoin('a.room', 'r')
      .where('r.property_id = :propertyId', { propertyId })
      .andWhere('r.room_type_id = :roomTypeId', { roomTypeId })
      .andWhere('r.is_active = true')
      .andWhere('a.date = :date', { date })
      .andWhere('a.status = :status', { status: AvailabilityStatus.BOOKED })
      .getCount();
    return Math.round((booked / total) * 10000) / 100;
  }
}
