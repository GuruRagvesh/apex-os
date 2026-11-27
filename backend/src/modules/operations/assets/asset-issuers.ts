/**
 * Who can be named as "Issued by" / "Received by" on an asset form.
 *
 * A company decision, kept in app_settings (key `assets.issuers`) as work
 * emails so it carries across databases: today Komal (finance@) and Shubham
 * Suryawanshi's admin login (hr@). Not the CEO, not super admin. Admins change
 * the list in Inventory. With no setting, people with the HR flag are used.
 */
export const ASSET_ISSUERS_KEY = 'assets.issuers';

export type Issuer = { id: string; name: string; email: string };

export async function issuerEmails(db: any): Promise<string[] | null> {
  const row = await db.appSetting.findUnique({ where: { key: ASSET_ISSUERS_KEY }, select: { value: true } });
  const emails = Array.isArray(row?.value?.emails) ? row.value.emails.map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean) : null;
  return emails && emails.length ? emails : null;
}

export async function assetIssuers(db: any): Promise<Issuer[]> {
  const emails = await issuerEmails(db);
  const people = await db.user.findMany({
    where: { isActive: true, isSystemAccount: false, ...(emails ? { OR: emails.map((email) => ({ email: { equals: email, mode: 'insensitive' } })) } : { isHR: true }) },
    select: { id: true, name: true, email: true }, orderBy: { name: 'asc' },
  });
  return people.map((p: any) => ({ id: p.id, name: p.name.trim(), email: p.email }));
}

export async function saveAssetIssuers(db: any, userIds: string[], actor: { id: string }) {
  const people = await db.user.findMany({ where: { id: { in: userIds }, isActive: true, isSystemAccount: false }, select: { email: true } });
  const emails = [...new Set(people.map((p: any) => p.email.toLowerCase()))];
  await db.appSetting.upsert({
    where: { key: ASSET_ISSUERS_KEY },
    update: { value: { emails }, updatedBy: actor.id },
    create: { key: ASSET_ISSUERS_KEY, value: { emails }, updatedBy: actor.id },
  });
  return assetIssuers(db);
}
