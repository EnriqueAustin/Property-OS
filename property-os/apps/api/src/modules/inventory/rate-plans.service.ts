import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RatePlan } from './entities/rate-plan.entity';
import { RoomType } from './entities/room-type.entity';
import { CreateRatePlanDto, UpdateRatePlanDto } from './dto/rate-plan.dto';

@Injectable()
export class RatePlansService {
  constructor(
    @InjectRepository(RatePlan)
    private ratePlansRepo: Repository<RatePlan>,
    @InjectRepository(RoomType)
    private roomTypesRepo: Repository<RoomType>,
  ) {}

  private async assertRoomTypeInProperty(propertyId: string, roomTypeId: string) {
    const rt = await this.roomTypesRepo.findOne({
      where: { id: roomTypeId, property_id: propertyId },
    });
    if (!rt) throw new BadRequestException('Room type does not belong to this property');
  }

  async list(propertyId: string, roomTypeId?: string): Promise<RatePlan[]> {
    const where: any = { property_id: propertyId };
    if (roomTypeId) where.room_type_id = roomTypeId;
    return this.ratePlansRepo.find({ where, order: { sort_order: 'ASC', name: 'ASC' } });
  }

  async getOne(propertyId: string, ratePlanId: string): Promise<RatePlan> {
    const rp = await this.ratePlansRepo.findOne({ where: { id: ratePlanId, property_id: propertyId } });
    if (!rp) throw new NotFoundException('Rate plan not found');
    return rp;
  }

  async create(propertyId: string, dto: CreateRatePlanDto): Promise<RatePlan> {
    await this.assertRoomTypeInProperty(propertyId, dto.room_type_id);
    // The DTO whitelist already strips id/property_id; the explicit property_id wins anyway.
    const rp = this.ratePlansRepo.create({ ...dto, property_id: propertyId });
    return this.ratePlansRepo.save(rp);
  }

  async update(propertyId: string, ratePlanId: string, dto: UpdateRatePlanDto): Promise<RatePlan> {
    const rp = await this.getOne(propertyId, ratePlanId);
    if (dto.room_type_id) await this.assertRoomTypeInProperty(propertyId, dto.room_type_id);
    Object.assign(rp, dto);
    return this.ratePlansRepo.save(rp);
  }

  async remove(propertyId: string, ratePlanId: string): Promise<void> {
    const rp = await this.getOne(propertyId, ratePlanId);
    await this.ratePlansRepo.remove(rp);
  }

  async getActiveForRoomType(propertyId: string, roomTypeId: string): Promise<RatePlan[]> {
    return this.ratePlansRepo.find({
      where: { property_id: propertyId, room_type_id: roomTypeId, is_active: true },
      order: { sort_order: 'ASC' },
    });
  }
}
