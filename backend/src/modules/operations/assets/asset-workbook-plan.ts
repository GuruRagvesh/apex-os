/**
 * Reads the asset workbook the way HR keeps it and works out, per asset, who
 * holds it now and what its history is. Pure: no database, so it is tested
 * on its own and drives both the import preview and the import.
 *
 * Asset Master Sheet, one row per person per asset, "Current Status":
 *   Active              that person holds the asset now
 *   Not active          that person held it before (history)
 *   Returned to vendor  the asset has left the company
 * Asset Allocation Sheet: the assignment rows (dates, Returned?, condition, HOD).
 *
 * Rules:
 *   - a row typed twice in the Allocation sheet counts once;
 *   - Master "Active" decides the holder; other open rows on that asset close
 *     when the holder's assignment starts;
 *   - returned to vendor (and nobody Active): every open row closes;
 *   - nobody Active and nothing open: the asset is in stock;
 *   - when the two sheets disagree (Master Active but the sheet says returned,
 *     or the sheet holds it but Master has nobody Active, or 2+ people Active),
 *     nothing is guessed: the row is kept and marked "check with HR".
 */
import { holderKey } from './asset-holder-match';

export type MasterStatus = 'ACTIVE' | 'NOT_ACTIVE' | 'RETURNED_TO_VENDOR' | AssetState | 'EMPTY' | 'UNKNOWN';
/** What the asset itself is doing when nobody holds it (Current Status in the template). */
export type AssetState = 'AVAILABLE' | 'IN_REPAIR' | 'RESERVED' | 'SCRAPPED';
export const ASSET_STATES: readonly MasterStatus[] = ['AVAILABLE', 'IN_REPAIR', 'RESERVED', 'SCRAPPED'];
/**
 * The template's Current Status choices (the Excel drop-down and the prompt), in Apex's own words.
 * HR's older words still work: Active = With employee, Not Active = a past holder (history).
 */
export const CURRENT_STATUS_CHOICES = ['With employee', 'Available', 'In repair', 'Reserved', 'Returned to vendor', 'Scrapped'] as const;
export type MasterRow = { code: string; person: string; status: MasterStatus; issueDate: Date | null; returnDate: Date | null; row?: number; employeeCode?: string | null };
export type SheetRow = {
  code: string; person: string; from: Date | null; to: Date | null; returned: boolean;
  branch: string | null; condition: string | null; hod: string | null; repairingCost: number | null; repairingDate: Date | null; row?: number;
  employeeCode?: string | null;
};
export type PlannedRow = {
  person: string; from: Date; to: Date | null; returned: boolean;
  /** Company Employee ID from the sheet (OWN0027), when it has one. */
  employeeCode?: string | null;
  branch: string | null; conditionAtIssue: string | null; conditionAtReturn: string | null; hod: string | null;
  repairingCost: number | null; repairingDate: Date | null;
  /** Why this row needs HR, when the sheets disagree. */
  checkWithHr: string | null;
  /** Made from the Master because the Allocation sheet has no row for the holder. */
  fromMaster: boolean;
};
export type AssetPlan = {
  code: string;
  status: 'ALLOCATED' | 'RETURNED_TO_VENDOR' | AssetState;
  /** The sheet said this status in words (Available, In repair...), rather than Apex working it out. */
  explicit?: boolean;
  holder: string | null;
  vendorReturnDate: Date | null;
  rows: PlannedRow[];
  notes: string[];
};

export const masterStatus = (value: string | null | undefined): MasterStatus => {
  const v = String(value ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!v) return 'EMPTY';
  if (['ACTIVE', 'WITHEMPLOYEE', 'INUSE', 'ALLOCATED', 'ASSIGNED'].includes(v)) return 'ACTIVE';
  if (['AVAILABLE', 'SPARE', 'INSTOCK'].includes(v)) return 'AVAILABLE';
  if (['INREPAIR', 'REPAIR', 'UNDERREPAIR'].includes(v)) return 'IN_REPAIR';
  if (v === 'RESERVED') return 'RESERVED';
  if (['SCRAPPED', 'SCRAP'].includes(v)) return 'SCRAPPED';
  if (v === 'NOTACTIVE' || v === 'NONACTIVE' || v === 'INACTIVE') return 'NOT_ACTIVE';
  if (v.startsWith('RETURNEDTOVENDOR') || v === 'VENDORRETURN') return 'RETURNED_TO_VENDOR';
  return 'UNKNOWN';
};

const distance = (a: string, b: string) => {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const keep = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = keep; }
  }
  return d[b.length];
};
/**
 * The same person spelt two ways inside the workbook ("Kiran Mocker" /
 * "Kiran Mockker"): same first name and a surname one letter apart, or one
 * name the full form of the other ("Sneha" / "Sneha Fictional" is NOT merged:
 * a first name alone is too weak).
 */
export const sameSheetPerson = (a: string, b: string) => {
  const x = holderKey(a).split(' ').filter(Boolean);
  const y = holderKey(b).split(' ').filter(Boolean);
  if (x.join(' ') === y.join(' ')) return true;
  if (x.length < 2 || y.length < 2 || x[0] !== y[0]) return false;
  const lx = x[x.length - 1], ly = y[y.length - 1];
  return lx === ly || (Math.min(lx.length, ly.length) >= 4 && distance(lx, ly) <= 1);
};

/** Same person: the same Employee ID when both rows have one, otherwise the same name (spelling slips allowed). */
export const samePerson = (a: { person: string; employeeCode?: string | null }, b: { person: string; employeeCode?: string | null }) =>
  a.employeeCode && b.employeeCode ? a.employeeCode.trim().toUpperCase() === b.employeeCode.trim().toUpperCase() : sameSheetPerson(a.person, b.person);

const codeKey = (code: string) => code.trim().toUpperCase().replace(/\s+/g, '').replace(/-0+(\d+)$/, '-$1');
const dayKey = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');

/**
 * `fallbackDate` starts an assignment someone holds now when neither sheet
 * gives a date (the import date); a holder is never dropped for a missing date.
 */
export function planAssets(master: MasterRow[], sheet: SheetRow[], opts: { fallbackDate?: Date } = {}): AssetPlan[] {
  const fallback = opts.fallbackDate ?? new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const codes = new Map<string, string>();
  for (const r of [...master, ...sheet]) if (r.code.trim()) codes.set(codeKey(r.code), codes.get(codeKey(r.code)) ?? r.code.trim());
  const plans: AssetPlan[] = [];

  for (const [key, code] of codes) {
    const notes: string[] = [];
    const all = master.filter((r) => codeKey(r.code) === key);
    const m = all.filter((r) => holderKey(r.person));
    const vendorRow = all.find((r) => r.status === 'RETURNED_TO_VENDOR');
    // Available, In repair, Reserved or Scrapped: the asset's own state (a person on that row does not hold it).
    const stateRow = all.find((r) => ASSET_STATES.includes(r.status));
    // Active people, one spelling per person (prefer the spelling the Allocation sheet uses).
    const sheetNames = sheet.filter((r) => codeKey(r.code) === key).map((r) => r.person);
    const active: MasterRow[] = [];
    for (const r of m.filter((x) => x.status === 'ACTIVE')) {
      const same = active.findIndex((a) => samePerson(a, r));
      if (same < 0) active.push(r);
      else if (sheetNames.some((n) => holderKey(n) === holderKey(r.person))) active[same] = r;
    }
    // A Current Employee with an empty Current Status holds the asset when nothing else says
    // otherwise: no Active row, no vendor return and no Allocation sheet rows for this asset.
    // (With Allocation rows, those rows decide, as before.)
    if (!active.length && !vendorRow && !stateRow && !sheetNames.length) {
      for (const r of m.filter((x) => x.status === 'EMPTY')) if (!active.some((a) => samePerson(a, r))) active.push(r);
    }

    // Allocation sheet rows, a row typed twice counted once.
    const seen = new Set<string>();
    const rows: PlannedRow[] = [];
    for (const s of sheet.filter((r) => codeKey(r.code) === key && holderKey(r.person))) {
      let from = s.from ?? m.find((x) => samePerson(x, s))?.issueDate ?? s.to;
      if (!from && !s.returned) { from = fallback; notes.push(`${s.person}: no From Date in either sheet; started on the import date`); }
      if (!from) { notes.push(`${s.person}: returned row has no dates, skipped`); continue; }
      const dedupe = `${holderKey(s.person)}|${dayKey(from)}|${s.returned}|${dayKey(s.to)}`;
      if (seen.has(dedupe)) { notes.push(`${s.person} from ${dayKey(from)} is typed twice in the Allocation sheet; counted once`); continue; }
      seen.add(dedupe);
      const bad = /^bad$/i.test(String(s.condition ?? '').trim());
      rows.push({
        person: s.person.trim(), employeeCode: s.employeeCode ?? null, from, to: s.to, returned: s.returned, branch: s.branch, conditionAtIssue: s.condition,
        conditionAtReturn: s.returned && bad ? 'Bad' : null, hod: s.hod, repairingCost: s.repairingCost, repairingDate: s.repairingDate,
        checkWithHr: null, fromMaster: false,
      });
    }
    rows.sort((a, b) => a.from.getTime() - b.from.getTime());
    const open = () => rows.filter((r) => !r.returned);
    const closeAt = (r: PlannedRow, at: Date | null, why: string) => { r.returned = true; r.to = r.to ?? at; notes.push(`${r.person}: ${why}`); };

    // One person can only hold it once: an earlier open row closes when the next one starts.
    for (const r of open()) {
      const later = open().find((x) => x !== r && x.from.getTime() > r.from.getTime());
      if (later) closeAt(r, later.from, `closed when ${later.person} got it on ${dayKey(later.from)}`);
    }

    let holder: string | null = null;
    if (active.length > 1) {
      for (const r of open()) r.checkWithHr = `The Asset Master shows ${active.map((a) => a.person).join(' and ')} as Active on ${code}.`;
      notes.push(`${active.length} people Active in the Asset Master`);
      holder = open()[0]?.person ?? null;
    } else if (active.length === 1) {
      const a = active[0];
      const mine = rows.filter((r) => samePerson(r, a));
      const myOpen = mine.find((r) => !r.returned);
      const others = open().filter((r) => !samePerson(r, a));
      if (myOpen) {
        for (const r of others) closeAt(r, myOpen.from.getTime() >= r.from.getTime() ? myOpen.from : null, `closed; the Asset Master shows ${a.person} as the holder`);
      } else if (others.length) {
        for (const r of others) r.checkWithHr = `The Allocation sheet shows ${r.person} holding ${code}, but the Asset Master shows ${a.person} Active.`;
      } else {
        const last = mine[mine.length - 1];
        const from = a.issueDate ?? last?.from ?? fallback;
        if (!a.issueDate && !last) notes.push(`${a.person}: no issue date in either sheet; started on the import date`);
        {
          rows.push({
            person: a.person.trim(), employeeCode: a.employeeCode ?? null, from, to: null, returned: false, branch: last?.branch ?? null, conditionAtIssue: null, conditionAtReturn: null,
            hod: last?.hod ?? null, repairingCost: null, repairingDate: null, fromMaster: true,
            checkWithHr: last ? `The Allocation sheet says ${a.person} returned ${code}${last.to ? ` on ${dayKey(last.to)}` : ''}, but the Asset Master still shows ${a.person} Active.` : null,
          });
        }
      }
      holder = open()[0]?.person ?? null;
    } else if (vendorRow) {
      for (const r of open()) closeAt(r, vendorRow.returnDate, 'closed; the asset was returned to the vendor');
    } else if (open().length) {
      for (const r of open()) r.checkWithHr = `The Allocation sheet shows ${r.person} holding ${code}, but nobody is Active for it in the Asset Master.`;
      holder = open()[0].person;
    }

    rows.sort((a, b) => a.from.getTime() - b.from.getTime());
    const status: AssetPlan['status'] = vendorRow && !active.length && !open().length ? 'RETURNED_TO_VENDOR' : open().length ? 'ALLOCATED' : (stateRow?.status as AssetState) ?? 'AVAILABLE';
    const explicit = !!stateRow && status === stateRow.status;
    if (stateRow && !explicit) notes.push(`the Asset Master says ${stateRow.status.toLowerCase().replace(/_/g, ' ')}, but someone holds it`);
    plans.push({ code, status, explicit, holder, vendorReturnDate: status === 'RETURNED_TO_VENDOR' ? vendorRow?.returnDate ?? null : null, rows, notes });
  }
  return plans;
}
