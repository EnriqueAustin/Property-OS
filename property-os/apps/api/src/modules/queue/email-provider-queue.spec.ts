// @nestjs/bullmq ships ESM that ts-jest does not transform; stub the decorator
// so EmailQueueService can be imported in unit tests without a real queue.
jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
}));

import { ConfigService } from '@nestjs/config';
import { EmailProvider } from '../notifications/providers/email.provider';
import { EmailQueueService } from './email-queue.service';

function makeConfig(values: Record<string, any> = {}): ConfigService {
  return {
    get: (key: string, def?: any) => (key in values ? values[key] : def),
  } as unknown as ConfigService;
}

describe('EmailProvider queue integration', () => {
  const payload = { to: 'guest@example.com', subject: 'Hi', html: '<p>Hi</p>' };

  it('enqueues and does not send synchronously when the queue is enabled', async () => {
    const queue = {
      enabled: true,
      enqueue: jest.fn().mockResolvedValue(true),
    } as unknown as EmailQueueService;

    // RESEND_API_KEY present so we can prove sendNow is NOT called.
    const provider = new EmailProvider(makeConfig({ RESEND_API_KEY: 'test' }), queue);
    const sendNowSpy = jest.spyOn(provider, 'sendNow');

    const res = await provider.send(payload);

    expect(res.success).toBe(true);
    expect(queue.enqueue).toHaveBeenCalledWith(payload);
    expect(sendNowSpy).not.toHaveBeenCalled();
  });

  it('falls back to a synchronous send when the queue is disabled', async () => {
    const queue = {
      enabled: false,
      enqueue: jest.fn(),
    } as unknown as EmailQueueService;

    // No RESEND_API_KEY → sendNow returns the stub failure, proving fallback ran.
    const provider = new EmailProvider(makeConfig(), queue);
    const sendNowSpy = jest.spyOn(provider, 'sendNow');

    const res = await provider.send(payload);

    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(sendNowSpy).toHaveBeenCalledWith(payload);
    expect(res.success).toBe(false);
    expect(res.error).toContain('RESEND_API_KEY');
  });

  it('falls back to a synchronous send when enqueue fails', async () => {
    const queue = {
      enabled: true,
      enqueue: jest.fn().mockResolvedValue(false),
    } as unknown as EmailQueueService;

    const provider = new EmailProvider(makeConfig({ RESEND_API_KEY: 'test' }), queue);
    const sendNowSpy = jest.spyOn(provider, 'sendNow').mockResolvedValue({ success: true });

    await provider.send(payload);

    expect(queue.enqueue).toHaveBeenCalled();
    expect(sendNowSpy).toHaveBeenCalledWith(payload);
  });

  it('says so at once when email is not set up, instead of queueing it', async () => {
    const queue = { enabled: true, enqueue: jest.fn() } as unknown as EmailQueueService;
    expect((await new EmailProvider(makeConfig(), queue).send(payload)).success).toBe(false);
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('works with no queue service injected (optional dependency)', async () => {
    const provider = new EmailProvider(makeConfig());
    const sendNowSpy = jest.spyOn(provider, 'sendNow');
    await provider.send(payload);
    expect(sendNowSpy).toHaveBeenCalledWith(payload);
  });
});

describe('EmailQueueService', () => {
  afterEach(() => {
    delete process.env.QUEUE_DISABLED;
  });

  it('reports disabled and does not enqueue when no queue is wired', async () => {
    const svc = new EmailQueueService(undefined);
    expect(svc.enabled).toBe(false);
    await expect(svc.enqueue({ to: 'a@b.c', subject: 's', html: 'h' })).resolves.toBe(false);
  });

  it('reports disabled when QUEUE_DISABLED=true even with a queue', async () => {
    process.env.QUEUE_DISABLED = 'true';
    const queue = { add: jest.fn() } as any;
    const svc = new EmailQueueService(queue);
    expect(svc.enabled).toBe(false);
    await expect(svc.enqueue({ to: 'a@b.c', subject: 's', html: 'h' })).resolves.toBe(false);
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('adds a job when enabled', async () => {
    const queue = { add: jest.fn().mockResolvedValue(undefined) } as any;
    const svc = new EmailQueueService(queue);
    expect(svc.enabled).toBe(true);
    await expect(svc.enqueue({ to: 'a@b.c', subject: 's', html: 'h' })).resolves.toBe(true);
    expect(queue.add).toHaveBeenCalled();
  });
});
