import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { GuestAccessService } from './guest-access.service';

describe('GuestAccessService', () => {
  let service: GuestAccessService;
  let bookingsRepo: any;
  let tokensRepo: any;
  let email: { send: jest.Mock };
  let jwt: JwtService;
  let config: { get: jest.Mock };
  let savedTokenRow: any;

  const booking = {
    id: 'booking-1',
    property_id: 'prop-1',
    reference_number: 'REF-1',
    guest: { email: 'guest@example.com', first_name: 'Sam' },
    property: { name: 'The Inn' },
  };

  beforeEach(() => {
    savedTokenRow = null;
    bookingsRepo = {
      findOne: jest.fn(),
    };
    tokensRepo = {
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => {
        savedTokenRow = v;
        return v;
      }),
      findOne: jest.fn(),
    };
    email = { send: jest.fn(async () => ({ success: true })) };
    jwt = new JwtService({});
    config = {
      get: jest.fn((k: string) => {
        if (k === 'GUEST_JWT_SECRET') return 'guest-secret';
        if (k === 'FRONTEND_URL') return 'https://app.example.com';
        return undefined;
      }),
    };
    service = new GuestAccessService(
      bookingsRepo,
      tokensRepo,
      email as any,
      jwt,
      config as any,
    );
  });

  describe('requestAccessLink', () => {
    it('emails a link and stores a hashed token when ref + email match', async () => {
      bookingsRepo.findOne.mockResolvedValue(booking);
      const res = await service.requestAccessLink('REF-1', 'GUEST@example.com');

      expect(res.message).toMatch(/secure access link/i);
      expect(tokensRepo.save).toHaveBeenCalled();
      expect(savedTokenRow.booking_id).toBe('booking-1');
      expect(savedTokenRow.token_hash).toHaveLength(64); // sha256 hex
      expect(savedTokenRow.used_at).toBeNull();
      expect(savedTokenRow.expires_at.getTime()).toBeGreaterThan(Date.now());
      expect(email.send).toHaveBeenCalledTimes(1);
      const sent = email.send.mock.calls[0][0];
      expect(sent.to).toBe('guest@example.com');
      expect(sent.html).toContain('https://app.example.com/guest?token=');
    });

    it('returns the same generic message but sends nothing on email mismatch', async () => {
      bookingsRepo.findOne.mockResolvedValue(booking);
      const res = await service.requestAccessLink('REF-1', 'someone-else@example.com');
      expect(res.message).toMatch(/secure access link/i);
      expect(email.send).not.toHaveBeenCalled();
      expect(tokensRepo.save).not.toHaveBeenCalled();
    });

    it('returns the generic message when the booking does not exist', async () => {
      bookingsRepo.findOne.mockResolvedValue(null);
      const res = await service.requestAccessLink('NOPE', 'x@example.com');
      expect(res.message).toMatch(/secure access link/i);
      expect(email.send).not.toHaveBeenCalled();
    });

    it('never throws even if the repository errors', async () => {
      bookingsRepo.findOne.mockRejectedValue(new Error('db down'));
      await expect(
        service.requestAccessLink('REF-1', 'guest@example.com'),
      ).resolves.toBeDefined();
    });

    it('escapes HTML in guest-controlled template values', async () => {
      bookingsRepo.findOne.mockResolvedValue({
        ...booking,
        guest: { email: 'guest@example.com', first_name: '<script>x</script>' },
      });
      await service.requestAccessLink('REF-1', 'guest@example.com');
      const sent = email.send.mock.calls[0][0];
      expect(sent.html).not.toContain('<script>x</script>');
      expect(sent.html).toContain('&lt;script&gt;');
    });
  });

  describe('redeemAccessLink', () => {
    it('rejects an unknown / expired / used token', async () => {
      tokensRepo.findOne.mockResolvedValue(null);
      await expect(service.redeemAccessLink('raw')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('consumes the token and mints a 2h guest session JWT', async () => {
      const row: any = {
        id: 't1',
        booking_id: 'booking-1',
        property_id: 'prop-1',
        email: 'guest@example.com',
        used_at: null,
      };
      tokensRepo.findOne.mockResolvedValue(row);
      bookingsRepo.findOne.mockResolvedValue(booking);

      const result = await service.redeemAccessLink('raw-token');

      // single-use: used_at stamped and persisted
      expect(row.used_at).toBeInstanceOf(Date);
      expect(tokensRepo.save).toHaveBeenCalledWith(row);
      expect(result.bookingId).toBe('booking-1');
      expect(result.referenceNumber).toBe('REF-1');

      const decoded: any = jwt.verify(result.token, {
        secret: 'guest-secret',
        audience: 'guest',
      });
      expect(decoded.scope).toBe('guest');
      expect(decoded.bookingId).toBe('booking-1');
      expect(decoded.email).toBe('guest@example.com');
      // ~2h expiry
      expect(decoded.exp - decoded.iat).toBe(2 * 60 * 60);
    });
  });

  describe('minimalLookup', () => {
    it('returns a status-only view on match with no PII', async () => {
      bookingsRepo.findOne.mockResolvedValue({ ...booking, status: 'confirmed', check_in: '2027-01-10', check_out: '2027-01-12' });
      const res: any = await service.minimalLookup('REF-1', 'guest@example.com');
      expect(res.found).toBe(true);
      expect(res.status).toBe('confirmed');
      expect(res.requiresSecureLink).toBe(true);
      expect(JSON.stringify(res)).not.toContain('guest@example.com');
    });

    it('returns found:false on email mismatch (no enumeration)', async () => {
      bookingsRepo.findOne.mockResolvedValue(booking);
      const res: any = await service.minimalLookup('REF-1', 'other@example.com');
      expect(res.found).toBe(false);
    });
  });
});
