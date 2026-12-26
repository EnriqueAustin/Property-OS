import { INestApplication } from '@nestjs/common';
import { createE2eApp, describeWithDb } from './support/app';
import { http } from './support/http';

describeWithDb('Application', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createE2eApp();
  }, 90_000);

  afterAll(async () => {
    await app?.close();
  });

  it('answers the health check at the root', async () => {
    const res = await http(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { status: 'ok' } });
  });

  it('serves the API under /api and requires sign-in by default', async () => {
    expect((await http(app).get('/api/properties')).status).toBe(401);
    expect((await http(app).get('/properties')).status).toBe(404);
  });
});
