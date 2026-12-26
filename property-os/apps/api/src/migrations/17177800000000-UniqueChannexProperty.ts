import { MigrationInterface, QueryRunner } from 'typeorm';

export class UniqueChannexProperty17177800000000 implements MigrationInterface {
  name = 'UniqueChannexProperty17177800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_channels_channex_property" ON "channels" (lower("channex_property_id")) WHERE "channex_property_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "uq_channels_channex_property"`);
  }
}
