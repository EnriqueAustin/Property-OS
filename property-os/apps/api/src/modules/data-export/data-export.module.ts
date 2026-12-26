import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '../bookings/entities/booking.entity';
import { Guest } from '../bookings/entities/guest.entity';
import { Invoice } from '../payments/entities/invoice.entity';
import { Payment } from '../payments/entities/payment.entity';
import { Room } from '../inventory/entities/room.entity';
import { Enquiry } from '../enquiries/entities/enquiry.entity';
import { EnquiryQuote } from '../enquiries/entities/enquiry-quote.entity';
import { PropertiesModule } from '../properties/properties.module';
import { AuditModule } from '../audit/audit.module';
import { DataExportService } from './data-export.service';
import { DataExportController } from './data-export.controller';

/**
 * Tenant data export / offboarding. PropertiesModule is imported so the
 * PropertyUser repository is in scope for PropertyGuard; AuditModule provides
 * the audit log for each export.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Booking, Guest, Invoice, Payment, Room, Enquiry, EnquiryQuote]),
    PropertiesModule,
    AuditModule,
  ],
  providers: [DataExportService],
  controllers: [DataExportController],
  exports: [DataExportService],
})
export class DataExportModule {}
