import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { ACCESS_COOKIE } from '../strategies/jwt.strategy';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const REQUIRED_HEADER = 'x-requested-with';
const REQUIRED_VALUE = 'propertyos';

/**
 * CSRF protection for cookie-authenticated requests.
 *
 * Because the access token is now sent as an httpOnly cookie, the browser
 * attaches it automatically on cross-site form posts. We require a custom
 * header (`X-Requested-With: propertyos`) on every state-changing request that
 * authenticates via the cookie. Simple cross-site forms cannot set custom
 * headers, so this blocks CSRF while leaving Bearer-token API clients (which
 * are immune to CSRF) untouched.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();

    if (SAFE_METHODS.has(req.method)) return true;

    const cookies = (req as any)?.cookies;
    const hasAuthCookie = !!(cookies && cookies[ACCESS_COOKIE]);
    const authHeader = req.headers['authorization'];
    const usesBearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ');

    // Only cookie-authenticated requests are subject to CSRF.
    if (!hasAuthCookie || usesBearer) return true;

    const header = req.headers[REQUIRED_HEADER];
    const value = Array.isArray(header) ? header[0] : header;
    if (value !== REQUIRED_VALUE) {
      throw new ForbiddenException('Missing or invalid CSRF header');
    }
    return true;
  }
}
