'use client';

// DEV ONLY. The Assets tab in the same frame as the design file (empty
// sidebar column, same <main> padding) so the content areas compare pixel for
// pixel. Fed with the design's own sample data (assets-design-fixture.ts).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { HrShellView } from '@/components/hr-management/hr-shell';
import { AssetsTab } from '@/components/hr-management/assets/assets-tab';
import { ASSETS_DESIGN_FIXTURE } from '@/components/hr-management/assets/assets-design-fixture';

const TABS = [
  { key: 'people', label: 'People', href: '/dev/hr-people-fixture' },
  { key: 'attendance', label: 'Attendance', href: '/dev/hr-attendance-fixture' },
  { key: 'assets', label: 'Assets', href: '/dev/hr-assets-fixture' },
] as const;

// The design's header filter choices (the generated sample sends only departments and types).
const opts = (...labels: string[]) => labels.map((label) => ({ id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label }));
const A = ASSETS_DESIGN_FIXTURE.analytics;
// The figures the design's own KPI cards show for its sample (its counting differs slightly from
// the generated data), so the cards hold the design's numbers and text widths.
const ANALYTICS = {
  ...A,
  filters: {
    ...A.filters,
    categories: opts('Computers', 'Displays', 'Peripherals', 'Accessories', 'Mobile & telecom'),
    entities: opts('Company A', 'Company B', 'Company C'),
    models: opts('22MP410', '65W USB-C', 'A14', 'B100', 'EliteBook 840 G6', 'Evolve 20'),
    statuses: opts('Working', 'Spare', 'In repair', 'Damaged', 'Missing', 'With leavers'),
    ownerships: opts('Owned', 'Rented'),
    years: opts('Added FY 26–27', 'Added FY 25–26', 'Added FY 24–25'),
    warranties: opts('Warranty active', 'Ending in 60 days', 'Warranty ended', 'Warranty unknown'),
    ages: opts('Age Under 1 y', 'Age 1–2 y', 'Age 2–3 y', 'Age 3–4 y', 'Age 4+ y'),
  },
  kpis: {
    ...A.kpis,
    inUse: 115,
    inUseHolders: 38,
    spare: 55,
    needsAttention: { ...A.kpis.needsAttention, count: 24, damaged: 5 },
    healthRate: { pct: 87.6, healthy: 170, total: 194 },
    unassigned90: 51,
    unassignedValue: { amount: 431000, missing: 0, rented: 0 },
    repairCost: { ...A.kpis.repairCost, avgDaysOut: 8.4 },
  },
  // The design's holder figures (42 people hold 138 items, 3.3 each, everyone has a laptop or PC).
  health: {
    byCompany: [],
    byProblem: { types: [], rows: [] },
    configurations: [],
    holders: { activePeople: 42, noComputer: 0, noComputerWhy: null, inUseItems: 138, holders: 42, itemsPerHolder: 3.3, itemsPerHolderWhy: null },
  },
  // The design's completeness rows.
  completeness: [
    { field: 'holderLinked', label: 'Holder linked to a person', filled: 189, total: 194 },
    { field: 'assetCode', label: 'Asset tag', filled: 192, total: 194 },
    { field: 'brandModel', label: 'Company and model', filled: 192, total: 194 },
    { field: 'acquiredOn', label: 'Purchase or rent date', filled: 191, total: 194 },
    { field: 'specs', label: 'Full specification', filled: 189, total: 194 },
    { field: 'serial', label: 'Serial number', filled: 194, total: 194 },
    { field: 'warranty', label: 'Warranty end', filled: 194, total: 194 },
  ],
};

// The design's job titles for its sample people (made-up names, fixture only).
const TITLES: Record<string, string> = {
  'Alda T.': 'Trainer',
  'Brin T.': 'Senior Trainer',
  'Cael T.': 'Content Writer',
  'Dara T.': 'Intern',
  'Elio T.': 'Senior Sales Executive',
  'Fenna T.': 'Inside Sales',
  'Galen T.': 'Sales Executive',
  'Hale T.': 'QA Engineer',
  'Ines T.': 'Manager',
  'Joss T.': 'Trainer',
  'Kaia T.': 'Senior Trainer',
  'Lio T.': 'Content Writer',
  'Mira T.': 'Team lead',
  'Nilo T.': 'Senior Sales Executive',
  'Orla T.': 'Intern',
  'Pell T.': 'Sales Executive',
  'Quin T.': 'Developer',
  'Rhea T.': 'Executive Assistant',
  'Soren T.': 'Trainer',
  'Tova T.': 'Senior Trainer',
  'Ulla T.': 'Content Writer',
  'Vero T.': 'Team lead',
  'Wren T.': 'Senior Sales Executive',
  'Xan T.': 'Inside Sales',
  'Yara T.': 'Sales Executive',
  'Zeno T.': 'Intern',
  'Arlo T.': 'Team lead',
  'Bex T.': 'Trainer',
  'Cova T.': 'Senior Trainer',
  'Demi T.': 'HR & Admin',
  'Edda T.': 'Trainer',
  'Faro T.': 'Senior Sales Executive',
  'Gia T.': 'Inside Sales',
  'Hugo T.': 'Sales Executive',
  'Ivo T.': 'HR & Admin',
  'Juno T.': 'Executive Assistant',
  'Kip T.': 'Intern',
  'Lark T.': 'Founder & CEO',
};
const REG = ASSETS_DESIGN_FIXTURE.register;
const REGISTER = { ...REG, people: REG.people.map((p) => ({ ...p, person: { ...p.person, designation: TITLES[p.person.name] ?? null } })) };
// Departments for forms and movements, from the same sample people.
const DEPT = new Map<string, string | null>(REG.people.map((p) => [p.person.name, p.person.department]));

// Every open request can send its asset form, as the design's Form buttons can.
const R = ASSETS_DESIGN_FIXTURE.requests;
// The design's form states: "Printed · waiting for signatures" and "Signed copy uploaded".
const FORM_STATE: Record<string, string> = { SENT: 'PRINTED', SIGNED: 'SIGNED_COPY_RECEIVED' };
const REQUESTS = {
  ...R,
  requests: R.requests.map((r) => ({ ...r, form: r.form ?? { kind: 'send' as const, purposes: ['ASSIGN'] as Array<'ASSIGN'> } })),
  forms: R.forms.map((f) => ({ ...f, status: FORM_STATE[f.status] ?? f.status, department: DEPT.get(f.recipient) ?? null })),
  movements: R.movements.map((m) => ({ ...m, department: DEPT.get(m.person) ?? null })),
};

// Add opens on Laptop, as the design's Add dialog does (fixture only).
const FIXTURE = { ...ASSETS_DESIGN_FIXTURE, analytics: ANALYTICS, register: REGISTER, requests: REQUESTS, addTypeId: 'type-Laptop' };
// The design opens on "This financial year" (Apr – Nov 2026): the same dates in the address bar.
const FY = { from: '2026-04', to: '2026-11' };

const FRAME = `
.fx-app{display:grid;grid-template-columns:216px 1fr;min-height:100vh;background:#f6f7f3}
.fx-main{padding:16px 22px 40px;min-width:0}
@media (min-width:1600px){.fx-main{max-width:1560px}}
@media (max-width:1024px){.fx-app{grid-template-columns:64px 1fr}}
@media (max-width:720px){.fx-app{grid-template-columns:1fr}.fx-side{display:none}.fx-main{padding:10px 10px 30px}}
`;

export function AssetsFixturePage() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.has('from') && !q.has('to')) {
      q.set('from', FY.from);
      q.set('to', FY.to);
      window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q}${window.location.hash}`);
    }
    setReady(true);
  }, []);
  return (
    <QueryClientProvider client={client}>
      <div className="fx-app">
        <style>{FRAME}</style>
        <div className="fx-side" aria-hidden="true" />
        <main className="fx-main">
          <HrShellView tabs={TABS as never} current="assets">
            {ready && <AssetsTab fixture={FIXTURE as typeof ASSETS_DESIGN_FIXTURE} />}
          </HrShellView>
        </main>
      </div>
    </QueryClientProvider>
  );
}
