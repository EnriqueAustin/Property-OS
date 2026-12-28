import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMembershipAcceptance17177600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "property_users"
        ADD COLUMN IF NOT EXISTS "accepted_at" timestamptz,
        ADD COLUMN IF NOT EXISTS "invite_token_hash" varchar(64),
        ADD COLUMN IF NOT EXISTS "invite_expires_at" timestamptz,
        ADD COLUMN IF NOT EXISTS "invited_as" jsonb
    `);
    await queryRunner.query(
      `UPDATE "property_users" SET "accepted_at" = "created_at" WHERE "accepted_at" IS NULL`,
    );
    // Memberships made without an invitation (a new property's owner) count as accepted.
    await queryRunner.query(
      `ALTER TABLE "property_users" ALTER COLUMN "accepted_at" SET DEFAULT now()`,
    );
    await queryRunner.query(`
      ALTER TABLE "property_users" ADD CONSTRAINT "chk_property_users_accepted"
        CHECK ("accepted_at" IS NOT NULL OR NOT "is_active")
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uniq_property_users_invite_token" ON "property_users" ("invite_token_hash")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uniq_property_users_invite_token"`,
    );
    await queryRunner.query(
      `ALTER TABLE "property_users" DROP CONSTRAINT IF EXISTS "chk_property_users_accepted"`,
    );
    await queryRunner.query(`
      ALTER TABLE "property_users"
        DROP COLUMN IF EXISTS "invited_as",
        DROP COLUMN IF EXISTS "invite_expires_at",
        DROP COLUMN IF EXISTS "invite_token_hash",
        DROP COLUMN IF EXISTS "accepted_at"
    `);
  }
}
