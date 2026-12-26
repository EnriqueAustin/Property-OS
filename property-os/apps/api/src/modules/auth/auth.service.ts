import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { generateSecret, generateURI, verify as verifyOtp } from 'otplib';
import * as QRCode from 'qrcode';
import type { Redis } from 'ioredis';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { RefreshToken } from '../users/entities/refresh-token.entity';
import { RegisterDto } from './dto/register.dto';
import { EmailProvider, maskEmail } from '../notifications/providers/email.provider';
import { escapeHtml } from '../notifications/templates/html-escape.util';
import { encrypt, decrypt } from '../accounting/crypto.util';
import { REDIS_CLIENT } from '../../common/cache/cache.service';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour
const GOOGLE_CODE_TTL_MS = 2 * 60 * 1000; // 2 minutes
const VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const TWO_FACTOR_CHALLENGE_TTL = '5m';
const RECOVERY_CODE_COUNT = 10;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  // In-memory fallback for the Google OAuth one-time code when Redis is absent.
  private readonly googleCodes = new Map<string, { userId: string; expires: number }>();

  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    @InjectRepository(RefreshToken)
    private refreshTokensRepository: Repository<RefreshToken>,
    private jwtService: JwtService,
    private config: ConfigService,
    private emailProvider: EmailProvider,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis,
  ) {}

  private getEncryptionKey(): string {
    return (
      this.config.get<string>('AUTH_ENCRYPTION_KEY') ||
      this.config.get<string>('ACCOUNTING_ENCRYPTION_KEY') ||
      'dev-key-change-in-production'
    );
  }

  private normalizeEmail(email: string): string {
    return (email ?? '').trim().toLowerCase();
  }

  private sha256(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  async validateUser(email: string, pass: string): Promise<any> {
    const user = await this.usersRepository.findOne({
      where: { email: this.normalizeEmail(email) },
    });
    if (user && user.password_hash && (await bcrypt.compare(pass, user.password_hash))) {
      if (user.suspended_at) {
        throw new UnauthorizedException('Account suspended');
      }
      return this.sanitizeUser(user);
    }
    return null;
  }

  /** Strip secrets before returning a user object to a caller. */
  private sanitizeUser(user: User) {
    const {
      password_hash,
      password_reset_token,
      password_reset_expires,
      invite_token,
      invite_expires,
      email_verification_token,
      email_verification_expires,
      two_factor_secret,
      two_factor_recovery_codes,
      ...result
    } = user;
    return result;
  }

  async login(user: any) {
    const tokens = await this.issueTokens(user);

    await this.usersRepository.update(user.id, { last_login_at: new Date() });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
      },
      tokens,
    };
  }

  async refreshTokens(refreshToken: string): Promise<Tokens> {
    let payload: any;
    try {
      payload = this.jwtService.verify(refreshToken, {
        secret: this.getRefreshSecret(),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (!payload?.jti || !payload?.sub) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const row = await this.refreshTokensRepository.findOne({
      where: { id: payload.jti },
    });
    if (!row) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Reuse detection: a revoked token being presented means the chain leaked.
    if (row.revoked_at) {
      await this.revokeFamily(row.family_id);
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    if (row.expires_at.getTime() < Date.now()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    if (row.token_hash !== this.sha256(refreshToken)) {
      // Token id matched but secret didn't — treat as compromise.
      await this.revokeFamily(row.family_id);
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.usersRepository.findOne({ where: { id: payload.sub } });
    if (!user || !user.is_active) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Rotate within the same family.
    const next = await this.createSession(user, row.family_id);
    row.revoked_at = new Date();
    row.replaced_by = next.jti;
    await this.refreshTokensRepository.save(row);

    return next.tokens;
  }

  async logout(refreshToken: string): Promise<{ message: string }> {
    if (refreshToken) {
      try {
        const payload: any = this.jwtService.verify(refreshToken, {
          secret: this.getRefreshSecret(),
        });
        if (payload?.jti) {
          const row = await this.refreshTokensRepository.findOne({
            where: { id: payload.jti },
          });
          if (row && !row.revoked_at) {
            await this.revokeFamily(row.family_id);
          }
        }
      } catch {
        // Ignore invalid tokens — logout is idempotent.
      }
    }
    return { message: 'Logged out' };
  }

  async getUser(id: string) {
    const user = await this.usersRepository.findOne({ where: { id } });
    if (!user) throw new UnauthorizedException('User not found');
    const sanitized = this.sanitizeUser(user);
    // Expose derived flags the UI needs without leaking secrets.
    return {
      ...sanitized,
      two_factor_enabled: user.two_factor_enabled,
      email_verified: user.email_verified,
      platform_role: user.platform_role ?? null,
    };
  }

  async register(dto: RegisterDto) {
    const email = this.normalizeEmail(dto.email);
    const existing = await this.usersRepository.findOne({ where: { email } });
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 12);
    const user = this.usersRepository.create({
      email,
      password_hash: hashedPassword,
      first_name: dto.first_name,
      last_name: dto.last_name,
      phone: dto.phone,
      accepted_terms_at: dto.acceptTerms ? new Date() : null,
    });
    const saved = await this.usersRepository.save(user);

    // Fire-and-forget verification email (does not block signup).
    await this.sendVerificationEmail(saved);

    const tokens = await this.issueTokens(saved);

    return {
      user: {
        id: saved.id,
        email: saved.email,
        firstName: saved.first_name,
        lastName: saved.last_name,
      },
      tokens,
    };
  }

  // -- Email verification -----------------------------------------------------

  /** Generate a hashed 24h verification token and email the link. */
  async sendVerificationEmail(user: User): Promise<void> {
    if (user.email_verified) return;
    const token = crypto.randomBytes(32).toString('hex');
    user.email_verification_token = this.sha256(token);
    user.email_verification_expires = new Date(Date.now() + VERIFY_TTL_MS);
    await this.usersRepository.save(user);

    const link = `${this.getFrontendUrl()}/verify-email?token=${token}`;
    await this.sendMail(
      user.email,
      'Verify your PropertyOS email',
      this.verifyEmailTemplate(user.first_name, link),
    );
  }

  async verifyEmail(token: string) {
    const hashed = this.sha256(token ?? '');
    const user = await this.usersRepository.findOne({
      where: { email_verification_token: hashed },
    });
    if (
      !user ||
      !user.email_verification_expires ||
      user.email_verification_expires.getTime() < Date.now()
    ) {
      throw new BadRequestException('Invalid or expired verification token');
    }
    user.email_verified = true;
    user.email_verification_token = null;
    user.email_verification_expires = null;
    await this.usersRepository.save(user);
    return { message: 'Email verified' };
  }

  async resendVerification(userId: string) {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');
    if (user.email_verified) {
      return { message: 'Email already verified' };
    }
    await this.sendVerificationEmail(user);
    return { message: 'Verification email sent' };
  }

  async findOrCreateGoogleUser(profile: {
    googleId: string;
    email: string;
    firstName: string;
    lastName: string;
    avatar?: string;
  }) {
    const email = this.normalizeEmail(profile.email);
    let user = await this.usersRepository.findOne({
      where: { google_id: profile.googleId },
    });

    if (!user) {
      user = await this.usersRepository.findOne({ where: { email } });

      if (user) {
        user.google_id = profile.googleId;
        // Whoever registered this address never proved it was theirs, so their way in is closed.
        if (!user.email_verified) await this.claimUnverifiedAccount(user);
        if (!user.avatar_url && profile.avatar) user.avatar_url = profile.avatar;
        await this.usersRepository.save(user);
      } else {
        user = this.usersRepository.create({
          email,
          first_name: profile.firstName,
          last_name: profile.lastName,
          google_id: profile.googleId,
          avatar_url: profile.avatar,
          email_verified: true,
          password_hash: null as any,
        });
        user = await this.usersRepository.save(user);
      }
    }

    if (user.suspended_at) {
      throw new UnauthorizedException('Account suspended');
    }

    return user;
  }

  private async claimUnverifiedAccount(user: User): Promise<void> {
    user.email_verified = true;
    user.email_verification_token = null;
    user.email_verification_expires = null;
    user.password_hash = null as any;
    user.password_reset_token = null as any;
    user.two_factor_enabled = false;
    user.two_factor_secret = null;
    user.two_factor_recovery_codes = null;
    await this.revokeAllForUser(user.id);
  }

  /**
   * Store the authenticated user's id behind a short-lived one-time code so the
   * browser redirect carries only an opaque code (not tokens) in its URL.
   * Uses Redis (atomic GETDEL, 2-min TTL) when configured, in-memory otherwise.
   */
  async createGoogleExchangeCode(userId: string): Promise<string> {
    const code = crypto.randomBytes(32).toString('hex');
    const key = this.googleCodeKey(code);
    if (this.redis) {
      try {
        await this.redis.set(key, userId, 'PX', GOOGLE_CODE_TTL_MS);
        return code;
      } catch (err: any) {
        this.logger.warn(`Redis unavailable for Google code, using memory: ${err.message}`);
      }
    }
    this.pruneGoogleCodes();
    this.googleCodes.set(code, { userId, expires: Date.now() + GOOGLE_CODE_TTL_MS });
    return code;
  }

  /** Atomically consume the one-time code and return the user id. */
  private async takeGoogleCode(code: string): Promise<string | null> {
    if (!code) return null;
    const key = this.googleCodeKey(code);
    if (this.redis) {
      try {
        const value = await this.redis.getdel(key);
        if (value) return value;
      } catch (err: any) {
        this.logger.warn(`Redis unavailable for Google code lookup: ${err.message}`);
      }
    }
    const entry = this.googleCodes.get(code);
    this.googleCodes.delete(code);
    if (entry && entry.expires >= Date.now()) return entry.userId;
    return null;
  }

  /**
   * Exchange the one-time Google code for tokens, honouring 2FA. Returns a
   * two-factor challenge when the account has 2FA enabled.
   */
  async completeGoogleExchange(
    code: string,
  ): Promise<
    | { twoFactorRequired: true; challengeToken: string }
    | { user: any; tokens: Tokens }
  > {
    const userId = await this.takeGoogleCode(code);
    if (!userId) {
      throw new BadRequestException('Invalid or expired code');
    }
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user || !user.is_active) {
      throw new BadRequestException('Invalid or expired code');
    }
    if (user.suspended_at) {
      throw new UnauthorizedException('Account suspended');
    }
    if (user.two_factor_enabled) {
      return { twoFactorRequired: true, challengeToken: this.createTwoFactorChallenge(user.id) };
    }
    return this.login(user);
  }

  private googleCodeKey(code: string): string {
    return `google_exchange:${code}`;
  }

  private pruneGoogleCodes() {
    const now = Date.now();
    for (const [code, entry] of this.googleCodes) {
      if (entry.expires < now) this.googleCodes.delete(code);
    }
  }

  // -- Two-factor authentication (TOTP) ---------------------------------------

  /** Begin 2FA enrolment: create a secret, store it encrypted (not yet enabled). */
  async setupTwoFactor(userId: string) {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');

    const secret = generateSecret();
    user.two_factor_secret = encrypt(secret, this.getEncryptionKey());
    await this.usersRepository.save(user);

    const otpauthUrl = generateURI({ issuer: 'PropertyOS', label: user.email, secret });
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl);
    return { otpauthUrl, qrDataUrl };
  }

  /** Confirm the enrolment code, enable 2FA and return one-time recovery codes. */
  async enableTwoFactor(userId: string, code: string) {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user || !user.two_factor_secret) {
      throw new BadRequestException('Start 2FA setup first');
    }
    const secret = decrypt(user.two_factor_secret, this.getEncryptionKey());
    if (!(await this.verifyTotp(code, secret))) {
      throw new BadRequestException('Invalid authentication code');
    }

    const recoveryCodes = this.generateRecoveryCodes();
    user.two_factor_enabled = true;
    user.two_factor_recovery_codes = recoveryCodes.map((c) => this.sha256(this.normalizeRecovery(c)));
    await this.usersRepository.save(user);

    // Returned once, in plaintext — never stored unhashed.
    return { recoveryCodes };
  }

  /** Disable 2FA after verifying either a TOTP code or the account password. */
  async disableTwoFactor(userId: string, opts: { code?: string; password?: string }) {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');
    if (!user.two_factor_enabled) {
      return { message: '2FA is not enabled' };
    }

    const byCode =
      opts.code && user.two_factor_secret
        ? await this.verifyTotp(opts.code, decrypt(user.two_factor_secret, this.getEncryptionKey()))
        : false;
    const byPassword =
      !byCode && opts.password && user.password_hash
        ? await bcrypt.compare(opts.password, user.password_hash)
        : false;

    if (!byCode && !byPassword) {
      throw new BadRequestException('Invalid code or password');
    }

    user.two_factor_enabled = false;
    user.two_factor_secret = null;
    user.two_factor_recovery_codes = null;
    await this.usersRepository.save(user);
    return { message: '2FA disabled' };
  }

  /** Issue a short-lived, purpose-scoped challenge token for the 2FA step. */
  createTwoFactorChallenge(userId: string): string {
    return this.jwtService.sign(
      { sub: userId, purpose: '2fa' },
      { secret: this.getRefreshSecret(), expiresIn: TWO_FACTOR_CHALLENGE_TTL },
    );
  }

  /** Verify the challenge + TOTP/recovery code, then complete the login. */
  async verifyTwoFactor(challengeToken: string, code: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(challengeToken, { secret: this.getRefreshSecret() });
    } catch {
      throw new UnauthorizedException('Invalid or expired challenge');
    }
    if (payload?.purpose !== '2fa' || !payload?.sub) {
      throw new UnauthorizedException('Invalid challenge');
    }

    const user = await this.usersRepository.findOne({ where: { id: payload.sub } });
    if (!user || !user.is_active || !user.two_factor_enabled || !user.two_factor_secret) {
      throw new UnauthorizedException('Invalid challenge');
    }
    if (user.suspended_at) {
      throw new UnauthorizedException('Account suspended');
    }

    const secret = decrypt(user.two_factor_secret, this.getEncryptionKey());
    if (await this.verifyTotp(code, secret)) {
      return this.login(user);
    }
    if (await this.consumeRecoveryCode(user, code)) {
      return this.login(user);
    }
    throw new UnauthorizedException('Invalid authentication code');
  }

  private async verifyTotp(code: string, secret: string): Promise<boolean> {
    const token = (code ?? '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(token)) return false;
    try {
      // epochTolerance 30s allows ±1 time step for clock drift.
      const result = await verifyOtp({ secret, token, epochTolerance: 30 });
      return !!result?.valid;
    } catch {
      return false;
    }
  }

  private generateRecoveryCodes(): string[] {
    return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
      const raw = crypto.randomBytes(5).toString('hex'); // 10 hex chars
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
  }

  private normalizeRecovery(code: string): string {
    return (code ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  }

  private async consumeRecoveryCode(user: User, code: string): Promise<boolean> {
    const codes = user.two_factor_recovery_codes;
    if (!codes || codes.length === 0) return false;
    const hashed = this.sha256(this.normalizeRecovery(code));
    const idx = codes.indexOf(hashed);
    if (idx === -1) return false;
    codes.splice(idx, 1);
    user.two_factor_recovery_codes = codes;
    await this.usersRepository.save(user);
    return true;
  }

  // -- Change password --------------------------------------------------------

  /** Change the password after verifying the current one; logs out other sessions. */
  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user || !user.password_hash) {
      throw new BadRequestException('Password change not available for this account');
    }
    const ok = await bcrypt.compare(currentPassword, user.password_hash);
    if (!ok) {
      throw new BadRequestException('Current password is incorrect');
    }
    user.password_hash = await bcrypt.hash(newPassword, 12);
    await this.usersRepository.save(user);

    // Revoke every existing session, then mint a fresh one for this device.
    await this.revokeAllForUser(user.id);
    const tokens = await this.issueTokens(user);
    return { message: 'Password changed', tokens };
  }

  async forgotPassword(email: string) {
    const normalized = this.normalizeEmail(email);
    const user = await this.usersRepository.findOne({ where: { email: normalized } });
    if (!user) {
      // Don't reveal whether email exists
      return { message: 'If that email is registered, a reset link has been sent.' };
    }

    const token = crypto.randomBytes(32).toString('hex');
    user.password_reset_token = this.sha256(token);
    user.password_reset_expires = new Date(Date.now() + RESET_TTL_MS);
    await this.usersRepository.save(user);

    const link = `${this.getFrontendUrl()}/reset-password?token=${token}`;
    await this.sendMail(
      user.email,
      'Reset your PropertyOS password',
      this.resetPasswordEmail(user.first_name, link),
    );

    return { message: 'If that email is registered, a reset link has been sent.' };
  }

  async resetPassword(token: string, newPassword: string) {
    const hashed = this.sha256(token ?? '');
    const user = await this.usersRepository.findOne({
      where: { password_reset_token: hashed },
    });

    if (!user || !user.password_reset_expires || user.password_reset_expires.getTime() < Date.now()) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    user.password_hash = await bcrypt.hash(newPassword, 12);
    user.password_reset_token = null as any;
    user.password_reset_expires = null as any;
    await this.usersRepository.save(user);

    // Kill all existing sessions after a credential change.
    await this.revokeAllForUser(user.id);

    return { message: 'Password has been reset successfully' };
  }

  // -- Token/session helpers --------------------------------------------------

  private async issueTokens(user: { id: string; email: string; role: string }): Promise<Tokens> {
    const family = crypto.randomUUID();
    const { tokens } = await this.createSession(user, family);
    return tokens;
  }

  private async createSession(
    user: { id: string; email: string; role: string },
    familyId: string,
  ): Promise<{ tokens: Tokens; jti: string }> {
    const jti = crypto.randomUUID();
    const accessToken = this.jwtService.sign({
      email: user.email,
      sub: user.id,
      role: user.role,
    });
    const refreshToken = this.jwtService.sign(
      { sub: user.id, jti, family: familyId },
      { secret: this.getRefreshSecret(), expiresIn: '7d' },
    );

    const row = this.refreshTokensRepository.create({
      id: jti,
      user_id: user.id,
      family_id: familyId,
      token_hash: this.sha256(refreshToken),
      expires_at: new Date(Date.now() + REFRESH_TTL_MS),
      revoked_at: null,
      replaced_by: null,
    });
    await this.refreshTokensRepository.save(row);

    return { tokens: { accessToken, refreshToken, expiresIn: 900 }, jti };
  }

  private async revokeFamily(familyId: string) {
    await this.refreshTokensRepository.update(
      { family_id: familyId, revoked_at: null as any },
      { revoked_at: new Date() },
    );
  }

  private async revokeAllForUser(userId: string) {
    await this.refreshTokensRepository.update(
      { user_id: userId, revoked_at: null as any },
      { revoked_at: new Date() },
    );
  }

  /** Housekeeping: drop refresh rows that expired long ago (best-effort). */
  async purgeExpiredRefreshTokens() {
    await this.refreshTokensRepository.delete({
      expires_at: LessThan(new Date(Date.now() - REFRESH_TTL_MS)),
    });
  }

  private getRefreshSecret(): string {
    const secret = this.config.get<string>('JWT_REFRESH_SECRET');
    if (!secret) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('JWT_REFRESH_SECRET must be set in production');
      }
      return 'dev-refresh-secret';
    }
    return secret;
  }

  private getFrontendUrl(): string {
    return this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000';
  }

  private async sendMail(to: string, subject: string, html: string) {
    try {
      const result = await this.emailProvider.send({ to, subject, html });
      if (!result.success) {
        this.logger.warn(`Auth email to ${maskEmail(to)} not sent: ${result.error}`);
      }
    } catch (err: any) {
      this.logger.error(`Auth email to ${maskEmail(to)} failed: ${err.message}`);
    }
  }

  private resetPasswordEmail(firstName: string, link: string): string {
    const name = escapeHtml(firstName || 'there');
    return `
      <div style="font-family: Arial, sans-serif; color: #0f172a;">
        <h2 style="margin:0 0 16px;">Reset your password</h2>
        <p>Hi ${name},</p>
        <p>We received a request to reset your PropertyOS password. Click the button below to choose a new one. This link expires in 1 hour.</p>
        <p style="margin:24px 0;">
          <a href="${link}" style="background:#2563eb;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;">Reset password</a>
        </p>
        <p style="color:#475569;font-size:13px;">If you didn't request this, you can safely ignore this email.</p>
      </div>
    `;
  }

  private verifyEmailTemplate(firstName: string, link: string): string {
    const name = escapeHtml(firstName || 'there');
    return `
      <div style="font-family: Arial, sans-serif; color: #0f172a;">
        <h2 style="margin:0 0 16px;">Verify your email</h2>
        <p>Hi ${name},</p>
        <p>Welcome to PropertyOS. Please confirm your email address to unlock everything in your account. This link expires in 24 hours.</p>
        <p style="margin:24px 0;">
          <a href="${link}" style="background:#2563eb;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;">Verify email</a>
        </p>
        <p style="color:#475569;font-size:13px;">If you didn't create this account, you can safely ignore this email.</p>
      </div>
    `;
  }
}
