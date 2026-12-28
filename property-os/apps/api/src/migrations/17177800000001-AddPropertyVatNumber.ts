import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPropertyVatNumber17177800000001 implements MigrationInterface {
  name = 'AddPropertyVatNumber17177800000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "properties" ADD "vat_number" character varying(20)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN "vat_number"`);
  }
}
