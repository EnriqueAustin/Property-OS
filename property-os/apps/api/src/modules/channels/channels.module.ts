import { AlertsModule } from '../alerts/alerts.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChannelsService } from './channels.service';
import { ChannelsSyncService } from './channels-sync.service';
import { ChannelsEventListener } from './channels-event.listener';
import { ICalService } from './ical.service';
import { ChannelsController } from './channels.controller';
import { Channel } from './entities/channel.entity';
import { ChannelMapping } from './entities/channel-mapping.entity';
import { SyncLog } from './entities/sync-log.entity';
import { ChannexRevision } from './entities/channex-revision.entity';
import { PropertiesModule } from '../properties/properties.module';
import { BookingsModule } from '../bookings/bookings.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PricingModule } from '../pricing/pricing.module';
import { ICalChannelProvider } from './providers/ical.provider';
import { BookingComProvider } from './providers/booking-com.provider';
import { AirbnbProvider } from './providers/airbnb.provider';
import { ChannelProviderRegistry } from './providers/channel-provider.registry';
import { ChannexClient } from './channex/channex.client';
import { ChannexService } from './channex/channex.service';
import { ChannexController } from './channex/channex.controller';
import { ChannexEventListener } from './channex/channex-event.listener';

@Module({
  imports: [
    TypeOrmModule.forFeature([Channel, ChannelMapping, SyncLog, ChannexRevision]),
    PropertiesModule,
    BookingsModule,
    InventoryModule,
    PricingModule,
    AlertsModule,
  ],
  providers: [
    ChannelsService,
    ChannelsSyncService,
    ChannelsEventListener,
    ICalService,
    ICalChannelProvider,
    BookingComProvider,
    AirbnbProvider,
    ChannelProviderRegistry,
    ChannexClient,
    ChannexService,
    ChannexEventListener,
  ],
  controllers: [ChannelsController, ChannexController],
  exports: [ChannelsService, ICalService, ChannelProviderRegistry, ChannexService],
})
export class ChannelsModule {}
