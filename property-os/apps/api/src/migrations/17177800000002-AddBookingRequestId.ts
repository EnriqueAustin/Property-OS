import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingRequestId17177800000002 implements MigrationInterface {
  name = 'AddBookingRequestId17177800000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bookings" ADD "request_id" uuid`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_bookings_request" ON "bookings" ("property_id", "request_id", "group_index") WHERE "request_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "uq_bookings_request"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN "request_id"`);
  }
}
