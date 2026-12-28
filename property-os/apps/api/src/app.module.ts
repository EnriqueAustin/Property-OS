import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ServeStaticModule } from '@nestjs/serve-static';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { join } from 'path';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { FeaturesController } from './modules/features/features.controller';
import { AuthModule } from './modules/auth/auth.module';
import { PropertiesModule } from './modules/properties/properties.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AuditModule } from './modules/audit/audit.module';
import { ChannelsModule } from './modules/channels/channels.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { HousekeepingModule } from './modules/housekeeping/housekeeping.module';
import { User } from './modules/users/entities/user.entity';
import { RefreshToken } from './modules/users/entities/refresh-token.entity';
import { Property } from './modules/properties/entities/property.entity';
import { PropertyUser } from './modules/properties/entities/property-user.entity';
import { RoomType } from './modules/inventory/entities/room-type.entity';
import { RoomAmenity } from './modules/inventory/entities/room-amenity.entity';
import { Room } from './modules/inventory/entities/room.entity';
import { RoomAvailability } from './modules/inventory/entities/room-availability.entity';
import { RatePeriod } from './modules/inventory/entities/rate-period.entity';
import { RatePlan } from './modules/inventory/entities/rate-plan.entity';
import { Booking } from './modules/bookings/entities/booking.entity';
import { Guest } from './modules/bookings/entities/guest.entity';
import { Payment } from './modules/payments/entities/payment.entity';
import { PaymentSettings } from './modules/payments/entities/payment-settings.entity';
import { Refund } from './modules/payments/entities/refund.entity';
import { Invoice } from './modules/payments/entities/invoice.entity';
import { Notification } from './modules/notifications/entities/notification.entity';
import { NotificationSettings } from './modules/notifications/entities/notification-settings.entity';
import { EmailTemplate } from './modules/notifications/entities/email-template.entity';
import { AuditLog } from './modules/audit/entities/audit-log.entity';
import { Channel } from './modules/channels/entities/channel.entity';
import { ChannelMapping } from './modules/channels/entities/channel-mapping.entity';
import { SyncLog } from './modules/channels/entities/sync-log.entity';
import { PricingRule } from './modules/pricing/entities/pricing-rule.entity';
import { HousekeepingTask } from './modules/housekeeping/entities/housekeeping-task.entity';
import { GuestConsent } from './modules/guests/entities/guest-consent.entity';
import { DataRetentionSettings } from './modules/guests/entities/data-retention-settings.entity';
import { ErasureRequest } from './modules/guests/entities/erasure-request.entity';
import { GuestsModule } from './modules/guests/guests.module';
import { SmartAlert } from './modules/alerts/entities/smart-alert.entity';
import { AlertSettings } from './modules/alerts/entities/alert-settings.entity';
import { AlertsModule } from './modules/alerts/alerts.module';
import { FolioItem } from './modules/frontdesk/entities/folio-item.entity';
import { FrontdeskModule } from './modules/frontdesk/frontdesk.module';
import { PromoCode } from './modules/promos/entities/promo-code.entity';
import { PromosModule } from './modules/promos/promos.module';
import { Review } from './modules/reviews/entities/review.entity';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { Package } from './modules/packages/entities/package.entity';
import { BookingPackage } from './modules/packages/entities/booking-package.entity';
import { PackagesModule } from './modules/packages/packages.module';
import { TourismLevySettings } from './modules/tourism-levy/entities/tourism-levy-settings.entity';
import { TourismLevyRecord } from './modules/tourism-levy/entities/tourism-levy-record.entity';
import { TourismLevyModule } from './modules/tourism-levy/tourism-levy.module';
import { AccountingModule } from './modules/accounting/accounting.module';
import { AbandonedBooking } from './modules/bookings/entities/abandoned-booking.entity';
import { AccountingConnection } from './modules/accounting/entities/accounting-connection.entity';
import { AccountingMapping } from './modules/accounting/entities/accounting-mapping.entity';
import { AccountingSyncLog } from './modules/accounting/entities/accounting-sync-log.entity';
import { CacheModule } from './common/cache/cache.module';
import { PropertyGuardModule } from './common/guards/property-guard.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { throttlerConfig } from './common/throttler/throttler.config';
import { SentryModule } from '@sentry/nestjs/setup';
import { LoggingModule } from './common/logging/logging.module';
import { HealthModule } from './modules/health/health.module';
import { AdminModule } from './modules/admin/admin.module';
import { LocksModule } from './common/locks/locks.module';
import { StorageModule } from './modules/storage/storage.module';
import { QueueModule } from './modules/queue/queue.module';
import { BillingModule } from './modules/billing/billing.module';
import { CsrfGuard } from './modules/auth/guards/csrf.guard';
import { GuestAccessModule } from './modules/bookings/guest-access/guest-access.module';
import { EnquiriesModule } from './modules/enquiries/enquiries.module';
import { DataExportModule } from './modules/data-export/data-export.module';
import { BookingImportModule } from './modules/booking-import/booking-import.module';
import { databaseSsl } from './config/database';
import { envValidationSchema } from './config/env.validation';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      // Fail fast at boot if required env vars are missing/invalid (audit P1).
      validationSchema: envValidationSchema,
      validationOptions: {
        // Report every problem at once rather than one at a time.
        abortEarly: false,
      },
    }),
    // Structured JSON logging + request IDs (audit P1). Imported first so the
    // app logger is available everywhere.
    LoggingModule,
    // Sentry request context + performance tracing (no-op unless SENTRY_DSN is
    // set; Sentry.init runs in common/logging/instrument.ts, imported by main).
    SentryModule.forRoot(),
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot(throttlerConfig),
    ServeStaticModule.forRoot({
      rootPath: join(process.cwd(), 'uploads'),
      serveRoot: '/uploads',
      serveStaticOptions: {
        index: false,
        // Harden user-uploaded content served from the API origin (audit S8).
        // Uploads are magic-byte validated to be genuine images, but we still
        // prevent MIME sniffing and any HTML/script execution if a file is ever
        // interpreted as a document.
        setHeaders: (res: any) => {
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
          res.setHeader('Content-Disposition', 'inline');
          // The web app runs on another origin and shows these photos.
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        },
      },
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('DB_HOST'),
        port: configService.get<number>('DB_PORT'),
        username: configService.get<string>('DB_USER'),
        password: configService.get<string>('DB_PASSWORD'),
        database: configService.get<string>('DB_NAME'),
        // Pick up every entity registered via TypeOrmModule.forFeature across
        // feature modules, so the hand-maintained list below can't drift out of
        // sync (audit P1). The explicit list is retained as a safety net for
        // any entity that isn't registered through forFeature.
        autoLoadEntities: true,
        entities: [
          User,
          RefreshToken,
          Property,
          PropertyUser,
          RoomType,
          RoomAmenity,
          Room,
          RoomAvailability,
          RatePeriod,
          RatePlan,
          Booking,
          Guest,
          Payment,
          PaymentSettings,
          Refund,
          Invoice,
          Notification,
          NotificationSettings,
          EmailTemplate,
          AuditLog,
          Channel,
          ChannelMapping,
          SyncLog,
          PricingRule,
          HousekeepingTask,
          GuestConsent,
          DataRetentionSettings,
          ErasureRequest,
          SmartAlert,
          AlertSettings,
          FolioItem,
          PromoCode,
          Review,
          Package,
          BookingPackage,
          TourismLevySettings,
          TourismLevyRecord,
          AccountingConnection,
          AccountingMapping,
          AccountingSyncLog,
          AbandonedBooking,
        ],
        synchronize: false,
        // With more than one instance, migrations race on boot: run them as a release step instead.
        migrationsRun: String(configService.get('DB_MIGRATIONS_RUN')) === 'true',
        ssl: databaseSsl(),
        // Load every migration by glob so new files (AddRoomPhotos,
        // AddBookingMode, PII encryption, erasure requests, …) register
        // automatically instead of having to be hand-listed here (audit P1).
        migrations: [join(__dirname, 'migrations', '*{.ts,.js}')],
        extra: {
          max: parseInt(configService.get<string>('DB_POOL_MAX') || '20', 10),
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
        },
      }),
      inject: [ConfigService],
    }),
    CacheModule,
    LocksModule,
    StorageModule,
    QueueModule.forRoot(),
    HealthModule,
    PropertyGuardModule,
    AuthModule,
    PropertiesModule,
    InventoryModule,
    BookingsModule,
    PaymentsModule,
    NotificationsModule,
    AuditModule,
    ChannelsModule,
    PricingModule,
    HousekeepingModule,
    GuestsModule,
    AlertsModule,
    FrontdeskModule,
    PromosModule,
    ReviewsModule,
    PackagesModule,
    TourismLevyModule,
    AccountingModule,
    AdminModule,
    BillingModule,
    GuestAccessModule,
    EnquiriesModule,
    DataExportModule,
    BookingImportModule,
  ],
  controllers: [AppController, FeaturesController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
  ],
})
export class AppModule {}
