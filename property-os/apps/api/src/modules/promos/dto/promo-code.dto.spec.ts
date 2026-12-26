import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePromoCodeDto, UpdatePromoCodeDto } from './promo-code.dto';

const check = async (cls: any, body: object) =>
  validate(plainToInstance(cls, body), { whitelist: true, forbidNonWhitelisted: true });

describe('Promo code DTO validation (C3)', () => {
  const base = { code: 'SAVE10', discountType: 'percentage' };

  it.each([150, 100.01, 0, -5])('rejects percentage value %s', async (v) => {
    expect((await check(CreatePromoCodeDto, { ...base, discountValue: v })).length).toBeGreaterThan(0);
  });

  it.each([1, 10, 100])('accepts percentage value %s', async (v) => {
    expect(await check(CreatePromoCodeDto, { ...base, discountValue: v })).toHaveLength(0);
  });

  it.each([0, -1])('rejects fixed value %s', async (v) => {
    expect(
      (await check(CreatePromoCodeDto, { ...base, discountType: 'fixed', discountValue: v })).length,
    ).toBeGreaterThan(0);
  });

  it('accepts a fixed value above 100', async () => {
    expect(
      await check(CreatePromoCodeDto, { ...base, discountType: 'fixed', discountValue: 500 }),
    ).toHaveLength(0);
  });

  it('rejects non-positive values on update', async () => {
    expect((await check(UpdatePromoCodeDto, { discountValue: 0 })).length).toBeGreaterThan(0);
  });
});
