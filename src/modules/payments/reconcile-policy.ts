/**
 * QA-0009 / QA-0029. One place so the cron lock and the job body cannot drift.
 *
 * Dry-run defaults to true outside production so staging can rehearse.
 * Production applies unless `RECONCILE_DRY_RUN` is explicitly true.
 * `PAYMOB_RECONCILE_DRY_RUN` is accepted as an alias.
 */

export const RECONCILE_BATCH_LIMIT = 30;
export const RECONCILE_MAX_BATCH = 50;
/** Hard stop inside one run. Must stay ≤ the cron lock TTL. */
export const RECONCILE_MAX_RUN_MS = 8 * 60_000;
/** Held for the whole run. Longer than the worst-case body (deadline + one in-flight GET). */
export const RECONCILE_LOCK_TTL_MS = 10 * 60_000;

export function isReconcileDryRun(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = `${env.RECONCILE_DRY_RUN ?? env.PAYMOB_RECONCILE_DRY_RUN ?? ''}`
    .trim()
    .toLowerCase();
  if (raw === 'false' || raw === '0') return false;
  if (raw === 'true' || raw === '1') return true;
  return env.NODE_ENV !== 'production';
}
