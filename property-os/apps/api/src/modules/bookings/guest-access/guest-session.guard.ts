import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { GuestSessionPayload } from './guest-access.service';

/**
 * Enforces a short-lived guest session minted by the magic-link flow (audit S4)
 * on the sensitive public guest-portal routes (full details, cancel, modify,
 * pay, data export, erasure).
 *
 * The guard is intentionally dependency-free: it verifies the JWT with its own
 * `JwtService` instance and reads secrets from the environment. That lets it be
 * attached via `@UseGuards(GuestSessionGuard)` in any module (bookings, guests)
 * without wiring a provider into those modules.
 */
@Injectable()
export class GuestSessionGuard implements CanActivate {
  private readonly jwt = new JwtService({});

  private secret(): string {
    return (
      process.env.GUEST_JWT_SECRET ?? process.env.JWT_SECRET ?? 'dev-secret'
    );
  }

  /**
   * Non-throwing verification for routes where a guest session only unlocks
   * extra data. Returns the payload, or null for a missing/invalid token.
   */
  verifyOptional(req: any): GuestSessionPayload | null {
    const header: string | undefined = req?.headers?.authorization;
    const token =
      header && header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) return null;
    try {
      const payload = this.jwt.verify<GuestSessionPayload>(token, {
        secret: this.secret(),
        audience: 'guest',
      });
      if (payload?.scope !== 'guest' || !payload.bookingId) return null;
      return payload;
    } catch {
      return null;
    }
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const header: string | undefined = req.headers?.authorization;
    const token =
      header && header.startsWith('Bearer ') ? header.slice(7).trim() : null;

    if (!token) {
      throw new UnauthorizedException('Guest session required');
    }

    const payload = this.verifyOptional(req);
    if (!payload) {
      throw new UnauthorizedException('Invalid or expired guest session');
    }

    req.guestSession = payload;
    return true;
  }
}

/** Convenience accessor for the verified guest session on the request. */
export function guestSessionOf(req: any): GuestSessionPayload {
  const session: GuestSessionPayload | undefined = req?.guestSession;
  if (!session) {
    throw new UnauthorizedException('Guest session required');
  }
  return session;
}
