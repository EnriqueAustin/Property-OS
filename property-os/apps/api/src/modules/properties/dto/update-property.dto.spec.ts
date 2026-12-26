import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdatePropertyDto } from './update-property.dto';

const opts = { whitelist: true, forbidNonWhitelisted: true };

describe('UpdatePropertyDto (C1/C2)', () => {
  it('accepts the Settings › Property payload', async () => {
    const dto = plainToInstance(UpdatePropertyDto, {
      name: 'Sea View', description: '', email: null, phone: null,
      check_in_time: '14:00', check_out_time: '10:00', min_stay_nights: 1,
      deposit_required: false, deposit_percentage: 0, booking_mode: 'hotel',
      cancellation_policy: '', google_analytics_id: '', wifi_name: 'Guest',
      wifi_password: 'pw', house_rules: 'No smoking', local_tips: '', emergency_contact: '',
    });
    expect(await validate(dto, opts)).toEqual([]);
  });

  it('accepts the setup wizard step 3 payload', async () => {
    const dto = plainToInstance(UpdatePropertyDto, {
      min_stay_nights: 1, max_stay_nights: 30, deposit_required: false, deposit_percentage: 50,
      cancellation_policy: 'Free cancellation', wifi_name: '', wifi_password: '',
      house_rules: '', local_tips: '', is_published: true,
    });
    expect(await validate(dto, opts)).toEqual([]);
  });

  it('rejects non-string guest info', async () => {
    const dto = plainToInstance(UpdatePropertyDto, { wifi_name: 123 });
    const errors = await validate(dto, opts);
    expect(errors.map((e) => e.property)).toContain('wifi_name');
  });
});
