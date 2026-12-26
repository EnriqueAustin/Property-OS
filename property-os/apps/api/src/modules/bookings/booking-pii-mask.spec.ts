import { maskBookingResponse, withMaskedBookingGuest } from '../guests/pii-mask.util';

describe('booking response masking (B4)', () => {
  const booking = () => ({ id: 'b1', guest: { first_name: 'A', id_number: '9001015009087' } });

  it('masks the embedded guest without mutating the entity', () => {
    const b = booking();
    const out = withMaskedBookingGuest(b);
    expect(out.guest.id_number).toBe('*********9087');
    expect(b.guest.id_number).toBe('9001015009087');
  });

  it('handles arrays, paginated lists and multi-room responses', () => {
    expect((maskBookingResponse([booking()]) as any)[0].guest.id_number).toBe('*********9087');
    const list: any = maskBookingResponse({ data: [booking()], meta: { total: 1 } });
    expect(list.data[0].guest.id_number).toBe('*********9087');
    expect(list.meta.total).toBe(1);
    const group: any = maskBookingResponse({ groupId: 'g', bookings: [booking(), booking()] });
    expect(group.bookings.every((b: any) => b.guest.id_number === '*********9087')).toBe(true);
  });

  it('passes through values without a guest', () => {
    expect(maskBookingResponse({ success: true })).toEqual({ success: true });
    expect(maskBookingResponse(null)).toBeNull();
    expect(withMaskedBookingGuest({ id: 'x', guest: null } as any)).toEqual({ id: 'x', guest: null });
  });
});
