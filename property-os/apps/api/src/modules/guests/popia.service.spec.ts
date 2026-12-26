import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PopiaService } from './popia.service';
import { ConfigService } from '@nestjs/config';
import { GuestConsent, ConsentStatus, ConsentType } from './entities/guest-consent.entity';
import { DataRetentionSettings } from './entities/data-retention-settings.entity';
import { ErasureRequest, ErasureRequestStatus } from './entities/erasure-request.entity';
import { Guest } from '../bookings/entities/guest.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { EmailProvider } from '../notifications/providers/email.provider';
import { AuditService } from '../audit/audit.service';

const mockRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  findAndCount: jest.fn().mockResolvedValue([[], 0]),
  create: jest.fn((data) => data),
  save: jest.fn((data) => ({ id: 'consent-1', ...data })),
  update: jest.fn().mockResolvedValue({ affected: 1 }),
  count: jest.fn().mockResolvedValue(0),
});

const mockGuest = {
  id: 'guest-1',
  property_id: 'prop-1',
  first_name: 'Sarah',
  last_name: 'Jones',
  email: 'sarah@example.com',
  phone: '+27821111111',
  country: 'ZA',
  id_number: null,
  notes: 'VIP',
  total_stays: 2,
  total_revenue: 5000,
  created_at: new Date(),
};

const mockBooking = {
  id: 'booking-1',
  property_id: 'prop-1',
  reference_number: 'POS-2026-0001',
  status: 'confirmed',
  guest_id: 'guest-1',
  guest: mockGuest,
};

describe('PopiaService', () => {
  let service: PopiaService;
  let consentRepo: ReturnType<typeof mockRepo>;
  let retentionRepo: ReturnType<typeof mockRepo>;
  let guestsRepo: ReturnType<typeof mockRepo>;
  let bookingsRepo: ReturnType<typeof mockRepo>;
  let erasureRepo: ReturnType<typeof mockRepo>;
  let emailProvider: { send: jest.Mock };
  let txQuery: jest.Mock;
  let managerFind: jest.Mock;
  let managerQuery: jest.Mock;
  let auditLog: jest.Mock;

  beforeEach(async () => {
    consentRepo = mockRepo();
    retentionRepo = mockRepo();
    guestsRepo = mockRepo();
    txQuery = jest.fn().mockResolvedValue([]);
    managerFind = jest.fn().mockResolvedValue([]);
    managerQuery = jest.fn().mockResolvedValue([]);
    (guestsRepo as any).manager = {
      transaction: jest.fn((cb: any) => cb({ query: txQuery })),
      find: managerFind,
      query: managerQuery,
    };
    (guestsRepo as any).query = jest.fn().mockResolvedValue([]);
    auditLog = jest.fn().mockResolvedValue({});
    bookingsRepo = mockRepo();
    erasureRepo = mockRepo();
    emailProvider = { send: jest.fn().mockResolvedValue({ success: true }) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PopiaService,
        { provide: getRepositoryToken(GuestConsent), useValue: consentRepo },
        { provide: getRepositoryToken(DataRetentionSettings), useValue: retentionRepo },
        { provide: getRepositoryToken(Guest), useValue: guestsRepo },
        { provide: getRepositoryToken(Booking), useValue: bookingsRepo },
        { provide: getRepositoryToken(ErasureRequest), useValue: erasureRepo },
        { provide: EmailProvider, useValue: emailProvider },
        { provide: AuditService, useValue: { log: auditLog } },
        { provide: ConfigService, useValue: { get: jest.fn(() => undefined) } },
      ],
    }).compile();

    service = module.get<PopiaService>(PopiaService);
    jest.clearAllMocks();
  });

  describe('grantConsent', () => {
    it('should create consent records for the guest', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      consentRepo.findOne.mockResolvedValue(null);

      const result = await service.grantConsent(
        'POS-2026-0001',
        'sarah@example.com',
        [ConsentType.DATA_PROCESSING, ConsentType.MARKETING_EMAIL],
      );

      expect(result.guestId).toBe('guest-1');
      expect(result.consents).toHaveLength(2);
      expect(consentRepo.save).toHaveBeenCalledTimes(2);
    });

    it('should skip creating duplicate consents', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      consentRepo.findOne.mockResolvedValue({
        id: 'existing',
        consent_type: ConsentType.DATA_PROCESSING,
        status: ConsentStatus.GRANTED,
      });

      const result = await service.grantConsent(
        'POS-2026-0001',
        'sarah@example.com',
        [ConsentType.DATA_PROCESSING],
      );

      expect(result.consents).toHaveLength(1);
      expect(consentRepo.save).not.toHaveBeenCalled();
    });

    it('never writes guest PII (id_number) from the public consent path (T07-F6)', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      consentRepo.findOne.mockResolvedValue(null);

      await service.grantConsent(
        'POS-2026-0001',
        'sarah@example.com',
        [ConsentType.DATA_PROCESSING],
        '127.0.0.1',
        'Chrome',
      );

      expect(guestsRepo.save).not.toHaveBeenCalled();
    });

    it('should throw when booking not found', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);

      await expect(
        service.grantConsent('NOPE', 'sarah@example.com', [ConsentType.DATA_PROCESSING]),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw when email does not match', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...mockBooking,
        guest: { ...mockGuest, email: 'other@test.com' },
      });

      await expect(
        service.grantConsent('POS-2026-0001', 'sarah@example.com', [ConsentType.DATA_PROCESSING]),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('withdrawConsent', () => {
    it('should withdraw marketing consent', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);

      const result = await service.withdrawConsent(
        'POS-2026-0001',
        'sarah@example.com',
        [ConsentType.MARKETING_EMAIL],
      );

      expect(result.message).toContain('withdrawn');
      expect(consentRepo.update).toHaveBeenCalledWith(
        expect.objectContaining({ consent_type: ConsentType.MARKETING_EMAIL }),
        expect.objectContaining({ status: ConsentStatus.WITHDRAWN }),
      );
    });

    it('should throw when trying to withdraw DATA_PROCESSING consent', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);

      await expect(
        service.withdrawConsent(
          'POS-2026-0001',
          'sarah@example.com',
          [ConsentType.DATA_PROCESSING],
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('requestErasure', () => {
    it('should create a pending request and email a confirmation link, not anonymise immediately', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...mockBooking,
        property: { name: 'Test Lodge' },
        guest: { ...mockGuest, email: 'sarah@example.com' },
      });
      bookingsRepo.count.mockResolvedValue(0);

      const result = await service.requestErasure('POS-2026-0001', 'sarah@example.com');

      expect(result.message).toContain('confirmation');
      // A pending erasure request is persisted with a hashed token and expiry.
      expect(erasureRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          guest_id: 'guest-1',
          status: ErasureRequestStatus.PENDING,
        }),
      );
      expect(erasureRepo.save).toHaveBeenCalled();
      // A confirmation email is sent.
      expect(emailProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'sarah@example.com' }),
      );
      // The guest is NOT anonymised at request time.
      expect(guestsRepo.save).not.toHaveBeenCalled();
    });

    it.each([
      ['refused', () => Promise.resolve({ success: false, error: 'not configured' })],
      ['broken', () => Promise.reject(new Error('offline'))],
    ])('says so and drops the request when the email is %s', async (_, send) => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      bookingsRepo.count.mockResolvedValue(0);
      emailProvider.send.mockImplementation(send);

      await expect(
        service.requestErasure('POS-2026-0001', 'sarah@example.com'),
      ).rejects.toThrow(ServiceUnavailableException);
      expect(erasureRepo.update).toHaveBeenCalledTimes(1);
      expect(erasureRepo.update).toHaveBeenCalledWith(
        { id: expect.anything() },
        expect.objectContaining({ status: ErasureRequestStatus.CANCELLED }),
      );
    });

    it('should throw when active bookings exist', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, guest: { ...mockGuest, email: 'sarah@example.com' } });
      bookingsRepo.count.mockResolvedValue(1);

      await expect(
        service.requestErasure('POS-2026-0001', 'sarah@example.com'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('confirmErasure', () => {
    it('should schedule anonymisation after the grace period, not anonymise immediately', async () => {
      erasureRepo.findOne.mockResolvedValue({
        id: 'er-1',
        guest_id: 'guest-1',
        status: ErasureRequestStatus.PENDING,
        expires_at: new Date(Date.now() + 60 * 60 * 1000),
      });
      erasureRepo.save.mockImplementation((data) => Promise.resolve(data));

      const result = await service.confirmErasure('a-valid-token');

      expect(result.scheduledAt).toBeInstanceOf(Date);
      expect(erasureRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: ErasureRequestStatus.CONFIRMED }),
      );
      expect(guestsRepo.save).not.toHaveBeenCalled();
    });

    it('should throw for an invalid/used token', async () => {
      erasureRepo.findOne.mockResolvedValue(null);
      await expect(service.confirmErasure('bad')).rejects.toThrow(NotFoundException);
    });

    it('should throw for an expired confirmation link', async () => {
      erasureRepo.findOne.mockResolvedValue({
        id: 'er-1',
        guest_id: 'guest-1',
        status: ErasureRequestStatus.PENDING,
        expires_at: new Date(Date.now() - 1000),
      });
      await expect(service.confirmErasure('expired')).rejects.toThrow(BadRequestException);
    });
  });

  describe('processScheduledErasures', () => {
    it('should anonymise guests whose grace period has elapsed', async () => {
      erasureRepo.find.mockResolvedValue([
        { id: 'er-1', guest_id: 'guest-1', status: ErasureRequestStatus.CONFIRMED },
      ]);
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      guestsRepo.save.mockImplementation((data) => Promise.resolve(data));
      erasureRepo.save.mockImplementation((data) => Promise.resolve(data));

      const result = await service.processScheduledErasures();

      expect(result.processed).toBe(1);
      const sql = txQuery.mock.calls.map((c: any[]) => String(c[0])).join('\n');
      expect(sql).toMatch(/UPDATE guests[\s\S]*first_name = 'Anonymised'/);
      expect(sql).toMatch(/UPDATE guest_consents[\s\S]*ip_address = NULL[\s\S]*user_agent = NULL/);
      expect(erasureRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: ErasureRequestStatus.COMPLETED }),
      );
    });
  });

  describe('exportGuestData', () => {
    it('should return all guest data in structured format', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...mockBooking, guest: { ...mockGuest, email: 'sarah@example.com' } });
      managerFind.mockResolvedValueOnce([
        {
          id: 'b1',
          reference_number: 'POS-001',
          check_in: '2026-06-01',
          check_out: '2026-06-03',
          status: 'checked_out',
          total_price: 2000,
          currency: 'ZAR',
        },
      ]);
      managerFind.mockResolvedValueOnce([
        {
          consent_type: ConsentType.DATA_PROCESSING,
          status: ConsentStatus.GRANTED,
          granted_at: new Date(),
          withdrawn_at: null,
        },
      ]);

      const result = await service.exportGuestData('POS-2026-0001', 'sarah@example.com');

      expect(result.personalData.firstName).toBe('Sarah');
      expect(result.bookings).toHaveLength(1);
      expect(result.consents).toHaveLength(1);
      expect(result.exportedAt).toBeDefined();
    });
  });

  describe('getRetentionSettings', () => {
    it('should return existing settings', async () => {
      retentionRepo.findOne.mockResolvedValue({ property_id: 'prop-1', guest_data_retention_days: 365 });

      const result = await service.getRetentionSettings('prop-1');

      expect(result.guest_data_retention_days).toBe(365);
    });

    it('should create default settings when none exist', async () => {
      retentionRepo.findOne.mockResolvedValue(null);
      retentionRepo.save.mockResolvedValue({ property_id: 'prop-1' });

      await service.getRetentionSettings('prop-1');

      expect(retentionRepo.create).toHaveBeenCalled();
      expect(retentionRepo.save).toHaveBeenCalled();
    });
  });

  describe('updateRetentionSettings', () => {
    it('should update retention settings', async () => {
      retentionRepo.findOne.mockResolvedValue({ property_id: 'prop-1' });
      retentionRepo.save.mockImplementation((data) => Promise.resolve(data));

      const result = await service.updateRetentionSettings('prop-1', {
        guestDataRetentionDays: 180,
        autoAnonymizeExpired: true,
      });

      expect(retentionRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          guest_data_retention_days: 180,
          auto_anonymize_expired: true,
        }),
      );
    });
  });

describe('getGuestConsents scoping (UAT T07-F2)', () => {
    it('queries consents with the guarded property id', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      consentRepo.find.mockResolvedValue([]);

      await service.getGuestConsents('guest-1', 'prop-1');

      expect(guestsRepo.findOne).toHaveBeenCalledWith({ where: { id: 'guest-1', property_id: 'prop-1' } });
      expect(consentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { guest_id: 'guest-1', property_id: 'prop-1' } }),
      );
    });

    it('404s for a guest that belongs to another property', async () => {
      guestsRepo.findOne.mockResolvedValue(null);

      await expect(service.getGuestConsents('guest-1', 'other-prop')).rejects.toThrow(NotFoundException);
      expect(consentRepo.find).not.toHaveBeenCalled();
    });
  });

  describe('ID number masking and reveal (UAT T07-F1)', () => {
    it('masks the embedded guest id_number in the consents list', async () => {
      consentRepo.findAndCount.mockResolvedValue([
        [{ id: 'c1', guest: { ...mockGuest, id_number: '9001015009087' } }],
        1,
      ]);
      const res: any = await service.getPropertyConsents('prop-1');
      expect(res.data[0].guest.id_number).toBe('*********9087');
    });

    it('reveals the full number only for the guarded property and writes an audit entry', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest, id_number: '9001015009087' });

      const res = await service.revealIdNumber('prop-1', 'guest-1', { userId: 'u1', ipAddress: '1.2.3.4' });

      expect(guestsRepo.findOne).toHaveBeenCalledWith({ where: { id: 'guest-1', property_id: 'prop-1' } });
      expect(res.idNumber).toBe('9001015009087');
      expect(auditLog).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'guest.id_number_revealed', entityId: 'guest-1', propertyId: 'prop-1', userId: 'u1' }),
      );
    });

    it('does not reveal (or audit) for a guest in another property', async () => {
      guestsRepo.findOne.mockResolvedValue(null);
      await expect(service.revealIdNumber('other', 'guest-1', {})).rejects.toThrow(NotFoundException);
      expect(auditLog).not.toHaveBeenCalled();
    });
  });

  describe('erasure scope (UAT T07-F4)', () => {
    it('scrubs bookings, notifications, abandoned bookings, access tokens and consent network data', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      await service.performErasure('guest-1');

      const sql = txQuery.mock.calls.map((c: any[]) => String(c[0])).join('\n');
      expect(sql).toMatch(/UPDATE bookings[\s\S]*special_requests = NULL[\s\S]*dietary_requirements = NULL[\s\S]*vehicle_registration = NULL/);
      expect(sql).not.toMatch(/total_price\s*=/);
      expect(sql).toMatch(/UPDATE notifications[\s\S]*recipient_email = NULL[\s\S]*body = '\[erased\]'/);
      expect(sql).toMatch(/UPDATE abandoned_bookings/);
      expect(sql).toMatch(/DELETE FROM guest_access_tokens/);
      expect(sql).toMatch(/UPDATE guest_consents[\s\S]*ip_address = NULL/);
      expect(sql).toMatch(/UPDATE guests[\s\S]*id_number = NULL/);
    });

    it('anonymises invoices.guest_details for the guest bookings (B5)', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      await service.performErasure('guest-1');
      const call = txQuery.mock.calls.find((c: any[]) => /UPDATE invoices/.test(String(c[0])));
      expect(call).toBeDefined();
      expect(String(call![0])).toMatch(/guest_details = jsonb_build_object/);
      expect(String(call![0])).toMatch(/property_id = \$2/);
      expect(call![1]).toEqual([mockGuest.id, mockGuest.property_id, expect.stringMatching(/^erased-/)]);
    });

    it('constrains email-based notification/token deletes to the guest property (N7)', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      await service.performErasure('guest-1');
      for (const re of [/UPDATE notifications/, /DELETE FROM guest_access_tokens/]) {
        const call = txQuery.mock.calls.find((c: any[]) => re.test(String(c[0])));
        expect(String(call![0])).toMatch(/property_id = \$3/);
        expect(call![1][2]).toBe(mockGuest.property_id);
      }
    });

    it('re-checks active bookings at execution and cancels the request instead of erasing', async () => {
      erasureRepo.find.mockResolvedValue([
        { id: 'er-1', guest_id: 'guest-1', status: ErasureRequestStatus.CONFIRMED },
      ]);
      bookingsRepo.count.mockResolvedValue(1);
      erasureRepo.save.mockImplementation((d) => Promise.resolve(d));

      const result = await service.processScheduledErasures();

      expect(result.processed).toBe(0);
      expect(txQuery).not.toHaveBeenCalled();
      expect(erasureRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: ErasureRequestStatus.CANCELLED }),
      );
    });
  });

  describe('cancelErasure is not an oracle (UAT T07-F10)', () => {
    it('returns the same response for an unknown booking and a valid one', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);
      const unknown = await service.cancelErasure('NOPE', 'x@example.com');

      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      erasureRepo.update.mockResolvedValue({ affected: 0 });
      const known = await service.cancelErasure('POS-2026-0001', 'sarah@example.com');

      expect(unknown).toEqual(known);
    });
  });

  describe('processDataRetention (UAT T07-F5)', () => {
    it('anonymises past-retention guests for properties with auto-anonymise on', async () => {
      retentionRepo.find.mockResolvedValue([
        { property_id: 'prop-1', guest_data_retention_days: 365, auto_anonymize_expired: true },
      ]);
      (guestsRepo as any).query.mockResolvedValue([{ id: 'guest-1' }]);
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });

      const result = await service.processDataRetentionImpl();

      expect(result.anonymised).toBe(1);
      const sel = (guestsRepo as any).query.mock.calls[0];
      expect(String(sel[0])).toContain("b.status IN ('pending','confirmed','checked_in')");
      expect(sel[1][0]).toBe('prop-1');
      expect(txQuery).toHaveBeenCalled();
    });

    it('does nothing when no property has auto-anonymise enabled', async () => {
      retentionRepo.find.mockResolvedValue([]);
      const result = await service.processDataRetentionImpl();
      expect(result.anonymised).toBe(0);
      expect((guestsRepo as any).query).not.toHaveBeenCalled();
    });
  });

  describe('exportGuestData completeness (UAT T07-F11)', () => {
    it('includes free-text booking fields and masks the id number', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...mockBooking,
        guest: { ...mockGuest, email: 'sarah@example.com', id_number: '9001015009087' },
      });
      managerFind.mockResolvedValueOnce([
        { id: 'b1', reference_number: 'POS-001', special_requests: 'nuts', dietary_requirements: 'vegan', vehicle_registration: 'CA 123', total_price: 10 },
      ]);

      const res: any = await service.exportGuestData('POS-2026-0001', 'sarah@example.com');

      expect(res.bookings[0].specialRequests).toBe('nuts');
      expect(res.bookings[0].vehicleRegistration).toBe('CA 123');
      expect(res.personalData.idNumber).toBe('*********9087');
      expect(res).toHaveProperty('payments');
      expect(res).toHaveProperty('notifications');
      expect(res).toHaveProperty('reviews');
    });

    it('fails when any part of the record cannot be read', async () => {
      bookingsRepo.findOne.mockResolvedValue(mockBooking);
      managerQuery.mockRejectedValueOnce(new Error('relation is locked'));

      await expect(
        service.exportGuestData('POS-2026-0001', 'sarah@example.com'),
      ).rejects.toThrow('relation is locked');
    });
  });

  describe('requests handled by the property', () => {
    const actor = { userId: 'u1', ipAddress: '1.2.3.4' };
    const erase = (confirm: string) =>
      service.eraseForProperty('prop-1', 'guest-1', { confirm, reason: 'guest_request' }, actor);

    it('exports the guest with staff notes and records who did it', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      const res = await service.exportForProperty('prop-1', 'guest-1', actor);
      expect(res.personalData.firstName).toBe('Sarah');
      expect(res.staffNotes).toHaveProperty('housekeeping');
      const entry = auditLog.mock.calls[0][0];
      expect(entry).toMatchObject({ action: 'guest.data_exported', userId: 'u1', entityId: 'guest-1' });
      expect(JSON.stringify(entry)).not.toMatch(/sarah|jones/i);
    });

    it('erases once the surname is typed, whatever its case', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      expect(await erase(' jones ')).toEqual({ guestId: 'guest-1', erased: true });
      const audit = txQuery.mock.calls.find((c: any[]) => /INSERT INTO audit_log/.test(c[0]));
      expect(audit![1]).toEqual(['prop-1', 'u1', 'guest-1', 'guest_request', '1.2.3.4', null]);
    });

    it('refuses the wrong surname', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      await expect(erase('Smith')).rejects.toThrow(BadRequestException);
      expect(txQuery).not.toHaveBeenCalled();
    });

    it('refuses while a booking is still open', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      bookingsRepo.count.mockResolvedValue(1);
      await expect(erase('Jones')).rejects.toThrow(ConflictException);
      expect(txQuery).not.toHaveBeenCalled();
    });

    it('refuses when a booking arrives while the erasure is starting', async () => {
      guestsRepo.findOne.mockResolvedValue({ ...mockGuest });
      txQuery.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'b1', status: 'confirmed' }]);
      await expect(erase('Jones')).rejects.toThrow(ConflictException);
      expect(txQuery).toHaveBeenCalledTimes(2);
    });

    it('refuses a guest who is already anonymised', async () => {
      guestsRepo.findOne.mockResolvedValue({
        ...mockGuest,
        last_name: 'Guest',
        email: 'erased-guest-1@anonymised.local',
      });
      await expect(erase('Guest')).rejects.toThrow(ConflictException);
    });
  });
});
