// DEV ONLY. The Tickets page fed with made-up data shaped exactly like the
// API responses (GET /work-analytics/tickets/{view}), sized like the sample
// numbers of docs/design/work-productivity/wp-tickets.html, so the page can be
// compared with the design pixel for pixel without a backend. Deterministic:
// the same data on every load. Names and departments are invented.
import type { TicketsView } from '../work-api';
import type {
  AttentionRow,
  PersonRow,
  ReviewRow,
  TicketsAnalyticsCharts,
  TicketsFilters,
  TicketsKpis,
  TicketsOptions,
  TicketsViewData,
} from './tickets-types';
import type { TicketsServerView } from './tickets-query';

const DEPTS = ['Department A', 'Department B', 'Department C'];
const ROSTER: Record<string, string[]> = {
  'Department A': ['Asha M.', 'Bharat K.', 'Chitra D.', 'Deepak R.', 'Esha N.', 'Farid S.', 'Gauri P.'],
  'Department B': ['Harsh V.', 'Ira T.', 'Jatin L.', 'Kavya B.', 'Lokesh G.', 'Meera C.', 'Nikhil A.', 'Ojas F.'],
  'Department C': ['Pooja H.', 'Quasim J.', 'Ritu W.', 'Sahil E.', 'Tanvi O.', 'Uday Y.'],
};
const LEADS = new Set(['Asha M.', 'Harsh V.', 'Pooja H.']);
const WORK_TYPES = ['Content writing', 'Data entry', 'Design', 'General', 'Product listing', 'Quality check', 'Report', 'Social post'];
const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

/** Small seeded random numbers (mulberry32), so the fixture never changes. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = rng(21);
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));

const people = DEPTS.flatMap((d) => ROSTER[d].map((name) => ({ name, department: d })));
let ticketNo = 1040;
const ticket = (title: string, workType: string) => {
  const n = ticketNo++;
  return { id: `fixture-${n}`, number: `TK-${n}`, title, workType };
};

const filters: TicketsFilters = { from: '2026-04', to: '2026-11', departmentId: null, workType: null, q: null };
const options: TicketsOptions = {
  departments: DEPTS.map((name, i) => ({ id: `dept-${i + 1}`, name })),
  workTypes: WORK_TYPES,
  firstMonth: '2026-06',
  currentMonth: '2026-11',
  financialYearStart: '2026-04',
};

const hoursByMonth = [612, 1488, 1530, 1611, 1702, 1563];
const started = [212, 498, 507, 529, 556, 541];
const finished = [171, 461, 495, 512, 538, 470];

const kpis: TicketsKpis = {
  hoursTracked: {
    hours: hoursByMonth.reduce((a, b) => a + b, 0),
    perPersonMonth: 46,
    people: people.length,
    lastSix: MONTHS.map((month, i) => ({ month, hours: hoursByMonth[i] })),
  },
  finished: { finished: finished.reduce((a, b) => a + b, 0), started: started.reduce((a, b) => a + b, 0) },
  openNow: { total: 214, byStatus: { OPEN: 58, IN_PROGRESS: 71, REVIEW: 85 } },
  waitingForReview: { total: 85, overTwoDays: 19, oldestDays: 12 },
  overdueNow: { total: 34, people: 14 },
  selfApproved: { value: 38.4, numerator: 1015, denominator: 2643 },
  longTimers: { count: 9, people: 7, hours: 118, lastSix: MONTHS.map((month, i) => ({ month, count: [1, 2, 1, 3, 1, 1][i] })) },
  general: { value: 71.2, numerator: 2161, denominator: 3035 },
};

const charts: TicketsAnalyticsCharts = {
  hoursByMonth: MONTHS.map((month, i) => ({ month, hours: hoursByMonth[i], partial: i === MONTHS.length - 1 })),
  startedFinishedByMonth: MONTHS.map((month, i) => ({ month, started: started[i], finished: finished[i], partial: i === MONTHS.length - 1 })),
  hoursByDepartment: [
    { department: 'Department A', hours: 2410, people: 7, perPersonMonth: 57.4 },
    { department: 'Department B', hours: 3155, people: 8, perPersonMonth: 65.7 },
    { department: 'Department C', hours: 2941, people: 6, perPersonMonth: 81.7 },
  ],
  hoursByWorkType: [
    { workType: 'General', hours: 5822, share: 68.4, isGeneral: true },
    { workType: 'Product listing', hours: 712, share: 8.4, isGeneral: false },
    { workType: 'Quality check', hours: 604, share: 7.1, isGeneral: false },
    { workType: 'Social post', hours: 455, share: 5.3, isGeneral: false },
    { workType: 'Report', hours: 318, share: 3.7, isGeneral: false },
    { workType: 'Design', hours: 266, share: 3.1, isGeneral: false },
    { workType: 'Data entry', hours: 201, share: 2.4, isGeneral: false },
    { workType: 'Content writing', hours: 128, share: 1.5, isGeneral: false },
  ],
  openByStatusAge: [
    { status: 'OPEN', buckets: [41, 9, 5, 3] },
    { status: 'IN_PROGRESS', buckets: [47, 14, 7, 3] },
    { status: 'REVIEW', buckets: [52, 21, 9, 3] },
  ],
  waitingByReviewer: [
    { reviewer: 'Asha M.', upToTwoDays: 22, overTwoDays: 6, includesOwnWork: false },
    { reviewer: 'Esha N.', upToTwoDays: 1, overTwoDays: 1, includesOwnWork: true },
    { reviewer: 'Harsh V.', upToTwoDays: 25, overTwoDays: 7, includesOwnWork: false },
    { reviewer: 'Pooja H.', upToTwoDays: 17, overTwoDays: 5, includesOwnWork: false },
    { reviewer: 'Vikas Z.', upToTwoDays: 1, overTwoDays: 0, includesOwnWork: false },
  ],
  approvalsByMonth: MONTHS.map((month, i) => {
    const total = [160, 441, 470, 488, 512, 446][i];
    const self = Math.round(total * [0.42, 0.4, 0.39, 0.38, 0.37, 0.36][i]);
    return { month, byAnother: total - self, selfApproved: self, partial: i === MONTHS.length - 1 };
  }),
  timeToReview: MONTHS.map((month, i) => ({ month, days: [1.9, 1.7, 1.6, 1.8, 1.5, 1.4][i], partial: i === MONTHS.length - 1 })),
};

const TITLES = ['Daily work', 'Follow-ups', 'List new SKUs', 'QC batch', 'Weekly report', 'Banner set', 'Schedule posts', 'Order sheet'];
const pickType = () => (rnd() < 0.7 ? 'General' : WORK_TYPES[int(0, WORK_TYPES.length - 1)]);
const iso = (day: number, hour = 10) => `2026-11-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;

const attention: AttentionRow[] = [];
for (let i = 0; i < 34; i++) {
  const p = people[int(0, people.length - 1)];
  const late = Math.max(1, Math.round(Math.pow(rnd(), 2) * 20));
  attention.push({
    kind: 'overdue',
    ticket: ticket(TITLES[int(0, TITLES.length - 1)], pickType()),
    person: p.name,
    department: p.department,
    dueAt: iso(Math.max(1, 30 - late), 13),
    daysLate: late,
    status: rnd() < 0.5 ? 'OPEN' : 'IN_PROGRESS',
  });
}
for (let i = 0; i < 19; i++) {
  const p = people[int(0, people.length - 1)];
  const reviewer = [...LEADS][DEPTS.indexOf(p.department)];
  attention.push({ kind: 'review', ticket: ticket(TITLES[int(0, TITLES.length - 1)], pickType()), person: reviewer, department: p.department, doneBy: p.name, waitingDays: int(3, 12) });
}
for (let i = 0; i < 3; i++) {
  const p = people[int(0, people.length - 1)];
  attention.push({ kind: 'longTimer', ticket: ticket(TITLES[int(0, TITLES.length - 1)], pickType()), person: p.name, department: p.department, timerHours: 10 + int(5, 140) / 10, timerStartedAt: iso(20 + i), running: false });
}
for (const name of ['Deepak R.', 'Lokesh G.', 'Tanvi O.']) {
  attention.push({ kind: 'noTicketWork', ticket: null, person: name, department: people.find((p) => p.name === name)!.department });
}
const order = ['overdue', 'review', 'longTimer', 'noTicketWork'];
attention.sort(
  (a, b) =>
    order.indexOf(a.kind) - order.indexOf(b.kind) ||
    (b.daysLate ?? b.waitingDays ?? b.timerHours ?? 0) - (a.daysLate ?? a.waitingDays ?? a.timerHours ?? 0) ||
    (a.person ?? '').localeCompare(b.person ?? ''),
);

const personRows: PersonRow[] = people
  .map((p, i) => {
    const lead = LEADS.has(p.name);
    const hours = p.name === 'Ojas F.' ? null : 200 + int(80, 420);
    const fin = hours == null ? 0 : int(60, 190);
    const self = lead ? Math.round(fin * 0.9) : Math.round(fin * (i % 5 === 1 ? 0.8 : 0.3));
    const overdue = i % 4 === 0 ? int(3, 5) : int(0, 2);
    const longTimers = i % 6 === 2 ? 1 : 0;
    const reasons: string[] = [];
    if (overdue >= 3) reasons.push(`${overdue} overdue`);
    if (longTimers) reasons.push(`${longTimers} long timer`);
    if (!lead && fin && self / fin >= 0.5) reasons.push(`${Math.round((self / fin) * 100)}% self-approved`);
    if (hours == null) reasons.push('no hours tracked');
    const openNow = int(4, 16);
    return {
      userId: `fixture-user-${i + 1}`,
      name: p.name,
      department: p.department,
      isTeamLead: lead,
      hours,
      finished: fin,
      openNow,
      waitingForReview: Math.min(openNow, int(1, 7)),
      overdue,
      longTimers,
      selfApproved: self,
      generalShare: hours == null ? null : int(45, 92),
      reasons,
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const reviewRows: ReviewRow[] = Array.from({ length: 85 }, (_, i) => {
  const p = people[int(0, people.length - 1)];
  const waitingDays = i < 19 ? int(3, 12) : int(0, 2);
  const same = i % 23 === 4;
  return {
    ticket: ticket(TITLES[int(0, TITLES.length - 1)], pickType()),
    doneBy: p.name,
    reviewer: same ? p.name : [...LEADS][DEPTS.indexOf(p.department)],
    samePerson: same,
    department: p.department,
    sentAt: iso(Math.max(1, 30 - waitingDays), 11),
    waitingDays,
    hoursTracked: rnd() < 0.15 ? null : int(5, 60) / 10,
  };
}).sort((a, b) => b.waitingDays - a.waitingDays);

function frame(view: TicketsServerView, data: TicketsViewData): TicketsView {
  return {
    page: 'tickets',
    view,
    scope: { kind: 'COMPANY', description: 'everyone in the company', peopleInScope: people.length },
    timeZone: 'Asia/Kolkata',
    snapshotAt: '2026-11-30T12:00:00.000Z',
    definitionsVersion: 'fixture',
    state: 'ready',
    filters,
    options,
    data,
    kpis: [],
    charts: [],
    rows: [],
  };
}

export const TICKETS_DESIGN_FIXTURE: Record<TicketsServerView, TicketsView> = {
  analytics: frame('analytics', { view: 'analytics', kpis, charts }),
  attention: frame('attention', { view: 'attention', kpis, rows: attention }),
  people: frame('people', { view: 'people', kpis, rows: personRows }),
  reviews: frame('reviews', {
    view: 'reviews',
    kpis,
    tiles: { waiting: 85, overTwoDays: 19, oldestDays: 12, avgDaysToReview: 1.6 },
    rows: reviewRows,
  }),
};
