import {
  type ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { SentryExceptionCaptured } from '@sentry/nestjs';

const STATUS_CODE_MAP: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'AUTH_UNAUTHORIZED',
  403: 'AUTH_FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
};

const MESSAGE_CODE_MAP: Record<string, string> = {
  'Invalid credentials': 'AUTH_INVALID_CREDENTIALS',
  'Email already registered': 'AUTH_EMAIL_EXISTS',
  'Invalid or expired reset token': 'AUTH_RESET_TOKEN_INVALID',
  'Invalid refresh token': 'AUTH_REFRESH_INVALID',
  'No available room': 'BOOK_NO_AVAILABILITY',
  'Booking not found': 'BOOK_NOT_FOUND',
  'Guest not found': 'BOOK_GUEST_NOT_FOUND',
  'Property not found': 'PROP_NOT_FOUND',
  'Room type not found': 'INV_ROOM_TYPE_NOT_FOUND',
  'PayFast is not configured': 'PAY_PAYFAST_NOT_CONFIGURED',
  'Payment not found': 'PAY_NOT_FOUND',
  'Booking has no outstanding balance': 'PAY_NO_BALANCE',
  'Room is no longer available for those dates': 'BOOK_NO_AVAILABILITY',
};

const PG_EXCLUSION_VIOLATION = '23P01';
const PG_UNIQUE_VIOLATION = '23505';
const PG_SERIALIZATION_FAILURE = '40001';
const PG_DEADLOCK_DETECTED = '40P01';

/** TypeORM wraps driver errors in QueryFailedError, exposing pg's code on .code / .driverError.code. */
function getPgCode(e: unknown): string | undefined {
  if (typeof e !== 'object' || e === null) return undefined;
  const err = e as any;
  const code = err.driverError?.code ?? err.code;
  return typeof code === 'string' ? code : undefined;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');

  @SentryExceptionCaptured()
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let details: any = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (typeof body === 'object' && body !== null) {
        const b = body as any;
        message = b.message || message;
        if (Array.isArray(b.message)) {
          details = b.message;
          message = 'Validation failed';
        }
      }
    } else {
      const pgCode = getPgCode(exception);
      // Postgres integrity violations are client-caused conflicts, not 500s.
      // 23P01 exclusion_violation: the prevent_double_booking GiST constraint
      // fired in a concurrent-booking race (UAT T03-F13).
      // 23505 unique_violation: duplicate of an existing record.
      if (pgCode === PG_EXCLUSION_VIOLATION) {
        status = HttpStatus.CONFLICT;
        message = 'Room is no longer available for those dates';
      } else if (pgCode === PG_SERIALIZATION_FAILURE || pgCode === PG_DEADLOCK_DETECTED) {
        // A concurrent transaction won the race (booking create runs at a
        // strict isolation level), so this is a conflict the client may retry.
        status = HttpStatus.CONFLICT;
        message = 'Another change to this booking or room happened at the same time; please retry';
      } else if (pgCode === PG_UNIQUE_VIOLATION) {
        status = HttpStatus.CONFLICT;
        message = 'A record with these details already exists';
      } else if ((exception as any)?.type === 'entity.too.large') {
        // body-parser rejects oversized bodies before Nest sees them; these
        // are client errors, not 500s (UAT T08-F7).
        status = HttpStatus.PAYLOAD_TOO_LARGE;
        message = 'Request body too large';
      } else if ((exception as any)?.type === 'entity.parse.failed') {
        status = HttpStatus.BAD_REQUEST;
        message = 'Malformed JSON body';
      }
    }

    // Unexpected errors must leave a trace: the request log only records the
    // status, so without this a production 500 has no root cause anywhere.
    if (status >= 500) {
      const err = exception as any;
      this.logger.error(
        `${err?.name ?? 'Error'}: ${err?.message ?? String(exception)}` +
          (err?.code ? ` (code ${err.code})` : ''),
        err?.stack,
      );
    }

    const code =
      (typeof message === 'string' && MESSAGE_CODE_MAP[message]) ||
      STATUS_CODE_MAP[status] ||
      'UNKNOWN_ERROR';

    response.status(status).json({
      success: false,
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    });
  }
}
