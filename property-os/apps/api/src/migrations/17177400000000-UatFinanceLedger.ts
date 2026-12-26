import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UAT W-E (finance & front desk):
 *  - invoice_sequences: gap-free per property / year / kind (INV, CN) counter, seeded from the
 *    highest number already issued so the sequence starts above existing data
 *  - invoice numbers are unique per property (each property has its own sequence)
 *  - folio_items: link to the payments row it mirrors + void metadata
 *  - one-off backfill: folio payment/deposit/refund lines of bookings with no payments rows
 *    get a mirrored payments row so the payments table is the single cash ledger
 */
export class UatFinanceLedger17177400000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "invoice_sequences" (
        "property_id" uuid NOT NULL,
        "year" int NOT NULL,
        "kind" varchar(5) NOT NULL,
        "last_value" int NOT NULL DEFAULT 0,
        CONSTRAINT "PK_invoice_sequences" PRIMARY KEY ("property_id", "year", "kind"),
        CONSTRAINT "FK_invoice_sequences_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      INSERT INTO "invoice_sequences" ("property_id", "year", "kind", "last_value")
      SELECT property_id,
             substring(invoice_number from '^[A-Z]+-([0-9]{4})-[0-9]+$')::int,
             substring(invoice_number from '^([A-Z]+)-[0-9]{4}-[0-9]+$'),
             MAX(substring(invoice_number from '^[A-Z]+-[0-9]{4}-([0-9]+)$')::int)
      FROM "invoices"
      WHERE invoice_number ~ '^(INV|CN)-[0-9]{4}-[0-9]+$'
      GROUP BY 1, 2, 3
      ON CONFLICT ("property_id", "year", "kind")
      DO UPDATE SET "last_value" = GREATEST("invoice_sequences"."last_value", EXCLUDED."last_value")
    `);

    // Numbers are now unique per property rather than globally.
    await queryRunner.query(`ALTER TABLE "invoices" DROP CONSTRAINT IF EXISTS "UQ_invoices_number"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_invoices_number"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "idx_invoices_number" ON "invoices" ("property_id", "invoice_number")`,
    );

    await queryRunner.query(`ALTER TABLE "folio_items" ADD COLUMN IF NOT EXISTS "payment_id" uuid`);
    await queryRunner.query(`ALTER TABLE "folio_items" ADD COLUMN IF NOT EXISTS "voided_at" timestamptz`);
    await queryRunner.query(`ALTER TABLE "folio_items" ADD COLUMN IF NOT EXISTS "voided_by" varchar(100)`);
    await queryRunner.query(`ALTER TABLE "folio_items" ADD COLUMN IF NOT EXISTS "void_reason" text`);

    // Backfill mirrored payments for legacy folio payment lines (only where the booking has no
    // payments rows yet, so we never double count seeded data that already has both).
    await queryRunner.query(`
      UPDATE "folio_items" f SET "payment_id" = uuid_generate_v4()
      WHERE f."category" IN ('payment', 'deposit', 'refund')
        AND f."payment_id" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "payments" p WHERE p."booking_id" = f."booking_id")
    `);
    await queryRunner.query(`
      INSERT INTO "payments"
        ("id", "booking_id", "property_id", "amount", "currency", "payment_type", "status",
         "provider", "paid_at", "notes", "created_at", "updated_at")
      SELECT f."payment_id", f."booking_id", f."property_id", f."total", b."currency",
             CASE f."category" WHEN 'deposit' THEN 'deposit' WHEN 'refund' THEN 'refund' ELSE 'balance' END,
             'completed', 'cash', f."created_at", 'Backfilled from front desk folio', f."created_at", now()
      FROM "folio_items" f
      JOIN "bookings" b ON b."id" = f."booking_id"
      WHERE f."payment_id" IS NOT NULL
        AND f."category" IN ('payment', 'deposit', 'refund')
        AND NOT EXISTS (SELECT 1 FROM "payments" p WHERE p."id" = f."payment_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "folio_items" DROP COLUMN IF EXISTS "void_reason"`);
    await queryRunner.query(`ALTER TABLE "folio_items" DROP COLUMN IF EXISTS "voided_by"`);
    await queryRunner.query(`ALTER TABLE "folio_items" DROP COLUMN IF EXISTS "voided_at"`);
    await queryRunner.query(`ALTER TABLE "folio_items" DROP COLUMN IF EXISTS "payment_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_invoices_number"`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "idx_invoices_number" ON "invoices" ("invoice_number")`);
    await queryRunner.query(`DROP TABLE IF EXISTS "invoice_sequences"`);
  }
}
