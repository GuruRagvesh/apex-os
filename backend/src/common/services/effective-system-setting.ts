/** Resolve a runtime setting from the latest published System Policy effective on a business date. */
export async function effectiveSystemSetting(db: any, key: 'leave_policy' | 'workday_policy' | 'sla' | 'review_sla', asOf?: Date): Promise<any> {
  const policyKey = key === 'leave_policy' ? 'system-leave'
    : key === 'workday_policy' ? 'system-work-schedule' : 'system-service-levels';
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.COMPANY_TIMEZONE || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const effectiveDate = asOf ?? new Date(`${today}T00:00:00.000Z`);
  const revision = await db.policyDocumentRevision?.findFirst?.({
    where: { policyKey, domain: 'SYSTEM', status: 'PUBLISHED', effectiveFrom: { lte: effectiveDate } },
    orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    select: { content: true },
  });
  const config = revision?.content?.config;
  const governed = key === 'sla' ? config?.execution : key === 'review_sla' ? config?.review : config;
  if (governed && typeof governed === 'object' && !Array.isArray(governed)) return governed;
  const row = await db.appSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}
