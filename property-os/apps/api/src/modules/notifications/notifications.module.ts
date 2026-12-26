import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { NotificationsAutomationService } from './notifications-automation.service';
import { NotificationsEventsListener } from './notifications-events.listener';
import { NotificationsController } from './notifications.controller';
import { WhatsappWebhookController } from './whatsapp-webhook.controller';
import { Notification } from './entities/notification.entity';
import { NotificationSettings } from './entities/notification-settings.entity';
import { EmailTemplate } from './entities/email-template.entity';
import { GuestConsent } from '../guests/entities/guest-consent.entity';
import { EmailProvider } from './providers/email.provider';
import { WhatsappProvider } from './providers/whatsapp.provider';
import { EmailTemplatesService } from './email-templates.service';
import { BookingsModule } from '../bookings/bookings.module';
import { PropertiesModule } from '../properties/properties.module';
import { AlertsModule } from '../alerts/alerts.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Notification,
      NotificationSettings,
      EmailTemplate,
      GuestConsent,
    ]),
    BookingsModule,
    PropertiesModule,
    AlertsModule,
  ],
  providers: [
    NotificationsService,
    NotificationsAutomationService,
    NotificationsEventsListener,
    EmailProvider,
    WhatsappProvider,
    EmailTemplatesService,
  ],
  controllers: [NotificationsController, WhatsappWebhookController],
  exports: [NotificationsService, EmailTemplatesService, EmailProvider],
})
export class NotificationsModule {}
