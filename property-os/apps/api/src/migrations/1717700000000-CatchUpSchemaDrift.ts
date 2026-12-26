import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Catch-up migration for schema drift between the entities and the migration
 * history (UAT finding C2). A DB built purely from migrations was missing the
 * abandoned_bookings table and several columns that had previously been
 * created through synchronize/manual SQL.
 *
 * EVERY statement is idempotent: the local DB already has part of this applied
 * by hand and production may or may not.
 *
 * Deliberately NOT included (harmless naming/representation differences that
 * `typeorm schema:log` reports, allow-listed in scripts/check-schema-drift.js):
 *  - FK constraint renames (FK_xxx -> FK_<hash>): cosmetic, and dropping/re-adding
 *    ~70 FKs on a live DB is pure risk.
 *  - UQ constraint vs UNIQUE INDEX swaps (promo_codes, email_templates,
 *    subscriptions): equivalent uniqueness is already enforced.
 *  - Enum type renames (user_role_enum -> users_role_enum etc.): the values are
 *    identical, only the type name differs; rewriting columns for a name is risk
 *    with no functional gain.
 *  - users varchar(n) -> varchar and the DROP/ADD COLUMN churn TypeORM emits for
 *    them: would be destructive (data loss on DROP COLUMN) for no benefit.
 *  - properties.check_in_time/check_out_time default '14:00' vs '14:00:00':
 *    same time value.
 *  - bookings "prevent_double_booking" GiST exclusion constraint: NOT in the
 *    entity metadata but required; it must never be dropped.
 */
export class CatchUpSchemaDrift1717700000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

    // ---- Missing columns ----
    const cols = [
      `ALTER TABLE "property_users" ADD COLUMN IF NOT EXISTS "permissions" jsonb NOT NULL DEFAULT '[]'`,
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "google_analytics_id" character varying(50)`,
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "wifi_name" text`,
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "wifi_password" text`,
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "house_rules" text`,
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "local_tips" text`,
      `ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "emergency_contact" text`,
      `ALTER TABLE "payment_settings" ADD COLUMN IF NOT EXISTS "snapscan_enabled" boolean NOT NULL DEFAULT false`,
      `ALTER TABLE "rate_periods" ADD COLUMN IF NOT EXISTS "max_stay" integer`,
      `ALTER TABLE "rate_periods" ADD COLUMN IF NOT EXISTS "closed_to_arrival" boolean NOT NULL DEFAULT false`,
      `ALTER TABLE "rate_periods" ADD COLUMN IF NOT EXISTS "closed_to_departure" boolean NOT NULL DEFAULT false`,
      `ALTER TABLE "rate_periods" ADD COLUMN IF NOT EXISTS "stop_sell" boolean NOT NULL DEFAULT false`,
    ];
    for (const sql of cols) await queryRunner.query(sql);

    // ---- channel_mappings.rate_override precision (no-op if already numeric(10,2)) ----
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'channel_mappings' AND column_name = 'rate_override'
            AND (numeric_precision IS DISTINCT FROM 10 OR numeric_scale IS DISTINCT FROM 2)
        ) THEN
          ALTER TABLE "channel_mappings" ALTER COLUMN "rate_override" TYPE numeric(10,2);
        END IF;
      END $$;
    `);

    // ---- abandoned_bookings ----
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "abandoned_bookings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "property_id" uuid NOT NULL,
        "email" character varying(255) NOT NULL,
        "first_name" character varying(100),
        "last_name" character varying(100),
        "check_in" date,
        "check_out" date,
        "room_type_id" uuid,
        "guest_count" integer,
        "step_reached" integer NOT NULL DEFAULT '1',
        "estimated_total" numeric(10,2),
        "recovery_status" character varying(20) NOT NULL DEFAULT 'abandoned',
        "recovery_email_sent_at" TIMESTAMP WITH TIME ZONE,
        "recovered_booking_ref" character varying(30),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_9b301b11ed72892ed4002002bb5" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_abandoned_email" ON "abandoned_bookings" ("email")`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_abandoned_status" ON "abandoned_bookings" ("property_id", "recovery_status")`,
    );
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_abandoned_property" ON "abandoned_bookings" ("property_id")`);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conrelid = 'abandoned_bookings'::regclass AND contype = 'f'
            AND confrelid = 'properties'::regclass
        ) THEN
          ALTER TABLE "abandoned_bookings" ADD CONSTRAINT "FK_ffede41b51f53cb0ced43437987"
            FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);

    // ---- invoices.invoice_number must be UNIQUE (entity declares a unique index) ----
    // Only upgraded when no duplicates exist, so the migration can never fail on dirty data.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public' AND indexname = 'idx_invoices_number'
            AND indexdef LIKE 'CREATE UNIQUE%'
        ) THEN
          IF EXISTS (SELECT 1 FROM invoices GROUP BY invoice_number HAVING count(*) > 1) THEN
            RAISE WARNING 'Duplicate invoice numbers exist; idx_invoices_number left non-unique. Resolve and re-run.';
          ELSE
            DROP INDEX IF EXISTS "public"."idx_invoices_number";
            CREATE UNIQUE INDEX "idx_invoices_number" ON "invoices" ("invoice_number");
          END IF;
        END IF;
      END $$;
    `);
  }

  public async down(): Promise<void> {
    // Intentionally a no-op: this migration only reconciles drift, and some of
    // the objects pre-existed it on already-patched databases.
  }
}
