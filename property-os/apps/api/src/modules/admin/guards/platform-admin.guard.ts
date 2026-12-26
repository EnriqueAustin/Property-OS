import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';

/**
 * Restricts a route to platform super-admins.
 *
 * The global {@link JwtAuthGuard} runs first and populates `req.user`. W-F's
 * jwt strategy puts the user's `platform_role` on `req.user` (and rejects
 * suspended users), so here we only need to assert the role.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const platformRole: string | undefined = req.user?.platform_role;

    if (platformRole !== 'super_admin') {
      throw new ForbiddenException('Platform administrator access required');
    }

    return true;
  }
}
