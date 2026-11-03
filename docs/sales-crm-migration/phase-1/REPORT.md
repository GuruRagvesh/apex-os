# Sales CRM Migration — Phase 1 Report

Date: 2026-11-03 (repaired the same day after review). Scope: source architecture audit, source-to-target mapping and code-reuse mapping. Documentation only.

## 1. Executive summary

The standalone CRM (`Pre_Sales_CRM`, HEAD `1e55b9f`) is a NestJS + Next.js app with 121 API endpoints, 53 Prisma models (one local-only), 17 page routes, 1 protected CRM shell layout and 7 Next server routes. Apex today reproduces a small part of it: the Sales CRM workspace shell and access foundation (Phase 0, uncommitted, unit-tested), and a partial Leads backend behind a feature flag. Every other target page is mock, local-storage or a placeholder, and clients, trainers and requirement detail have no route at all.

`11-CODE-REUSE-MAP.md` now maps all 412 source items (every source file, model, migration folder, seed, ops script and test) to an Apex target file and symbol with one of the seven reuse classifications. Most of the source is reusable: 287 of 412 items are reused as-is, ported with adapters, or merged into existing Apex code; only 8 need a rewrite, each for a stated security or correctness reason.

Main findings that shape Phase 2:

1. The source lead list is company-wide, with privacy done by hiding contact fields. Apex's approved scopes will narrow what OWN/TEAM users see. This is an intended difference, but parity tests have to treat it that way (TQ-02).
2. Apex's existing CRM models conflict with the source in five places: lead phone is required, follow-up date is a string, requirement lead is required, deal value is a Float, and delete is a hard delete (TQ-11, 16, 17, 18).
3. The source has security gaps that must not be ported. Integration routes trust the actor named in the request body (TQ-09), and the live-update stream broadcasts every event to every user (TQ-08). These are the only REWRITE_REQUIRED items.
4. Batch history, files and documents are thinner than they look. Two of three import paths write no batch, import file bytes are never stored, and documents are only URL links (TQ-09, TQ-10).
5. Production migration state: the 2026-09-11 backup has 11 migration-history rows, and its `_prisma_migrations` export names them as the first 11 committed migrations. The repository has 21 committed migrations plus 1 local-only one. So on that date 10 committed migrations were unapplied; what production has applied since is unknown. A fresh read-only copy including migration names is needed before Phase 2 sign-off (TQ-01, the only blocking question).

## 2. Coverage counts

| Measure | Count |
| --- | --- |
| Source page routes (`page.tsx`) | 17 (15 under `(protected)`, plus `/` and `/login`) |
| Source layouts | 2 (root `app/layout.tsx`; protected CRM shell `app/(protected)/layout.tsx`) |
| Mapped frontend surfaces | 18 (17 page routes + 1 protected CRM shell layout; F18 is the layout) |
| Source Next server API routes | 7 |
| Other source frontend `.tsx` components (tests excluded) | 78 |
| Source backend modules | 16 (15 wired; `VoiceNotesModule` not imported) |
| Source controllers | 21 |
| Source endpoints | 121 |
| Source Prisma models | 53 (52 committed + 1 local-only) |
| Source enums | 14 (12 committed + 2 local-only); plus 11 CHECK-constrained string vocabularies |
| Source migration directories | 21 committed at HEAD + 1 local-only = 22 in the working tree |
| Production `_prisma_migrations` rows (2026-09-11) | 11 (the first 11 committed migrations, by name) |
| Scheduled jobs | 1 (DomainEvent poller, 1 s); plus inline notification fan-out and client polling |
| Integrations | 8 (Outlook email, Teams, WhatsApp, Twilio phone, location webhook, integration status, Clearbit suggestions, Cloudinary voice notes) |
| Reports | 11 (5 dashboard, 5 analytics, lead stats) |
| Imports / exports | 3 / 4 |
| Apex CRM target routes found | 8 |
| Live / partial / mock / local-storage / placeholder target routes | 0 by default (1 with the Leads flag) / 1 / 4 / 1 / 2 |
| New Apex routes needed | 5 (clients, clients/[id], trainers, trainers/[id], requirements-sourcing/[id]) covering 7 source routes |
| Code-reuse map rows | 412 |
| Traceability rows | 512 (the original 220, plus 292 rows for components, libraries, services, DTOs, workflow files, tests, scripts and plumbing); 39 columns |
| Blocking technical questions | 1 (TQ-01, Phase 2 sign-off) |
| Non-blocking technical questions | 22 |

## 3. Reuse totals

Reuse map (`11`), one row per source item:

| Classification | Total | Frontend | Backend (controllers, DTOs, modules, plumbing) | Services and workflows | Database | Integrations | Jobs | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| REUSE_AS_IS | 19 | 9 | 1 | 9 | 0 | 0 | 0 | 0 |
| PORT_WITH_ADAPTERS | 193 | 36 | 48 | 21 | 31 | 4 | 2 | 51 |
| EXTEND_EXISTING_APEX | 75 | 54 | 1 | 3 | 16 | 0 | 0 | 1 |
| WRAP_LEGACY_LOGIC | 2 | 0 | 0 | 0 | 2 | 0 | 0 | 0 |
| REWRITE_REQUIRED | 8 | 0 | 1 | 1 | 0 | 5 | 1 | 0 |
| RETIRE_WITH_APPROVAL | 108 | 37 | 47 | 0 | 16 | 0 | 0 | 8 |
| UNRESOLVED | 7 | 0 | 1 | 1 | 1 | 4 | 0 | 0 |
| **Total** | **412** | 136 | 99 | 35 | 66 | 13 | 3 | 60 |

Traceability CSV (column 29), one row per traceability item: PORT_WITH_ADAPTERS 249, RETIRE_WITH_APPROVAL 128, EXTEND_EXISTING_APEX 97, REUSE_AS_IS 19, UNRESOLVED 9, REWRITE_REQUIRED 8, WRAP_LEGACY_LOGIC 2 (512). The CSV counts differ from the map because each endpoint has its own row: for example, Apex already has 10 of the lead endpoints (EXTEND_EXISTING_APEX), and 22 of the 23 identity endpoints retire under decisions 2 and 7 (the lead-owner picker is ported).

- **REWRITE_REQUIRED (8):** the 4 Next integration send handlers, `integration-auth.ts`, and the orchestration controller, service and poller. Each row in `11` §3 says why reuse or an adapter is unsafe.
- **UNRESOLVED (7 in the map, 9 in the CSV):** each is tied to a named question. They are voice notes (TQ-14: service, module, model, spec), location tracking (TQ-21: route, tracker, store), and in the CSV only the duplicate `PATCH /requirements/:id` handlers E056 and E086 (TQ-03).
- **RETIRE_WITH_APPROVAL:** rows marked "already approved" cite decisions 2, 3, 7 and 12. The rows that still need your approval are listed in `11` §5. They are the unused mock analytics and report screens, browser-only stores, the local backup screen, the source ops scripts and the source config carry-over list.

## 4. Validation results

| Check | Result |
| --- | --- |
| Every source page route and the shell layout is mapped | Pass (17 + 1; plus 7/7 Next routes) |
| Every source endpoint is mapped | Pass (121/121, unique ids E001–E121) |
| Every source model is mapped | Pass (53/53) |
| Every source job and integration is mapped | Pass |
| Every CRM target page has a backend dependency | Pass |
| Every protected action has a backend authorization requirement | Pass |
| Every data-bearing feature has a migration requirement | Pass |
| Every implementation treatment has a test requirement | Pass |
| Every CSV row has 39 columns, and columns 25–39 are populated | Pass (512 rows, 0 empty) |
| Every reuse classification is one of the seven | Pass (0 invalid in CSV and map) |
| Every reuse-map row has all 20 fields | Pass (0 missing) |
| Every REWRITE_REQUIRED row states why | Pass |
| No UNRESOLVED row is unexplained | Pass (each names TQ-03, TQ-14 or TQ-21) |
| No obvious secrets in the documents | Pass (0 matches) |

## 5. Validation evidence (read-only commands)

These commands were run on 2026-11-03 from Git Bash. They read files only; nothing was added to either repository to run them. The output is shown under the script.

```bash
SRC=/c/Users/LENOVO/Downloads/Pre_Sales_CRM
DOCS=/c/Users/LENOVO/Downloads/apex-os/docs/sales-crm-migration/phase-1
echo "V01 page routes:      $(find "$SRC/frontend/src/app" -name page.tsx | wc -l)"
echo "V02 layouts:          $(find "$SRC/frontend/src/app" -name layout.tsx | wc -l)"
echo "V03 Next API routes:  $(find "$SRC/frontend/src/app/api" -name route.ts | wc -l)"
echo "V04 controllers:      $(grep -rl --include='*.controller.ts' '@Controller' "$SRC/backend/src" | wc -l)"
echo "V05 endpoints:        $(grep -rhoE --include='*.controller.ts' '@(Get|Post|Put|Patch|Delete|Sse)\(' "$SRC/backend/src" | wc -l)"
echo "V06 modules:          $(find "$SRC/backend/src" -name '*.module.ts' ! -name app.module.ts | wc -l) (AppModule imports incl. ConfigModule: $(sed -n '/imports: \[/,/^  \],/p' "$SRC/backend/src/app.module.ts" | grep -cE '^ +[A-Za-z]+Module(\.forRoot\(|,)'))"
echo "V07 models (worktree/HEAD): $(grep -c '^model ' "$SRC/backend/prisma/schema.prisma") / $(git -C "$SRC" show HEAD:backend/prisma/schema.prisma | grep -c '^model ')"
echo "V08 enums  (worktree/HEAD): $(grep -c '^enum ' "$SRC/backend/prisma/schema.prisma") / $(git -C "$SRC" show HEAD:backend/prisma/schema.prisma | grep -c '^enum ')"
echo "V09 migrations (HEAD/worktree): $(git -C "$SRC" ls-tree -d --name-only HEAD backend/prisma/migrations/ | wc -l) / $(ls -d "$SRC"/backend/prisma/migrations/*/ | wc -l)"
# V10-V15: CSV rows/columns, unique endpoint ids, model coverage, reuse classes,
# empty reuse fields, unexplained UNRESOLVED, reuse-map rows and REWRITE reasons
node -e '
const fs=require("fs"),p=process.argv[1];
const parse=l=>{const o=[];let c="",q=false;for(let i=0;i<l.length;i++){const ch=l[i];if(q){if(ch==="\""&&l[i+1]==="\""){c+="\"";i++}else if(ch==="\"")q=false;else c+=ch}else{if(ch===","){o.push(c);c=""}else if(ch==="\"")q=true;else c+=ch}}o.push(c);return o};
const L=fs.readFileSync(p+"/08-SOURCE-TARGET-TRACEABILITY.csv","utf8").trim().split("\r\n").map(parse);
const H=L[0],R=L.slice(1);
const widths=[...new Set(R.map(r=>r.length))];
const eids=R.map(r=>(r[1].match(/\((E\d{3})\)/)||[])[1]).filter(Boolean);
const models=new Set(R.filter(r=>r[1].startsWith("Model ")).map(r=>r[1].slice(6)));
const CL=["REUSE_AS_IS","PORT_WITH_ADAPTERS","EXTEND_EXISTING_APEX","WRAP_LEGACY_LOGIC","REWRITE_REQUIRED","RETIRE_WITH_APPROVAL","UNRESOLVED"];
const ci=H.indexOf("Reuse classification");
const bad=R.filter(r=>!CL.includes(r[ci]));
const tot={};R.forEach(r=>tot[r[ci]]=(tot[r[ci]]||0)+1);
const empty=R.filter(r=>r.slice(24,39).some(v=>!v.trim())).length;
const unres=R.filter(r=>r[ci]==="UNRESOLVED"&&!/TQ-\d+/.test(r.join(" "))).length;
console.log("V10 CSV rows/columns:",R.length,"/",H.length,"(row widths",widths.join(","),")");
console.log("V11 endpoint ids:",eids.length,"unique",new Set(eids).size);
console.log("V12 models mapped:",models.size);
console.log("V13 CSV reuse classes:",JSON.stringify(tot),"invalid:",bad.length);
console.log("V14 CSV rows with an empty column 25-39:",empty,"; UNRESOLVED rows without a TQ reference:",unres);
const md=fs.readFileSync(p+"/11-CODE-REUSE-MAP.md","utf8");
const rows=md.split("\n").filter(l=>/^\| R\d{3} \|/.test(l));
const mt={};let mdEmpty=0,rw=0;
for(const l of rows){const c=l.split(/(?<!\\)\|/).slice(1,-1).map(s=>s.trim());const k=c[8].replace(/\*|\(.*$/g,"").trim();mt[k]=(mt[k]||0)+1;if(c.length!==21||c.some(v=>v===""))mdEmpty++;if(k==="REWRITE_REQUIRED"&&!/WHY REWRITE/.test(l))rw++;}
console.log("V15 reuse map rows:",rows.length,JSON.stringify(mt),"rows with missing fields:",mdEmpty,"REWRITE rows without reason:",rw);
' "$DOCS"
echo "V16 secret patterns: $(grep -rEn '(postgres(ql)?://[^ ]*:[^ ]*@|-----BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,}|xox[bp]-|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|(SECRET|TOKEN|PASSWORD|API_KEY)=[^ <"]+)' "$DOCS" | wc -l) matches"
```

Migration-name evidence (read-only; prints only names and status flags):

```bash
B="/c/Users/LENOVO/OneDrive - TechnoEdge Learning Services India Private Limited/Documents/PreSalesCRM/backups/render-data-export-20260911-173937"
grep -E '^public\._prisma_migrations,' "$B/table-row-counts.csv"
node -e 'const t=require("fs").readFileSync(process.argv[1],"utf8").trim().split(/\r?\n/);const h=t[0].split(",");for(const l of t.slice(1)){const c=l.split(",");console.log(c[h.indexOf("migration_name")],c[h.indexOf("finished_at")]?"finished":"unfinished",c[h.indexOf("rolled_back_at")]?"rolled-back":"")}' "$B/tables-csv/public._prisma_migrations.csv"
git -C /c/Users/LENOVO/Downloads/Pre_Sales_CRM ls-tree -d --name-only HEAD backend/prisma/migrations/
```

Output on 2026-11-03:

```
V01 page routes:      17
V02 layouts:          2
V03 Next API routes:  7
V04 controllers:      21
V05 endpoints:        121
V06 modules:          16 (AppModule imports incl. ConfigModule: 15)
V07 models (worktree/HEAD): 53 / 52
V08 enums  (worktree/HEAD): 14 / 12
V09 migrations (HEAD/worktree): 21 / 22
V10 CSV rows/columns: 512 / 39 (row widths 39 )
V11 endpoint ids: 121 unique 121
V12 models mapped: 53
V13 CSV reuse classes: {"PORT_WITH_ADAPTERS":249,"RETIRE_WITH_APPROVAL":128,"EXTEND_EXISTING_APEX":97,"UNRESOLVED":9,"REWRITE_REQUIRED":8,"REUSE_AS_IS":19,"WRAP_LEGACY_LOGIC":2} invalid: 0
V14 CSV rows with an empty column 25-39: 0 ; UNRESOLVED rows without a TQ reference: 0
V15 reuse map rows: 412 {"RETIRE_WITH_APPROVAL":108,"PORT_WITH_ADAPTERS":193,"EXTEND_EXISTING_APEX":75,"REUSE_AS_IS":19,"REWRITE_REQUIRED":8,"UNRESOLVED":7,"WRAP_LEGACY_LOGIC":2} rows with missing fields: 0 REWRITE rows without reason: 0
V16 secret patterns: 0 matches
public._prisma_migrations,11
(11 names: 20260714064732_phase_1_organization_auth_foundation … 20260820120000_analytics_event_attribution, all finished, none rolled back)
```

## 6. Phase 1 acceptance

| Criterion | Result | Where |
| --- | --- | --- |
| Every source frontend route mapped | Met | `01` §3, CSV |
| Every source API mapped | Met | `02` §6, CSV |
| Every source Prisma model mapped | Met | `03` §5, CSV |
| Every workflow documented | Met | `05` |
| Every permission rule mapped | Met | `04` §3–5 |
| Every integration and file type documented | Met | `06` |
| Every report, calculation, import and export mapped | Met | `07` |
| Every source capability has a target treatment | Met | CSV column 19 |
| `11-CODE-REUSE-MAP.md` exists, all reuse classifications populated | Met | `11`; CSV columns 25–39 |
| Expanded CSV validates | Met | §5 V10–V14 |
| Counts corrected (17 pages + 1 layout; 21 + 1 migrations) | Met | `00`, `01`, `03`, this report |
| TQ-01 corrected | Met | `09` TQ-01 |
| No unexplained UNRESOLVED reuse rows | Met | `11` §4 |
| Technical gaps separated from approved business decisions | Met | `09` |
| Phase 2 can design the schema without rediscovering the source | Met, subject to the TQ-01 data-shape checks | `10`, `11` |

**Phase 1 status: complete pending your review.** Every acceptance item above passes. The only open item is TQ-01, which blocks Phase 2 sign-off, not Phase 1.

## 7. Unresolved technical findings

TQ-01 (fresh production copy including migration names) blocks Phase 2 sign-off. The other 22 (TQ-02 to TQ-23) are non-blocking. All are listed with evidence in `09` §1.

## 8. Implementation dependency order

| # | Workstream | Blocks | Can run in parallel with | Likely overlapping files | Suggested owner | Gate tests |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | CRM access foundation (Phase 0: commit, staging migration) | everything | — | `schema.prisma`, `sales-crm/access/*`, users/auth modules | backend lead | 255 existing unit tests + staging migration dry run |
| 2 | Target schema (Phase 2) | 3–13 | 12 (UI scaffolds against mocked API contracts) | `schema.prisma`, new migrations | backend lead | `prisma validate`, migration on empty DB + staging copy |
| 3 | Shared platform services (audit, notifications, files, events, import/export framework) | 5–11 | 4 | `modules/platform/*`, `sales-crm/common` | platform owner | unit + 403/scope harness |
| 4 | Master data | 5, 7, 8 | 3 | `sales-crm/master-data/*` | backend dev A | CRUD + uniqueness + duplicate flag |
| 5 | Leads (extend) | 6, 7, 9, 11 | 4 | `sales-crm/leads.*`, `sales-access.service.ts` | backend dev B | stage/identity/redaction/scope tests (ported source specs) |
| 6 | Follow-ups and ownership | 11 | 7 | `sales-crm/leads.*`, review-queue | backend dev B | overdue grace, approvals, history |
| 7 | Requirements and sourcing | 9, 11 | 6, 8 | `sales-crm/requirements/*` | backend dev C | transfer readiness, matching parity |
| 8 | Clients and trainers | 11 | 7 | `sales-crm/clients\|trainers/*` | backend dev A | child CRUD |
| 9 | Deals | 11 | 8 | `sales-crm/deals/*` | backend dev B | won/lost attribution, money redaction |
| 10 | Files and integrations | 13 | 9, 11 | uploads, email, adapters | platform owner | disabled-mode tests; no outbound calls in staging |
| 11 | Analytics, imports, exports, settings | 12, 15 | 10 | `sales-crm/analytics\|imports\|settings/*` | backend dev C | parity harness |
| 12 | Frontend completion | 15 | 4–11 per page | `platforms/business/sales-crm/*`, `frontend/app/(workspaces)/sales-crm/*` | frontend dev | page states, 375 px layout, menu = action |
| 13 | Migration engine | 14 | 11, 12 | `backend/scripts/sales-crm-migration/*` | data engineer | dry run, reconciliation counts, exception report |
| 14 | Staging rehearsal (clean CRM staging state each time) | 15 | — | — | data engineer + QA | full reconciliation |
| 15 | Acceptance testing | 16 | — | — | QA + business | decision 36 checklist |
| 16 | Production cutover | — | — | — | release owner | sign-off |

## 9. Recommended next step

After you review this repair:

1. Make a documentation-only commit of `docs/sales-crm-migration/phase-1/`. This needs your approval.
2. Commit the Phase 0 access foundation separately, also with your approval, so the Phase 2 schema diff is clean.
3. Phase 2 schema exploration can then start from `10` and `11`. Phase 2 sign-off still needs the fresh read-only production copy (TQ-01).

## 10. What this phase did not do

No application code, Prisma schema, migration or dependency was changed. No migration or seed was run. No database was connected to or modified. No email, notification or integration call was made. Both source CRM folders were only read. Nothing was committed or pushed.
