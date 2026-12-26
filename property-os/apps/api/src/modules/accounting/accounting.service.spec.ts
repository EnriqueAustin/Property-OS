import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { AccountingService } from './accounting.service';
import {
  AccountingConnection,
  AccountingConnectionStatus,
  AccountingProviderType,
} from './entities/accounting-connection.entity';
import { AccountingMapping } from './entities/accounting-mapping.entity';
import { AccountingSyncLog } from './entities/accounting-sync-log.entity';
import { AccountingProviderRegistry } from './providers/accounting-provider.registry';
import { Invoice } from '../payments/entities/invoice.entity';
import { Payment } from '../payments/entities/payment.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { Guest } from '../bookings/entities/guest.entity';

const mockRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn((d) => d),
  save: jest.fn((d) => ({ id: d.id || 'conn-1', ...d })),
});

const mockProvider = {
  getAuthUrl: jest.fn(() => 'https://provider/auth'),
  handleCallback: jest.fn().mockResolvedValue({
    access_token: 'at',
    refresh_token: 'rt',
    expires_at: new Date(Date.now() + 3600_000),
  }),
};

const mockRegistry = { getOrThrow: jest.fn(() => mockProvider) };
const mockConfig = { get: jest.fn(() => 'dev-key') };

describe('AccountingService OAuth state / scoping', () => {
  let service: AccountingService;
  let connectionsRepo: ReturnType<typeof mockRepo>;

  beforeEach(async () => {
    connectionsRepo = mockRepo();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AccountingService,
        { provide: getRepositoryToken(AccountingConnection), useValue: connectionsRepo },
        { provide: getRepositoryToken(AccountingMapping), useValue: mockRepo() },
        { provide: getRepositoryToken(AccountingSyncLog), useValue: mockRepo() },
        { provide: getRepositoryToken(Invoice), useValue: mockRepo() },
        { provide: getRepositoryToken(Payment), useValue: mockRepo() },
        { provide: getRepositoryToken(Booking), useValue: mockRepo() },
        { provide: getRepositoryToken(Guest), useValue: mockRepo() },
        { provide: AccountingProviderRegistry, useValue: mockRegistry },
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();

    service = module.get(AccountingService);
    jest.clearAllMocks();
  });

  function connection(overrides: Partial<AccountingConnection> = {}) {
    return {
      id: 'conn-1',
      property_id: 'prop-1',
      provider_type: AccountingProviderType.XERO,
      status: AccountingConnectionStatus.PENDING,
      oauth_state: 'nonce-abc',
      oauth_state_expires_at: new Date(Date.now() + 10 * 60 * 1000),
      oauth_state_user_id: 'user-1',
      ...overrides,
    } as AccountingConnection;
  }

  it('initiateConnection stores a random state and sends it to the provider', async () => {
    connectionsRepo.findOne.mockResolvedValue(null);
    connectionsRepo.save.mockImplementation((c) => ({ ...c, id: 'conn-1' }));

    await service.initiateConnection(
      'prop-1',
      AccountingProviderType.XERO,
      'http://cb',
      'user-1',
    );

    const saved = connectionsRepo.save.mock.calls[0][0];
    expect(saved.oauth_state).toBeTruthy();
    expect(saved.oauth_state_user_id).toBe('user-1');
    const stateArg = (mockProvider.getAuthUrl.mock.calls[0] as any[])[1];
    expect(stateArg).toBe(`conn-1.${saved.oauth_state}`);
  });

  it('rejects a callback whose state does not match', async () => {
    connectionsRepo.findOne.mockResolvedValue(connection());
    await expect(
      service.handleOAuthCallback('conn-1', 'code', 'http://cb', 'prop-1', 'conn-1.wrong', 'user-1'),
    ).rejects.toThrow(ForbiddenException);
    expect(mockProvider.handleCallback).not.toHaveBeenCalled();
  });

  it('rejects a callback with an expired state', async () => {
    connectionsRepo.findOne.mockResolvedValue(
      connection({ oauth_state_expires_at: new Date(Date.now() - 1000) }),
    );
    await expect(
      service.handleOAuthCallback('conn-1', 'code', 'http://cb', 'prop-1', 'conn-1.nonce-abc', 'user-1'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('accepts a matching state, clears it, and exchanges the code', async () => {
    const conn = connection();
    connectionsRepo.findOne.mockResolvedValue(conn);
    connectionsRepo.save.mockImplementation((c) => c);

    await service.handleOAuthCallback(
      'conn-1',
      'code',
      'http://cb',
      'prop-1',
      'conn-1.nonce-abc',
      'user-1',
    );

    expect(conn.oauth_state).toBeNull();
    expect(mockProvider.handleCallback).toHaveBeenCalledWith('code', 'http://cb');
  });

  it('scopes connection lookups by property_id', async () => {
    connectionsRepo.findOne.mockResolvedValue(null);
    await expect(
      service.getConnectionDetail('conn-1', 'other-prop'),
    ).rejects.toThrow(NotFoundException);
    expect(connectionsRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'conn-1', property_id: 'other-prop' },
    });
  });
});

describe('AccountingService tenant scoping + manual sync (B1, B21)', () => {
  let service: AccountingService;
  let connectionsRepo: ReturnType<typeof mockRepo>;
  let mappingsRepo: ReturnType<typeof mockRepo>;
  let invoicesRepo: ReturnType<typeof mockRepo>;
  let paymentsRepo: ReturnType<typeof mockRepo>;
  const provider = {
    upsertContact: jest.fn().mockResolvedValue({ provider_ref: 'c-ref' }),
    createInvoice: jest.fn().mockResolvedValue({ provider_ref: 'inv-ref' }),
    recordPayment: jest.fn().mockResolvedValue({ provider_ref: 'pay-ref' }),
  };

  const activeConn = () =>
    ({
      id: 'conn-1',
      property_id: 'prop-1',
      provider_type: AccountingProviderType.XERO,
      status: AccountingConnectionStatus.ACTIVE,
      settings: { sync_invoices: true, sync_payments: true },
    }) as AccountingConnection;

  const invoice = (id: string) => ({
    id,
    property_id: 'prop-1',
    booking_id: 'b-1',
    invoice_number: `INV-${id}`,
    line_items: [],
    subtotal: 100,
    vat_amount: 15,
    total: 115,
    booking: { guest: { id: 'g-1', first_name: 'A', last_name: 'B' } },
  });

  beforeEach(async () => {
    connectionsRepo = mockRepo();
    mappingsRepo = mockRepo();
    invoicesRepo = mockRepo();
    paymentsRepo = mockRepo();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AccountingService,
        { provide: getRepositoryToken(AccountingConnection), useValue: connectionsRepo },
        { provide: getRepositoryToken(AccountingMapping), useValue: mappingsRepo },
        { provide: getRepositoryToken(AccountingSyncLog), useValue: mockRepo() },
        { provide: getRepositoryToken(Invoice), useValue: invoicesRepo },
        { provide: getRepositoryToken(Payment), useValue: paymentsRepo },
        { provide: getRepositoryToken(Booking), useValue: mockRepo() },
        { provide: getRepositoryToken(Guest), useValue: mockRepo() },
        { provide: AccountingProviderRegistry, useValue: { getOrThrow: () => provider } },
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();
    service = module.get(AccountingService);
    jest.clearAllMocks();
    connectionsRepo.findOne.mockResolvedValue(activeConn());
    mappingsRepo.findOne.mockResolvedValue(null);
  });

  it('syncInvoice only loads invoices of the connection property', async () => {
    invoicesRepo.findOne.mockResolvedValue(null);
    await expect(service.syncInvoice('conn-1', 'inv-x', 'prop-1')).rejects.toThrow(NotFoundException);
    expect(invoicesRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'inv-x', property_id: 'prop-1' } }),
    );
    expect(provider.createInvoice).not.toHaveBeenCalled();
  });

  it('syncPayment scopes the payment and fallback invoice lookups by property', async () => {
    paymentsRepo.findOne.mockResolvedValue({
      id: 'pay-1',
      property_id: 'prop-1',
      booking_id: 'b-1',
      amount: 115,
      created_at: new Date(),
    });
    invoicesRepo.findOne.mockResolvedValue(invoice('inv-1'));
    await service.syncPayment('conn-1', 'pay-1', 'prop-1');
    expect(paymentsRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'pay-1', property_id: 'prop-1' } }),
    );
    expect(invoicesRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { booking_id: 'b-1', property_id: 'prop-1' } }),
    );
    expect(invoicesRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'inv-1', property_id: 'prop-1' } }),
    );
    expect(provider.recordPayment).toHaveBeenCalled();
  });

  it('manualSync pushes only unsynced invoices and payments and returns counts', async () => {
    mappingsRepo.find.mockImplementation(({ where }: any) =>
      where.entity_type === 'invoice' ? [{ internal_id: 'inv-1' }] : [],
    );
    invoicesRepo.find.mockResolvedValue([invoice('inv-1'), invoice('inv-2')]);
    paymentsRepo.find.mockResolvedValue([]);
    invoicesRepo.findOne.mockResolvedValue(invoice('inv-2'));

    const res = await service.manualSync('conn-1', 'prop-1');

    expect(res).toEqual({
      invoices: { synced: 1, failed: 0 },
      payments: { synced: 0, failed: 0 },
    });
    expect(invoicesRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ property_id: 'prop-1' }) }),
    );
    expect(provider.createInvoice).toHaveBeenCalledTimes(1);
    expect(connectionsRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'conn-1', property_id: 'prop-1' },
    });
  });
});
