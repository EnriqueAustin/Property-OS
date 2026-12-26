import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Magic-link guest access tokens (audit S4).
 *
 * Public guest self-service (cancel, modify, pay, data export/erasure, full
 * booking details) used to authenticate with only a guessable reference number
 * plus an email address. Instead, the guest now requests a signed one-time link
 * emailed to the address on the booking. The raw token lives only in that email;
 * we store a SHA-256 hash, a 30-minute expiry and a single-use flag.
 */
export class AddGuestAccessTokens1717670000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "guest_access_tokens" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "booking_id" uuid NOT NULL,
        "property_id" uuid NOT NULL,
        "token_hash" varchar(64) NOT NULL,
        "email" varchar(255) NOT NULL,
        "expires_at" timestamp with time zone NOT NULL,
        "used_at" timestamp with time zone,
        "created_at" timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT "PK_guest_access_tokens" PRIMARY KEY ("id"),
        CONSTRAINT "FK_guest_access_tokens_booking" FOREIGN KEY ("booking_id")
          REFERENCES "bookings" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_guest_access_tokens_property" FOREIGN KEY ("property_id")
          REFERENCES "properties" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_guest_access_token_hash" ON "guest_access_tokens" ("token_hash")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_guest_access_token_booking" ON "guest_access_tokens" ("booking_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "guest_access_tokens"`);
  }
}
