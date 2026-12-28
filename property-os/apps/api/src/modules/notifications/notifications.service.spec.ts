import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { Notification } from './entities/notification.entity';
import { NotificationSettings } from './entities/notification-settings.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Property } from '../properties/entities/property.entity';
import { EmailProvider } from './providers/email.provider';
import { WhatsappProvider } from './providers/whatsapp.provider';
import { GuestConsent } from '../guests/entities/guest-consent.entity';
import { EmailTemplatesService } from './email-templates.service';
import { AlertsService } from '../alerts/alerts.service';

const mockNotification = {
  id: 'notif-1',
  property_id: 'prop-1',
  booking_id: 'book-1',
  channel: 'email',
  template: 'booking_confirmation',
  recipient_type: 'guest',
  recipient_email: 'guest@example.com',
  subject: 'Booking Confirmed',
  body: '<p>Your booking is confirmed</p>',
  status: 'sent',
  sent_at: new Date(),
};

const mockBooking = {
  id: 'book-1',
  property_id: 'prop-1',
  reference_number: 'POS-2026-0001',
  check_in: '2026-06-01',
  check_out: '2026-06-04',
  nights: 3,
  total_price: 6600,
  currency: 'ZAR',
  special_requests: null,
  guest: {
    first_name: 'Sarah',
    last_name: 'Jones',
    email: 'sarah@example.com',
    phone: '+27821111111',
  },
  room: { name: 'Ocean View 1', room_type: { name: 'Deluxe' } },
};

const mockProperty = {
  id: 'prop-1',
  name: 'Seaside Guesthouse',
  email: 'info@seaside.co.za',
  check_in_time: '14:00',
  check_out_time: '10:00',
};

const mockNotifRepo = {
  create: jest.fn((dto) => dto),
  save: jest.fn((entity) => Promise.resolve({ id: 'notif-new', ...entity })),
  findOne: jest.fn(),
  createQueryBuilder: jest.fn(),
  find: jest.fn(),
};

const mockSettingsRepo = {
  findOne: jest.fn(),
  create: jest.fn((dto) => dto),
  save: jest.fn((entity) => Promise.resolve(entity)),
};

const mockBookingsRepo = {
  findOne: jest.fn(),
};

const mockPropertiesRepo = {
  findOne: jest.fn(),
};

const mockEmailProvider = {
  send: jest.fn().mockResolvedValue({ success: true, providerRef: 'ref-1' }),
};

const mockWhatsappProvider = {
  send: jest.fn().mockResolvedValue({ success: true, providerRef: 'wa-1' }),
};

const mockConsentRepo = {
  findOne: jest.fn(),
};

const mockAlerts = { raiseAlert: jest.fn().mockResolvedValue(undefined) };

// By default no custom template exists, so renderTemplate returns the fallback.
const mockTemplates = {
  renderTemplate: jest.fn((_p: string, _t: string, _v: any, fallback: any) => Promise.resolve(fallback)),
};

describe('NotificationsService', () => {
  let service: NotificationsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: getRepositoryToken(Notification), useValue: mockNotifRepo },
        { provide: getRepositoryToken(NotificationSettings), useValue: mockSettingsRepo },
        { provide: getRepositoryToken(Booking), useValue: mockBookingsRepo },
        { provide: getRepositoryToken(Property), useValue: mockPropertiesRepo },
        { provide: getRepositoryToken(GuestConsent), useValue: mockConsentRepo },
        { provide: EmailProvider, useValue: mockEmailProvider },
        { provide: WhatsappProvider, useValue: mockWhatsappProvider },
        { provide: EmailTemplatesService, useValue: mockTemplates },
        { provide: AlertsService, useValue: mockAlerts },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
    jest.clearAllMocks();
  });

  describe('listForProperty', () => {
    it('should return paginated notifications', async () => {
      const qb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[mockNotification], 1]),
      };
      mockNotifRepo.createQueryBuilder.mockReturnValue(qb);

      const result = await service.listForProperty('prop-1', { page: 1, limit: 20 });

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });

    it('should filter by status', async () => {
      const qb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      };
      mockNotifRepo.createQueryBuilder.mockReturnValue(qb);

      await service.listForProperty('prop-1', { status: 'failed' });

      expect(qb.andWhere).toHaveBeenCalledWith('n.status = :status', { status: 'failed' });
    });
  });

  describe('resend', () => {
    it('should resend an email notification', async () => {
      mockNotifRepo.findOne.mockResolvedValue({
        ...mockNotification,
        channel: 'email',
      });

      const result = await service.resend('notif-1', 'prop-1');

      expect(mockEmailProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'guest@example.com',
          subject: 'Booking Confirmed',
        }),
      );
      expect(mockNotifRepo.save).toHaveBeenCalled();
    });

    it('should throw NotFoundException for unknown notification', async () => {
      mockNotifRepo.findOne.mockResolvedValue(null);

      await expect(service.resend('unknown', 'prop-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('email results', () => {
    const send = () =>
      service.sendEmail('prop-1', 'book-1', 'pre_arrival' as any, 'guest' as any, 'g@example.com', 'Hi', '<p>Hi</p>');

    it('stays waiting while the email is queued, until the queue reports back', async () => {
      mockEmailProvider.send.mockResolvedValueOnce({ success: true, queued: true });
      expect((await send()).status).toBe('pending');
      expect(mockEmailProvider.send).toHaveBeenCalledWith(expect.objectContaining({ notificationId: 'notif-new' }));

      mockNotifRepo.findOne.mockResolvedValueOnce({ ...mockNotification, status: 'pending' });
      await service.recordEmailOutcome('notif-1', { success: true, providerRef: 'r' });
      expect(mockNotifRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'sent', provider_ref: 'r' }));
      expect(mockAlerts.raiseAlert).not.toHaveBeenCalled();
    });

    it('marks it failed and tells the owner when it cannot be delivered', async () => {
      mockEmailProvider.send.mockResolvedValueOnce({ success: false, error: 'Email is not configured' });
      expect((await send()).status).toBe('failed');
      expect(mockAlerts.raiseAlert).toHaveBeenCalledWith('prop-1', 'email_failed', expect.anything());
    });

    it('does not raise an alert about a failed alert email', async () => {
      mockNotifRepo.findOne.mockResolvedValueOnce({ ...mockNotification, template: 'smart_alert' });
      await service.recordEmailOutcome('notif-1', { success: false, error: 'x' });
      expect(mockAlerts.raiseAlert).not.toHaveBeenCalled();
    });
  });

  describe('onBookingCreated', () => {
    it('should send email and WhatsApp to guest plus alert to owner', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);
      // WhatsApp confirmation is opt-in (B22).
      mockSettingsRepo.findOne.mockResolvedValue({ whatsapp_booking_confirmation: true });

      await service.onBookingCreated('book-1');

      // email to guest + whatsapp to guest + email alert to owner = 6 saves (create + update each)
      expect(mockNotifRepo.save).toHaveBeenCalled();
      expect(mockEmailProvider.send).toHaveBeenCalled();
      expect(mockWhatsappProvider.send).toHaveBeenCalled();
    });
  });

  describe('a booking that is only held', () => {
    const sent = () => mockEmailProvider.send.mock.calls.map((c: unknown[]) => JSON.stringify(c)).join(' ');
    beforeEach(() => {
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);
      mockSettingsRepo.findOne.mockResolvedValue({ whatsapp_booking_confirmation: true });
      mockEmailProvider.send.mockClear();
      mockWhatsappProvider.send.mockClear();
    });

    it('asks for the deposit and never says confirmed', async () => {
      mockBookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: 'pending', source: 'direct', deposit_amount: 500, booked_at: new Date() });
      await service.onBookingCreated('book-1');
      expect(sent()).toContain('Deposit due');
      expect(sent()).toContain('500.00');
      expect(sent()).not.toContain('Booking Confirmed');
      expect(mockWhatsappProvider.send).not.toHaveBeenCalled();
    });

    it('sends the confirmation once it is confirmed, not a change notice', async () => {
      mockBookingsRepo.findOne.mockResolvedValue({ ...mockBooking, status: 'confirmed' });
      await service.onBookingModified('book-1', { status: { old: 'pending', new: 'confirmed' } });
      expect(sent()).toContain('Booking Confirmed');
      expect(sent()).not.toContain('Modified');
    });
  });

  describe('per-event toggles (B22)', () => {
    it('skips guest + owner emails and WhatsApp when the toggles are off', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);
      mockSettingsRepo.findOne.mockResolvedValue({
        email_booking_confirmation: false,
        email_owner_new_booking: false,
        whatsapp_booking_confirmation: false,
      });
      await service.onBookingCreated('book-1');
      expect(mockEmailProvider.send).not.toHaveBeenCalled();
      expect(mockWhatsappProvider.send).not.toHaveBeenCalled();
    });

    it('defaults to email on / WhatsApp off with no settings row', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);
      mockSettingsRepo.findOne.mockResolvedValue(null);
      await service.onBookingCreated('book-1');
      expect(mockEmailProvider.send).toHaveBeenCalled();
      expect(mockWhatsappProvider.send).not.toHaveBeenCalled();
    });

    it('honours email_cancellation and email_payment_received', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);
      mockSettingsRepo.findOne.mockResolvedValue({ email_cancellation: false, email_payment_received: false });
      await service.onBookingCancelled('book-1');
      await service.onPaymentReceived('book-1', 100, 'eft');
      expect(mockEmailProvider.send).not.toHaveBeenCalled();
    });
  });

  describe('onBookingCancelled', () => {
    it('should send cancellation notifications', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);

      mockSettingsRepo.findOne.mockResolvedValue({ whatsapp_booking_confirmation: true });
      await service.onBookingCancelled('book-1', 'Guest request');

      expect(mockEmailProvider.send).toHaveBeenCalled();
      expect(mockWhatsappProvider.send).toHaveBeenCalled();
    });

    it('sends no WhatsApp when the property has not switched it on', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);
      mockSettingsRepo.findOne.mockResolvedValue(null);
      await service.onBookingCancelled('book-1');
      expect(mockWhatsappProvider.send).not.toHaveBeenCalled();
    });
  });

  describe('getSettings', () => {
    it('should return existing settings', async () => {
      const settings = { property_id: 'prop-1', email_booking_confirmation: true };
      mockSettingsRepo.findOne.mockResolvedValue(settings);

      const result = await service.getSettings('prop-1');
      expect(result.email_booking_confirmation).toBe(true);
    });

    it('should create default settings when none exist', async () => {
      mockSettingsRepo.findOne.mockResolvedValue(null);
      mockSettingsRepo.create.mockReturnValue({ property_id: 'prop-1' });
      mockSettingsRepo.save.mockResolvedValue({ property_id: 'prop-1', email_booking_confirmation: true });

      const result = await service.getSettings('prop-1');
      expect(mockSettingsRepo.save).toHaveBeenCalled();
    });
  });

describe('custom templates (UAT T08-F2)', () => {
    it('sends the custom template output when the property has one', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);
      mockTemplates.renderTemplate.mockImplementation((_p: string, type: string, _v: any, fallback: any) =>
        Promise.resolve(
          type === 'booking_confirmation'
            ? { subject: 'Custom subject', html: '<p>Custom body</p>' }
            : fallback,
        ),
      );

      await service.onBookingCreated('book-1');

      expect(mockTemplates.renderTemplate).toHaveBeenCalledWith(
        'prop-1',
        'booking_confirmation',
        expect.objectContaining({ referenceNumber: 'POS-2026-0001', guestName: 'Sarah Jones' }),
        expect.objectContaining({ subject: expect.stringContaining('Booking Confirmed') }),
        [],
      );
      expect(mockEmailProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'sarah@example.com', subject: 'Custom subject', html: '<p>Custom body</p>' }),
      );
    });

    it('falls back to the built-in template when rendering fails', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);
      mockTemplates.renderTemplate.mockRejectedValue(new Error('boom'));

      await service.onBookingCreated('book-1');

      expect(mockEmailProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'sarah@example.com', subject: expect.stringContaining('Booking Confirmed') }),
      );
    });
  });

  describe('event listeners (UAT T08-F1)', () => {
    beforeEach(() => {
      mockTemplates.renderTemplate.mockImplementation((_p: string, _t: string, _v: any, fallback: any) =>
        Promise.resolve(fallback),
      );
    });

    it('loads the booking by id from a class-shaped payload', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);

      await service.handleBookingCreated({ bookingId: 'book-1', propertyId: 'prop-1' } as any);

      expect(mockBookingsRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'book-1' } }),
      );
      expect(mockEmailProvider.send).toHaveBeenCalled();
    });

    it('tolerates a legacy { booking } payload', async () => {
      mockBookingsRepo.findOne.mockResolvedValue(mockBooking);
      mockPropertiesRepo.findOne.mockResolvedValue(mockProperty);

      await service.handleBookingCreated({ booking: { id: 'book-1' }, propertyId: 'prop-1' } as any);

      expect(mockBookingsRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'book-1' } }),
      );
    });

    it('does not throw when the payload has no booking id', async () => {
      await expect(service.handleBookingCreated({} as any)).resolves.toBeUndefined();
      expect(mockEmailProvider.send).not.toHaveBeenCalled();
    });
  });

  describe('resend (WhatsApp, UAT T08-F11)', () => {
    it('re-sends a WhatsApp notification from its stored params', async () => {
      mockNotifRepo.findOne.mockResolvedValue({
        id: 'n2',
        property_id: 'prop-1',
        channel: 'whatsapp',
        recipient_phone: '+27821111111',
        subject: 'booking_confirmation',
        body: JSON.stringify({ ref: 'POS-1' }),
      });
      await service.resend('n2', 'prop-1');
      expect(mockWhatsappProvider.send).toHaveBeenCalledWith({
        to: '+27821111111',
        templateName: 'booking_confirmation',
        templateParams: { ref: 'POS-1' },
      });
    });

    it('returns a clear error when there is no recipient', async () => {
      mockNotifRepo.findOne.mockResolvedValue({ id: 'n3', property_id: 'prop-1', channel: 'whatsapp' });
      await expect(service.resend('n3', 'prop-1')).rejects.toThrow(BadRequestException);
    });
  });

  describe('invoice events', () => {
    it('sends the invoice email through renderTemplate and logs a notification', async () => {
      mockTemplates.renderTemplate.mockImplementation((_p: string, _t: string, _v: any, fallback: any) => Promise.resolve(fallback));
      await service.handleInvoiceSendRequested({
        propertyId: 'prop-1', bookingId: 'book-1', invoiceId: 'i1', invoiceNumber: 'INV-1',
        toEmail: 'g@example.com', guestName: 'G', total: 100, currency: 'ZAR', dueDate: '2026-11-01', propertyName: 'Seaside',
      });
      expect(mockTemplates.renderTemplate).toHaveBeenCalledWith('prop-1', 'invoice', expect.objectContaining({ invoiceNumber: 'INV-1' }), expect.anything(), []);
      expect(mockNotifRepo.create).toHaveBeenCalledWith(expect.objectContaining({ template: 'invoice', recipient_email: 'g@example.com' }));
      expect(mockEmailProvider.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'g@example.com', subject: expect.stringContaining('INV-1') }));
    });

    it('raises an owner alert when invoice generation fails', async () => {
      await service.handleInvoiceFailed({ propertyId: 'prop-1', bookingId: 'book-1', reason: 'boom' });
      // B23: de-duplicated per booking, not per type.
      expect(mockAlerts.raiseAlert).toHaveBeenCalledWith('prop-1', 'invoice_failed', expect.objectContaining({ message: expect.stringContaining('boom') }), 'book-1');
    });
  });
});
