import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Request } from 'express';
import { User } from '../../users/entities/user.entity';

export const ACCESS_COOKIE = 'pos_access';

/** Read the access token from the httpOnly cookie, falling back to null. */
export function cookieExtractor(req: Request): string | null {
  const cookies = (req as any)?.cookies;
  if (cookies && typeof cookies[ACCESS_COOKIE] === 'string') {
    return cookies[ACCESS_COOKIE];
  }
  return null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    @InjectRepository(User)
    private usersRepository: Repository<User>,
  ) {
    super({
      // Prefer the httpOnly cookie; fall back to the Bearer header so the
      // booking widget and server-to-server API clients keep working.
      jwtFromRequest: ExtractJwt.fromExtractors([
        cookieExtractor,
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET') ?? 'dev-secret',
    });
  }

  async validate(payload: any) {
    const userId = payload?.sub;
    // Load the user so suspension and platform_role take effect immediately.
    const user = userId
      ? await this.usersRepository.findOne({ where: { id: userId } })
      : null;

    if (!user || !user.is_active) {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (user.suspended_at) {
      throw new UnauthorizedException('Account suspended');
    }

    return {
      userId: user.id,
      sub: user.id,
      email: user.email,
      role: user.role,
      platform_role: user.platform_role ?? null,
      email_verified: user.email_verified,
    };
  }
}
