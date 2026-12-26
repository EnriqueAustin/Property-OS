import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { Booking } from '../entities/booking.entity';
import { GuestAccessToken } from './entities/guest-access-token.entity';
import { GuestAccessService } from './guest-access.service';
import { GuestAccessController } from './guest-access.controller';
import { GuestSessionGuard } from './guest-session.guard';
import { EmailProvider } from '../../notifications/providers/email.provider';

/**
 * Magic-link guest access (audit S4). Self-contained so it can be imported by
 * AppModule without touching BookingsModule. The sensitive guest-portal routes
 * live on controllers in other modules but are protected by the dependency-free
 * {@link GuestSessionGuard}, which needs no provider wiring.
 */
@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([Booking, GuestAccessToken]),
    JwtModule.register({}),
  ],
  providers: [GuestAccessService, GuestSessionGuard, EmailProvider],
  controllers: [GuestAccessController],
  exports: [GuestAccessService],
})
export class GuestAccessModule {}
