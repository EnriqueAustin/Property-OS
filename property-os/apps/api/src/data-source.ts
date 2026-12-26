import { DataSource } from 'typeorm';
import { join } from 'path';
import * as dotenv from 'dotenv';
import { databaseSsl } from './config/database';

dotenv.config();

/**
 * Standalone DataSource used by the TypeORM CLI for generating/running
 * migrations (see package.json scripts). Paths are resolved relative to this
 * file via __dirname so the SAME file works both under ts-node in development
 * (__dirname => src) and when compiled to dist in a production image
 * (__dirname => dist). That lets migrations run as a release step with the
 * plain `typeorm` CLI, without needing ts-node in the production image
 * (audit P1: "Run them as a release step").
 */
export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'password',
  database: process.env.DB_NAME || 'property_os',
  ssl: databaseSsl(),
  entities: [join(__dirname, 'modules', '**', 'entities', '*.entity.{ts,js}')],
  migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
});
