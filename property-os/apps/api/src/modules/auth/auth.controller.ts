import {
  Controller,
  Post,
  Body,
  UnauthorizedException,
  ForbiddenException,
  Get,
  Request,
  UseGuards,
  Req,
  Res,
  HttpCode,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request as ExpressRequest, Response } from 'express';
import { AuthService, Tokens } from './auth.service';
import { InvitationService } from './invitation.service';
import { Public } from '../../common/decorators/public.decorator';
import { RegisterDto } from './dto/register.dto';
import { ACCESS_COOKIE } from './strategies/jwt.strategy';
import {
  LoginDto,
  RefreshTokenDto,
  LogoutDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  GoogleExchangeDto,
  AcceptInviteDto,
  InvitationTokenDto,
  VerifyEmailDto,
  TwoFactorVerifyDto,
  TwoFactorCodeDto,
  DisableTwoFactorDto,
  ChangePasswordDto,
  ImpersonationStartDto,
} from './dto/login.dto';

const REFRESH_COOKIE = 'pos_refresh';
const ADMIN_COOKIE = 'pos_admin';
const REFRESH_COOKIE_PATH = '/api/auth/refresh';
const ACCESS_MAX_AGE = 15 * 60 * 1000; // 15 min
const REFRESH_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

@Controller('auth')
@Throttle({ default: { ttl: 60000, limit: 5 } })
export class AuthController {
  constructor(
    private authService: AuthService,
    private invitations: InvitationService,
    private config: ConfigService,
    private jwtService: JwtService,
  ) {}

  private cookieBase() {
    const isProd = process.env.NODE_ENV === 'production';
    return { httpOnly: true, secure: isProd, sameSite: 'lax' as const };
  }

  private setAuthCookies(res: Response, tokens: Tokens) {
    res.cookie(ACCESS_COOKIE, tokens.accessToken, {
      ...this.cookieBase(),
      path: '/',
      maxAge: ACCESS_MAX_AGE,
    });
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      ...this.cookieBase(),
      path: REFRESH_COOKIE_PATH,
      maxAge: REFRESH_MAX_AGE,
    });
  }

  private clearAuthCookies(res: Response) {
    res.clearCookie(ACCESS_COOKIE, { ...this.cookieBase(), path: '/' });
    res.clearCookie(REFRESH_COOKIE, { ...this.cookieBase(), path: REFRESH_COOKIE_PATH });
  }

  @Public()
  @Post('login')
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.authService.validateUser(dto.email, dto.password);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (user.two_factor_enabled) {
      return {
        twoFactorRequired: true,
        challengeToken: this.authService.createTwoFactorChallenge(user.id),
      };
    }
    const result = await this.authService.login(user);
    this.setAuthCookies(res, result.tokens);
    return result;
  }

  @Public()
  @Post('register')
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.register(dto);
    this.setAuthCookies(res, result.tokens);
    return result;
  }

  @Public()
  @Post('refresh')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = (req as any).cookies?.[REFRESH_COOKIE] || dto.refreshToken;
    if (!token) throw new UnauthorizedException('No refresh token');
    const tokens = await this.authService.refreshTokens(token);
    this.setAuthCookies(res, tokens);
    return tokens;
  }

  @Public()
  @Post('logout')
  async logout(
    @Body() dto: LogoutDto,
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = (req as any).cookies?.[REFRESH_COOKIE] || dto.refreshToken;
    const result = await this.authService.logout(token);
    this.clearAuthCookies(res);
    return result;
  }

  @Public()
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Public()
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.newPassword);
  }

  /** Accept a staff invitation by choosing a password (no sign-in yet). */
  @Public()
  @Post('accept-invite')
  async acceptInvite(@Body() dto: AcceptInviteDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.invitations.acceptWithPassword(dto.token, dto.password);
    this.setAuthCookies(res, result.tokens);
    return result;
  }

  // POST keeps the token out of URLs and access logs.
  @Public()
  @Post('invitation')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  describeInvitation(@Body() dto: InvitationTokenDto) {
    return this.invitations.describe(dto.token);
  }

  /** Accept a staff invitation with the account that is signed in. */
  @Post('invitation/accept')
  acceptInvitation(@Request() req, @Body() dto: InvitationTokenDto) {
    return this.invitations.acceptAsUser(dto.token, req.user.sub ?? req.user.userId);
  }

  @Public()
  @Post('invitation/decline')
  declineInvitation(@Body() dto: InvitationTokenDto) {
    return this.invitations.decline(dto.token);
  }

  @Public()
  @Post('verify-email')
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.authService.verifyEmail(dto.token);
  }

  @Post('resend-verification')
  @Throttle({ default: { ttl: 60000, limit: 3 } })
  async resendVerification(@Request() req) {
    return this.authService.resendVerification(req.user.sub ?? req.user.userId);
  }

  // -- Two-factor -------------------------------------------------------------

  @Public()
  @Post('2fa/verify')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async verifyTwoFactor(
    @Body() dto: TwoFactorVerifyDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyTwoFactor(dto.challengeToken, dto.code);
    this.setAuthCookies(res, result.tokens);
    return result;
  }

  @Post('2fa/setup')
  async setupTwoFactor(@Request() req) {
    return this.authService.setupTwoFactor(req.user.sub ?? req.user.userId);
  }

  @Post('2fa/enable')
  async enableTwoFactor(@Request() req, @Body() dto: TwoFactorCodeDto) {
    return this.authService.enableTwoFactor(req.user.sub ?? req.user.userId, dto.code);
  }

  @Post('2fa/disable')
  async disableTwoFactor(@Request() req, @Body() dto: DisableTwoFactorDto) {
    return this.authService.disableTwoFactor(req.user.sub ?? req.user.userId, {
      code: dto.code,
      password: dto.password,
    });
  }

  @Post('change-password')
  async changePassword(
    @Request() req,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.changePassword(
      req.user.sub ?? req.user.userId,
      dto.currentPassword,
      dto.newPassword,
    );
    this.setAuthCookies(res, result.tokens);
    return { message: result.message, tokens: result.tokens };
  }

  // -- Admin impersonation ----------------------------------------------------

  /**
   * Begin impersonating a tenant. Only a platform admin may call this. `token`
   * is a short-lived access token the admin console minted for the target user.
   * The admin's own access cookie is stashed in a separate cookie so it can be
   * restored on exit.
   */
  @Post('impersonation/start')
  async impersonationStart(
    @Request() reqUser,
    @Body() dto: ImpersonationStartDto,
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!reqUser.user?.platform_role) {
      throw new ForbiddenException('Platform admin only');
    }
    // The token must be a valid, unexpired access JWT.
    try {
      this.jwtService.verify(dto.token);
    } catch {
      throw new UnauthorizedException('Invalid impersonation token');
    }
    const current = (req as any).cookies?.[ACCESS_COOKIE];
    if (current) {
      res.cookie(ADMIN_COOKIE, current, {
        ...this.cookieBase(),
        path: '/',
        maxAge: ACCESS_MAX_AGE,
      });
    }
    res.cookie(ACCESS_COOKIE, dto.token, {
      ...this.cookieBase(),
      path: '/',
      maxAge: ACCESS_MAX_AGE,
    });
    return { message: 'Impersonation started' };
  }

  /** Stop impersonating and restore the admin's own session. */
  @Post('impersonation/exit')
  async impersonationExit(
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const admin = (req as any).cookies?.[ADMIN_COOKIE];
    if (admin) {
      res.cookie(ACCESS_COOKIE, admin, {
        ...this.cookieBase(),
        path: '/',
        maxAge: ACCESS_MAX_AGE,
      });
      res.clearCookie(ADMIN_COOKIE, { ...this.cookieBase(), path: '/' });
      return { message: 'Impersonation ended' };
    }
    return { message: 'No impersonation session' };
  }

  // -- Google OAuth -----------------------------------------------------------

  @Public()
  @Post('google/exchange')
  async googleExchange(
    @Body() dto: GoogleExchangeDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.completeGoogleExchange(dto.code);
    if ('twoFactorRequired' in result) {
      return result;
    }
    this.setAuthCookies(res, result.tokens);
    return result;
  }

  @Public()
  @Get('google')
  @UseGuards(AuthGuard('google'))
  googleLogin() {}

  @Public()
  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  async googleCallback(@Request() req, @Res() res: Response) {
    const user = await this.authService.findOrCreateGoogleUser(req.user);
    const frontendUrl = this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000';
    // Don't leak tokens via the URL (history/logs/Referer). Hand over a
    // short-lived one-time code the SPA exchanges via POST /auth/google/exchange.
    const code = await this.authService.createGoogleExchangeCode(user.id);
    const params = new URLSearchParams({ code });
    res.redirect(`${frontendUrl}/login/callback?${params.toString()}`);
  }

  @Get('profile')
  @Throttle({ default: { ttl: 60000, limit: 120 } })
  getProfile(@Request() req) {
    return req.user;
  }

  // Read on every page load, by all staff behind the property's one IP.
  @Get('me')
  @Throttle({ default: { ttl: 60000, limit: 120 } })
  async getMe(@Request() req) {
    return this.authService.getUser(req.user.sub ?? req.user.userId);
  }
}
