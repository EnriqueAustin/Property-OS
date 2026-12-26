import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ChannelsModule } from '../channels/channels.module';
import { BookingImportController } from './booking-import.controller';
import { BookingImportService } from './booking-import.service';

@Module({
  imports: [AuditModule, ChannelsModule],
  providers: [BookingImportService],
  controllers: [BookingImportController],
})
export class BookingImportModule {}
