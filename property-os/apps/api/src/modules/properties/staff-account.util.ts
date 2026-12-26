import { EntityManager } from 'typeorm';

/**
 * Inviting a new email address creates an account without a sign-in. Once its
 * last invitation is gone, keeping it would only stop that person registering.
 */
export async function removeUnusedAccount(
  manager: EntityManager,
  userId: string,
): Promise<void> {
  await manager.query(
    `DELETE FROM users u
      WHERE u.id = $1
        AND u.password_hash IS NULL
        AND u.google_id IS NULL
        AND u.last_login_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM property_users pu WHERE pu.user_id = u.id)`,
    [userId],
  );
}
