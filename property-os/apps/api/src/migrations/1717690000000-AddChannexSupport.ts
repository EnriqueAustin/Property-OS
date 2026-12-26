import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Channex channel-manager support:
 *  - link a PropertyOS channel to a Channex property
 *  - map PropertyOS room types to Channex room types + rate plans
 *  - an idempotency ledger for processed Channex booking revisions
 */
export class AddChannexSupport1717690000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "channels" ADD COLUMN IF NOT EXISTS "channex_property_id" varchar(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "channel_mappings" ADD COLUMN IF NOT EXISTS "channex_room_type_id" varchar(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "channel_mappings" ADD COLUMN IF NOT EXISTS "channex_rate_plan_id" varchar(255)`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "channex_revisions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "revision_id" varchar(255) NOT NULL,
        "channex_booking_id" varchar(255),
        "property_id" uuid NOT NULL,
        "channel_id" uuid,
        "booking_id" uuid,
        "revision_status" varchar(20) NOT NULL,
        "processing_status" varchar(20) NOT NULL DEFAULT 'pending',
        "error_message" text,
        "created_at" timestamp with time zone NOT NULL DEFAULT now(),
        "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT "PK_channex_revisions" PRIMARY KEY ("id"),
        CONSTRAINT "uniq_channex_revision" UNIQUE ("revision_id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_channex_rev_booking" ON "channex_revisions" ("channex_booking_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_channex_rev_property" ON "channex_revisions" ("property_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "channex_revisions"`);
    await queryRunner.query(
      `ALTER TABLE "channel_mappings" DROP COLUMN IF EXISTS "channex_rate_plan_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "channel_mappings" DROP COLUMN IF EXISTS "channex_room_type_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "channels" DROP COLUMN IF EXISTS "channex_property_id"`,
    );
  }
}
