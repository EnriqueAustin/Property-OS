import './env';
import dataSource from '../../src/data-source';

/**
 * Brings the test database to the latest migration before any spec runs.
 * Without a database the specs are reported as skipped locally, and the run
 * fails in CI so isolation can never look green without having been checked.
 */
export default async function globalSetup(): Promise<void> {
  try {
    await dataSource.initialize();
  } catch (err) {
    const { message: text, code } = err as Error & { code?: string };
    const reason = text || code;
    const message = `e2e database "${process.env.DB_NAME}" is not reachable: ${reason}`;
    if (process.env.CI) throw new Error(message);
    process.env.E2E_DB_DOWN = '1';
    console.warn(`\n[e2e] SKIPPED, nothing was verified. ${message}\n`);
    return;
  }
  try {
    const applied = await dataSource.runMigrations();
    const [{ users }]: { users: string | null }[] = await dataSource.query(
      `SELECT to_regclass('public.users') AS users`,
    );
    if (!users) throw new Error('migrations ran but the schema is missing');
    if (applied.length > 0)
      console.log(`[e2e] applied ${applied.length} migration(s)`);
  } finally {
    await dataSource.destroy();
  }
}
