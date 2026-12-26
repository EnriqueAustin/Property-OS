import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { BookingsModule } from '../bookings/bookings.module';
import { GuestAccessModule } from '../bookings/guest-access/guest-access.module';
import { GuestsModule } from '../guests/guests.module';
import { RoomType } from '../inventory/entities/room-type.entity';
import { EmailProvider } from '../notifications/providers/email.provider';
import { Property } from '../properties/entities/property.entity';
import { Enquiry } from './entities/enquiry.entity';
import { EnquiryQuote } from './entities/enquiry-quote.entity';
import { EnquiriesController } from './enquiries.controller';
import { EnquiriesService } from './enquiries.service';
import { PublicEnquiriesController } from './public-enquiries.controller';
import { QuotesService } from './quotes.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Enquiry, EnquiryQuote, Property, RoomType]),
    BookingsModule,
    GuestAccessModule,
    GuestsModule,
    AuditModule,
  ],
  controllers: [EnquiriesController, PublicEnquiriesController],
  providers: [EnquiriesService, QuotesService, EmailProvider],
})
export class EnquiriesModule {}
