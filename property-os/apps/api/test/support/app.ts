import './env';
import { INestApplication, Type, ValidationPipe } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { ThrottlerStorage } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { ResponseInterceptor } from '../../src/common/interceptors/response.interceptor';
import { StorageService } from '../../src/modules/storage/storage.service';

/** `describe` when global-setup found the database, otherwise a visible skip. */
export const describeWithDb = process.env.E2E_DB_DOWN
  ? describe.skip
  : describe;

const neverThrottled = {
  increment: () =>
    Promise.resolve({
      totalHits: 1,
      timeToExpire: 1,
      isBlocked: false,
      timeToBlockExpire: 0,
    }),
};

export const fakeStorage = {
  save: (file: { originalname: string }) => {
    const key = `e2e-${file.originalname}`;
    return Promise.resolve({ key, url: `/uploads/${key}` });
  },
  saveMany: (files: { originalname: string }[]) =>
    Promise.all(files.map(fakeStorage.save)),
  delete: jest.fn(() => Promise.resolve()),
};

/** The real application, configured as in main.ts, with only the outside world stubbed. */
export async function createE2eApp(
  providers: [token: Type, fake: object][] = [],
): Promise<INestApplication> {
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ThrottlerStorage)
    .useValue(neverThrottled)
    .overrideProvider(StorageService)
    .useValue(fakeStorage);
  for (const [token, fake] of providers)
    builder.overrideProvider(token).useValue(fake);
  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication({
    rawBody: true,
    logger: process.env.E2E_LOG ? ['error'] : false,
  });
  app.use(cookieParser());
  app.setGlobalPrefix('api', {
    exclude: ['health', 'health/live', 'health/ready'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.init();

  const scheduler = app.get(SchedulerRegistry);
  scheduler.getCronJobs().forEach((job) => void job.stop());
  scheduler.getIntervals().forEach((name) => scheduler.deleteInterval(name));
  return app;
}
