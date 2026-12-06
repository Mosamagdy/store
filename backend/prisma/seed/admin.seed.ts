import { argon2id, hash } from 'argon2';
import type { SeedClient } from './seed-utils.js';
import { createIfMissing, seedLog } from './seed-utils.js';

const ARGON2_OPTIONS = {
  type: argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * Bootstrap admin from ADMIN_EMAIL / ADMIN_PASSWORD env vars.
 * Skipped (never failed) when the vars are unset or an account already owns
 * the email — an existing admin's role/status/password is left untouched, so
 * re-running the seed can never lock anyone out or leak a new password over
 * a rotated one.
 */
export async function seedAdmin(client: SeedClient): Promise<void> {
  const email = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? '';

  if (!email || !password) {
    seedLog('admin', 'ADMIN_EMAIL/ADMIN_PASSWORD not set — skipping admin seed');
    return;
  }
  if (password.length < 12) {
    seedLog('admin', 'ADMIN_PASSWORD is shorter than 12 chars — refusing to create a weak admin');
    return;
  }

  const outcome = await createIfMissing(
    () => client.user.findUnique({ where: { email } }),
    async () => {
      await client.user.create({
        data: {
          email,
          name: 'Admin',
          passwordHash: await hash(password, ARGON2_OPTIONS),
          role: 'ADMIN',
          status: 'ACTIVE',
          isGuest: false,
        },
      });
    },
  );
  seedLog('admin', outcome === 'created' ? `admin created for ${email}` : 'admin already exists — unchanged');
}
