/**
 * Office supplies: both sides agree the items changed hands (owner, 30 Dec 2026).
 * HR presses Handed over, then the employee presses "I have received it". If they do
 * neither that nor "Not received", the request finishes by itself once this many full
 * working days have passed after the handover day (weekly offs and holidays do not count).
 */
export const RECEIPT_WORKING_DAYS = 2;

const DAY_MS = 86_400_000;
const istDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);

/** True when the employee has had RECEIPT_WORKING_DAYS full working days to answer. */
export async function receiptOverdue(handedOverAt: Date, now: Date, isWorkingDay: (day: string) => Promise<boolean>): Promise<boolean> {
  const today = Date.parse(istDay(now));
  let passed = 0;
  for (let day = Date.parse(istDay(handedOverAt)) + DAY_MS; day < today; day += DAY_MS) {
    if (await isWorkingDay(new Date(day).toISOString().slice(0, 10))) passed += 1;
    if (passed >= RECEIPT_WORKING_DAYS) return true;
  }
  return false;
}
