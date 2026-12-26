import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UAT W-C: persist the rate plan chosen on a booking, and the guest's ID type
 * (passport / SA ID / driver's licence) captured at staff check-in.
 */
export class AddBookingRatePlanAndGuestIdType17177200000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "rate_plan_id" uuid`);
    await queryRunner.query(`ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "id_type" varchar(30)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "guests" DROP COLUMN IF EXISTS "id_type"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "rate_plan_id"`);
  }
}
