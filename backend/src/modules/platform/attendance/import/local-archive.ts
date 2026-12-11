/**
 * Whether an attendance import may go ahead WITHOUT archiving its file.
 *
 * Owner decision, 9 Dec 2026: on a developer's own computer, where the R2
 * backup vault is not set up, the import carries on without the archive so it
 * can be tried. Staging and the live site always archive, with no exception.
 *
 * Every condition must hold; anything missing or unexpected means "archive as
 * usual" (and the import is refused if the vault is not set up):
 *   1. APP_ENV is exactly "development" (staging is "staging", live is
 *      "production"; an empty APP_ENV does not count);
 *   2. NODE_ENV is not "production";
 *   3. the database is on this computer (localhost / 127.0.0.1 / ::1);
 *   4. none of the R2 settings is set. A half-set vault is a mistake to fix,
 *      not a reason to skip.
 */
const R2_KEYS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'] as const;

export function mayImportWithoutArchive(env: NodeJS.ProcessEnv): boolean {
  if ((env.APP_ENV ?? '').trim().toLowerCase() !== 'development') return false;
  if ((env.NODE_ENV ?? '').trim().toLowerCase() === 'production') return false;
  if (R2_KEYS.some((k) => (env[k] ?? '').trim() !== '')) return false;
  try {
    const host = new URL(env.DATABASE_URL ?? '').hostname.replace(/^\[|\]$/g, '');
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}
