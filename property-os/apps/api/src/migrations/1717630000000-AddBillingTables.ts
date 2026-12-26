import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * SaaS billing layer (audit P0 — Missing SaaS layer): subscriptions and a
 * billing_events log for webhook idempotency and history. Backfills every
 * existing property owner with a 14-day trialing subscription so no one is
 * locked out when billing ships.
 */
export class AddBillingTables1717630000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "subscriptions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "plan_code" varchar(30) NOT NULL DEFAULT 'trial',
        "status" varchar(20) NOT NULL DEFAULT 'trialing',
        "trial_ends_at" timestamp with time zone,
        "current_period_end" timestamp with time zone,
        "amount_cents" integer NOT NULL DEFAULT 0,
        "payfast_token" varchar(255),
        "created_at" timestamp with time zone NOT NULL DEFAULT now(),
        "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT "PK_subscriptions" PRIMARY KEY ("id"),
        CONSTRAINT "uniq_subscriptions_user" UNIQUE ("user_id"),
        CONSTRAINT "FK_subscriptions_user" FOREIGN KEY ("user_id")
          REFERENCES "users" ("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "billing_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "subscription_id" uuid NOT NULL,
        "type" varchar(50) NOT NULL,
        "payload" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT "PK_billing_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_billing_events_subscription" FOREIGN KEY ("subscription_id")
          REFERENCES "subscriptions" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_billing_events_subscription" ON "billing_events" ("subscription_id")`,
    );

    // Backfill: give every existing owner a 14-day trialing subscription.
    await queryRunner.query(`
      INSERT INTO "subscriptions"
        ("user_id", "plan_code", "status", "trial_ends_at", "amount_cents")
      SELECT DISTINCT pu."user_id", 'trial', 'trialing', now() + interval '14 days', 0
      FROM "property_users" pu
      WHERE pu."role" = 'owner' AND pu."is_active" = true
      ON CONFLICT ("user_id") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "billing_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "subscriptions"`);
  }
}
