import { DynamicModule, Module } from '@nestjs/common';

// e2e stub: @nestjs/bullmq is ESM-only and can't be loaded by ts-jest.
// Without an EMAIL_ENQUEUER provider, EmailProvider sends synchronously.
@Module({})
export class QueueModule {
  static forRoot(): DynamicModule {
    return { module: QueueModule };
  }
}
