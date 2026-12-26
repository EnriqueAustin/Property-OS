import { ArgumentsHost, BadRequestException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { HttpExceptionFilter } from './http-exception.filter';

function run(exception: unknown) {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }) }),
  } as unknown as ArgumentsHost;
  new HttpExceptionFilter().catch(exception, host);
  return { status: status.mock.calls[0][0], body: json.mock.calls[0][0] };
}

const pgError = (code: string) => {
  const driverError: any = new Error('pg error');
  driverError.code = code;
  return new QueryFailedError('INSERT ...', [], driverError);
};

describe('HttpExceptionFilter', () => {
  it('maps exclusion violation 23P01 to 409 with a friendly message', () => {
    const { status, body } = run(pgError('23P01'));
    expect(status).toBe(409);
    expect(body.error.message).toBe('Room is no longer available for those dates');
    expect(body.error.code).toBe('BOOK_NO_AVAILABILITY');
  });

  it('maps unique violation 23505 to 409', () => {
    const { status, body } = run(pgError('23505'));
    expect(status).toBe(409);
    expect(body.error.code).toBe('CONFLICT');
  });

  it.each(['40001', '40P01'])('maps concurrency failure %s to a retryable 409', (pgCode) => {
    const { status, body } = run(pgError(pgCode));
    expect(status).toBe(409);
    expect(body.error.code).toBe('CONFLICT');
  });

  it('maps oversized and malformed bodies to 413 and 400', () => {
    expect(run(Object.assign(new Error('too big'), { type: 'entity.too.large' })).status).toBe(413);
    expect(run(Object.assign(new Error('bad json'), { type: 'entity.parse.failed' })).status).toBe(400);
  });

  it('leaves other database errors as 500 without leaking details', () => {
    const { status, body } = run(pgError('23503'));
    expect(status).toBe(500);
    expect(body.error.message).toBe('Internal server error');
  });

  it('keeps HttpException handling', () => {
    const { status, body } = run(new BadRequestException('bad'));
    expect(status).toBe(400);
    expect(body.error.message).toBe('bad');
  });
});
