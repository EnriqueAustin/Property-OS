import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEnquiriesAndHolds17177500000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "hold_expires_at" timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE "payment_settings" ADD COLUMN IF NOT EXISTS "eft_hold_hours" int NOT NULL DEFAULT 48`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "enquiries" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "property_id" uuid NOT NULL,
        "guest_name" varchar(200) NOT NULL,
        "email" varchar(255),
        "phone" varchar(30),
        "channel" varchar(20) NOT NULL,
        "message" text,
        "check_in" date,
        "check_out" date,
        "guest_count" int NOT NULL DEFAULT 1,
        "room_type_id" uuid,
        "follow_up_on" date,
        "status" varchar(20) NOT NULL DEFAULT 'new',
        "lost_reason" varchar(500),
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_enquiries" PRIMARY KEY ("id"),
        CONSTRAINT "FK_enquiries_property" FOREIGN KEY ("property_id")
          REFERENCES "properties"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_enquiries_room_type" FOREIGN KEY ("room_type_id")
          REFERENCES "room_types"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_enquiries_status" ON "enquiries" ("property_id", "status", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_enquiries_follow_up" ON "enquiries" ("property_id", "follow_up_on")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "enquiry_quotes" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "property_id" uuid NOT NULL,
        "enquiry_id" uuid NOT NULL,
        "room_type_id" uuid NOT NULL,
        "rate_plan_id" uuid,
        "check_in" date NOT NULL,
        "check_out" date NOT NULL,
        "nights" int NOT NULL,
        "guest_count" int NOT NULL,
        "currency" varchar(3) NOT NULL DEFAULT 'ZAR',
        "suggested_total" numeric(10,2) NOT NULL,
        "total" numeric(10,2) NOT NULL,
        "deposit_amount" numeric(10,2) NOT NULL DEFAULT 0,
        "note" text,
        "terms" text,
        "status" varchar(20) NOT NULL DEFAULT 'sent',
        "expires_at" timestamptz NOT NULL,
        "token_hash" varchar(64) NOT NULL,
        "token_encrypted" text NOT NULL,
        "emailed_to" varchar(255),
        "accepted_at" timestamptz,
        "booking_id" uuid,
        "created_by" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_enquiry_quotes" PRIMARY KEY ("id"),
        CONSTRAINT "FK_enquiry_quotes_property" FOREIGN KEY ("property_id")
          REFERENCES "properties"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_enquiry_quotes_enquiry" FOREIGN KEY ("enquiry_id")
          REFERENCES "enquiries"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_enquiry_quotes_room_type" FOREIGN KEY ("room_type_id")
          REFERENCES "room_types"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_enquiry_quotes_booking" FOREIGN KEY ("booking_id")
          REFERENCES "bookings"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uniq_enquiry_quotes_token" ON "enquiry_quotes" ("token_hash")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_enquiry_quotes_enquiry" ON "enquiry_quotes" ("enquiry_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_enquiry_quotes_booking" ON "enquiry_quotes" ("booking_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "enquiry_quotes"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "enquiries"`);
    await queryRunner.query(
      `ALTER TABLE "payment_settings" DROP COLUMN IF EXISTS "eft_hold_hours"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "hold_expires_at"`,
    );
  }
}
