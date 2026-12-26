import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RoomType } from '../inventory/entities/room-type.entity';
import { Room } from '../inventory/entities/room.entity';
import { RoomAvailability } from '../inventory/entities/room-availability.entity';
import { PricingRule } from './entities/pricing-rule.entity';
import { PricingService } from './pricing.service';
import { PricingController, PricingPortfolioController } from './pricing.controller';
import { PropertiesModule } from '../properties/properties.module';
import { PropertyUser } from '../properties/entities/property-user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([PricingRule, PropertyUser, RoomType, Room, RoomAvailability]),
    PropertiesModule,
  ],
  controllers: [PricingController, PricingPortfolioController],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
