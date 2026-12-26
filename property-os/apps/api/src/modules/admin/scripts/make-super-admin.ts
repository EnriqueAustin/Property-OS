/**
 * Grant (or revoke) platform super-admin to a user by email.
 *
 * Usage (from apps/api):
 *   npx ts-node -r tsconfig-paths/register \
 *     src/modules/admin/scripts/make-super-admin.ts owner@example.com
 *
 * Revoke:
 *   npx ts-node -r tsconfig-paths/register \
 *     src/modules/admin/scripts/make-super-admin.ts owner@example.com --revoke
 *
 * Reads DB connection from the same .env as the app (via src/data-source.ts).
 * Requires W-F's `platform_role` column migration to have run first.
 */
import AppDataSource from '../../../data-source';

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  const revoke = process.argv.includes('--revoke');

  if (!email) {
    console.error('Usage: make-super-admin <email> [--revoke]');
    process.exit(1);
  }

  const ds = await AppDataSource.initialize();
  try {
    const rows = await ds.query(`SELECT id, email FROM users WHERE lower(email) = $1`, [email]);
    if (!rows?.[0]) {
      console.error(`No user found with email ${email}`);
      process.exit(1);
    }

    const value = revoke ? null : 'super_admin';
    await ds.query(`UPDATE users SET platform_role = $2 WHERE id = $1`, [rows[0].id, value]);
    console.log(
      revoke
        ? `Revoked super_admin from ${rows[0].email}`
        : `Granted super_admin to ${rows[0].email}`,
    );
  } finally {
    await ds.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
