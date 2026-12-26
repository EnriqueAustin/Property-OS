import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ChannexController } from './channex.controller';

function makeConfig(secret: string | undefined): any {
  return { get: jest.fn((_k: string, def?: any) => (secret !== undefined ? secret : def)) };
}

describe('ChannexController — webhook auth', () => {
  let channex: { handleWebhook: jest.Mock };

  beforeEach(() => {
    channex = { handleWebhook: jest.fn().mockResolvedValue({ processed: 2 }) };
  });

  it('refuses when no webhook secret is configured', async () => {
    const controller = new ChannexController(channex as any, makeConfig(''));
    await expect(
      controller.webhook('anything', undefined, {}),
    ).rejects.toThrow(ForbiddenException);
    expect(channex.handleWebhook).not.toHaveBeenCalled();
  });

  it('rejects a request with the wrong secret', async () => {
    const controller = new ChannexController(channex as any, makeConfig('right-secret'));
    await expect(
      controller.webhook('wrong-secret', undefined, {}),
    ).rejects.toThrow(UnauthorizedException);
    expect(channex.handleWebhook).not.toHaveBeenCalled();
  });

  it('rejects a request with a missing secret', async () => {
    const controller = new ChannexController(channex as any, makeConfig('right-secret'));
    await expect(
      controller.webhook(undefined, undefined, {}),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('accepts a matching secret in the header and re-pulls the feed', async () => {
    const controller = new ChannexController(channex as any, makeConfig('right-secret'));
    const res = await controller.webhook('right-secret', undefined, {
      property_id: 'prop-1',
    });
    expect(res).toEqual({ ok: true, processed: 2 });
    expect(channex.handleWebhook).toHaveBeenCalledWith('prop-1');
  });

  it('takes propertyId from the query when the body has none', async () => {
    const controller = new ChannexController(channex as any, makeConfig('right-secret'));
    const res = await controller.webhook('right-secret', 'prop-2', {});
    expect(res.ok).toBe(true);
    expect(channex.handleWebhook).toHaveBeenCalledWith('prop-2');
  });

  it('is not fooled by a secret that is a prefix of the real one', async () => {
    const controller = new ChannexController(channex as any, makeConfig('right-secret'));
    await expect(
      controller.webhook('right', undefined, {}),
    ).rejects.toThrow(UnauthorizedException);
  });
});
