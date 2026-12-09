// HR Management numbers parity (local stack + local synthetic seed only).
// Every figure the cards show is compared with an independent SQL count on
// the seed database. Exit code 1 when any figure differs.
//
//   AUDIT_API=http://localhost:3021/api AUDIT_PASSWORD=... PARITY_DB=postgresql://apex_test@127.0.0.1:55490/apex_hrfull_local node e2e/audit/hr-parity.mjs
import { execFileSync } from 'node:child_process';

const API = process.env.AUDIT_API || 'http://localhost:3021/api';
const DB = process.env.PARITY_DB || 'postgresql://apex_test@127.0.0.1:55490/apex_hrfull_local';
const PSQL = process.env.PSQL || 'C:/Program Files/PostgreSQL/18/bin/psql.exe';
for (const u of [API, DB]) if (!/(localhost|127\.0\.0\.1)/.test(u)) throw new Error(`local only: ${u}`);
const PASSWORD = process.env.AUDIT_PASSWORD;
if (!PASSWORD) throw new Error('AUDIT_PASSWORD is not set');

const sql = (q) => execFileSync(PSQL, [DB, '-AtX', '-c', q], { encoding: 'utf8' }).trim();
const num = (q) => { const v = sql(q); return v === '' ? null : Number(v); };

async function token(email) {
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
  if (!r.ok) throw new Error(`login ${email}: ${r.status}`);
  return (await r.json()).accessToken;
}
async function get(t, path) {
  const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${t}` } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

const RETIRED = `('RETURNED_TO_VENDOR','SCRAPPED','SOLD','LOST')`;
// Company "today" (Asia/Kolkata), as the app uses.
const TODAY = sql(`select (now() at time zone 'Asia/Kolkata')::date`);
// State of each stocked asset, mirroring the documented rules (hr-assets.compute.ts header).
const STATE = `
with open_alloc as (
  select distinct on (a."assetId") a."assetId", a."userId"
  from asset_allocations a where a.returned = false order by a."assetId", a."fromDate" desc
), holder as (
  select o."assetId", u.id as uid,
         (u."lastWorkingDate" is not null and u."lastWorkingDate" < date '${TODAY}')
         or (u."isActive" = false and not (u."joiningDate" is not null and u."joiningDate" > date '${TODAY}')) as left_company
  from open_alloc o left join users u on u.id = o."userId"
)
select c.id, c.ownership, c.condition, c."missingSince", c."monthlyRent", c."purchaseCost",
  case
    when upper(c.status) = 'IN_REPAIR' then 'IN_REPAIR'
    when h."assetId" is not null and coalesce(h.left_company, false) then 'WITH_LEAVER'
    when h."assetId" is not null then 'IN_USE'
    when upper(c.status) in ('ALLOCATED','RETURN_PENDING') then 'IN_USE'
    when upper(c.status) = 'RESERVED' then 'RESERVED'
    else 'SPARE' end as state, h.uid
from company_assets c left join holder h on h."assetId" = c.id
where upper(c.status) not in ${RETIRED}`;

const checks = [];
const eq = (area, figure, api, expected) => checks.push({ area, figure, api, sql: expected, ok: api === expected || (typeof api === 'number' && typeof expected === 'number' && Math.abs(api - expected) < 0.01) });

const hr = await token('hr@integration.invalid');
const assets = await get(hr, '/hr-analytics/assets');
const k = assets.kpis;
const s = (where) => num(`select count(*) from (${STATE}) s where ${where}`);
eq('Assets', 'Total assets', k.total, s('true'));
eq('Assets', 'Owned', k.byOwnership.owned, s(`upper(ownership) <> 'RENTED'`));
eq('Assets', 'Rented', k.byOwnership.rented, s(`upper(ownership) = 'RENTED'`));
eq('Assets', 'In use', k.inUse, s(`state = 'IN_USE'`));
eq('Assets', 'Spare', k.spare, s(`state = 'SPARE'`));
eq('Assets', 'In repair', k.needsAttention.inRepair, s(`state = 'IN_REPAIR'`));
eq('Assets', 'With leavers', k.needsAttention.withLeavers, s(`state = 'WITH_LEAVER'`));
eq('Assets', 'Damaged', k.needsAttention.damaged, s(`upper(condition) = 'DAMAGED'`));
eq('Assets', 'Missing', k.needsAttention.missing, s(`"missingSince" is not null`));
const heldBy = k.heldBy ?? k.inUseHolders ?? k.holders;
if (heldBy !== undefined) eq('Assets', 'Held by (distinct people)', typeof heldBy === 'object' ? heldBy?.count : heldBy, num(`select count(distinct uid) from (${STATE}) s where state = 'IN_USE' and uid is not null`));
const month = TODAY.slice(0, 7);
eq('Assets', 'Rent payments this month', k.monthlyRent.bars.at(-1).amount, num(`select coalesce(sum(p."monthlyRent"),0) from asset_rental_payments p join company_assets c on c.id = p."assetId" where upper(c.status) not in ${RETIRED} and to_char(p."periodMonth",'YYYY-MM') = '${month}'`));
const from = `${assets.range.fromMonth}-01`;
eq('Assets', 'Repair cost (dates picked)', k.repairCost.amount, num(`select coalesce(sum(coalesce(r."finalCost", r."estimatedCost", 0)),0) from asset_repairs r join company_assets c on c.id = r."assetId" where upper(c.status) not in ${RETIRED} and r."reportedDate" between date '${from}' and date '${assets.range.until}'`));

const people = await get(hr, '/hr-analytics/people');
eq('People', 'Leavers in range', people.kpis.attrition.leavers, num(`select count(*) from users u where u."isSystemAccount" = false and u."lastWorkingDate" between date '${people.range?.from ?? from}' and date '${TODAY}'`));

let bad = 0;
for (const c of checks) { if (!c.ok) bad++; console.log(`${c.ok ? 'OK  ' : 'DIFF'} ${c.area.padEnd(8)} ${c.figure.padEnd(30)} api=${c.api} sql=${c.sql}`); }
console.log(`${checks.length - bad}/${checks.length} figures match`);
process.exit(bad ? 1 : 0);
