import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Platform/SaaS auth hardening columns on `users`:
 * - platform_role / suspended_at: super-admin + account suspension (W-D depends on these)
 * - accepted_terms_at: ToS acceptance captured at registration (W-E)
 * - email verification token + expiry
 * - TOTP 2FA secret (encrypted), enabled flag and hashed one-time recovery codes
 */
export class AddAuthSecurityColumns1717660000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "platform_role" varchar(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "suspended_at" timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "accepted_terms_at" timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_verification_token" varchar(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_verification_expires" timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "two_factor_secret" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "two_factor_enabled" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "two_factor_recovery_codes" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "two_factor_recovery_codes"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "two_factor_enabled"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "two_factor_secret"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "email_verification_expires"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "email_verification_token"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "accepted_terms_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "suspended_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "platform_role"`);
  }
}
