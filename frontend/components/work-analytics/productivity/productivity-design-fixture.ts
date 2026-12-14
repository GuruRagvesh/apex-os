// DEV ONLY. The Productivity page fed with the sample data of the owner's design
// (docs/design/work-productivity/wp-productivity.html), shaped exactly like the
// API responses (GET /work-analytics/productivity/{view}), so the page can be
// compared with the design pixel for pixel without a backend. The values below
// are the output of the design's own sample-data script for its default state
// (this financial year, Apr – Nov 2026; all departments, no search), written
// out as plain data. Minutes are exact, as the API sends them. Names are the
// design's made-up ones. The gaps list is page 1 of the server's paging (25
// rows); the design's preview showed 40.
import type { ProductivityView } from '../work-api';
import type {
  CoverageDepartment,
  CoverageMonth,
  GapRow,
  ProductivityFilters,
  ProductivityKpis,
  ProductivityOptions,
  ProductivityPeopleTotals,
  ProductivityPersonRow,
  ProductivityViewData,
} from './productivity-types';
import type { ProductivityServerView } from './productivity-query';

const DEPARTMENTS = ['QC Team', 'Retail Business', 'Social Media Marketing'];
const PEOPLE_IN_SCOPE = 24;

const kpis: ProductivityKpis = {
  comparableHours: { state: 'available', minutes: 1123085, days: 2490, people: 24 },
  matchedHours: { state: 'available', minutes: 776988 },
  coverage: { state: 'available', rate: { value: 69.1833654620977, numerator: 776988, denominator: 1123085 } },
  unmatchedHours: { state: 'available', minutes: 346097, share: { value: 30.816634537902292, numerator: 346097, denominator: 1123085 } },
  daysNoTicketWork: { state: 'available', count: 167, share: { value: 6.706827309236949, numerator: 167, denominator: 2490 } },
  approvedByAnother: { state: 'available', rate: { value: 74.85760781122865, numerator: 920, denominator: 1229 } },
  timerOverlap: { state: 'available', minutes: 5970, peopleOverFiveHours: 4, lastSix: [{ month: '2026-06', minutes: 183 }, { month: '2026-07', minutes: 1129 }, { month: '2026-08', minutes: 1181 }, { month: '2026-09', minutes: 1015 }, { month: '2026-10', minutes: 1184 }, { month: '2026-11', minutes: 1278 }] },
  daysLeftOut: { state: 'available', count: 78, share: { value: 3.0373831775700935, numerator: 78, denominator: 2568 } },
};

const months: CoverageMonth[] = [
  { month: '2026-06', partial: false, comparableMinutes: 30243, matchedMinutes: 20362, coverage: { value: 67.32797672188605, numerator: 20362, denominator: 30243 }, daysNoTicketWork: 2, daysCompared: 67, daysLeftOut: 11, overlapMinutes: 183 },
  { month: '2026-07', partial: false, comparableMinutes: 230719, matchedMinutes: 156452, coverage: { value: 67.8106267797624, numerator: 156452, denominator: 230719 }, daysNoTicketWork: 35, daysCompared: 510, daysLeftOut: 13, overlapMinutes: 1129 },
  { month: '2026-08', partial: false, comparableMinutes: 207453, matchedMinutes: 144231, coverage: { value: 69.524663417738, numerator: 144231, denominator: 207453 }, daysNoTicketWork: 32, daysCompared: 466, daysLeftOut: 12, overlapMinutes: 1181 },
  { month: '2026-09', partial: false, comparableMinutes: 221266, matchedMinutes: 155973, coverage: { value: 70.49117351965506, numerator: 155973, denominator: 221266 }, daysNoTicketWork: 32, daysCompared: 493, daysLeftOut: 13, overlapMinutes: 1015 },
  { month: '2026-10', partial: false, comparableMinutes: 221056, matchedMinutes: 153515, coverage: { value: 69.44620367689636, numerator: 153515, denominator: 221056 }, daysNoTicketWork: 33, daysCompared: 485, daysLeftOut: 17, overlapMinutes: 1184 },
  { month: '2026-11', partial: true, comparableMinutes: 212348, matchedMinutes: 146455, coverage: { value: 68.96933335844933, numerator: 146455, denominator: 212348 }, daysNoTicketWork: 33, daysCompared: 469, daysLeftOut: 12, overlapMinutes: 1278 },
];

const departments: CoverageDepartment[] = [
  { department: 'QC Team', people: 8, comparableMinutes: 374925, matchedMinutes: 240084, coverage: { value: 64.03520704140828, numerator: 240084, denominator: 374925 } },
  { department: 'Retail Business', people: 9, comparableMinutes: 420984, matchedMinutes: 309873, coverage: { value: 73.60683541417251, numerator: 309873, denominator: 420984 } },
  { department: 'Social Media Marketing', people: 7, comparableMinutes: 327176, matchedMinutes: 227031, coverage: { value: 69.3910922561557, numerator: 227031, denominator: 327176 } },
];

const gapRows: GapRow[] = [
  { kind: 'outsideWorkday', userId: 'u-19', person: 'Anjali R.', department: 'Social Media Marketing', isTeamLead: false, day: '2026-11-30', minutes: 56 },
  { kind: 'outsideWorkday', userId: 'u-08', person: 'Jaya L.', department: 'QC Team', isTeamLead: false, day: '2026-11-30', minutes: 58 },
  { kind: 'autoClosed', userId: 'u-15', person: 'Kriti A.', department: 'Retail Business', isTeamLead: false, day: '2026-11-30', minutes: null },
  { kind: 'noTicketWork', userId: 'u-01', person: 'Nisha K.', department: 'QC Team', isTeamLead: true, day: '2026-11-30', minutes: 455 },
  { kind: 'noTicketWork', userId: 'u-02', person: 'Amit B.', department: 'QC Team', isTeamLead: false, day: '2026-11-28', minutes: 460 },
  { kind: 'outsideWorkday', userId: 'u-01', person: 'Nisha K.', department: 'QC Team', isTeamLead: true, day: '2026-11-28', minutes: 65 },
  { kind: 'noTicketWork', userId: 'u-07', person: 'Imran Q.', department: 'QC Team', isTeamLead: false, day: '2026-11-27', minutes: 484 },
  { kind: 'outsideWorkday', userId: 'u-15', person: 'Kriti A.', department: 'Retail Business', isTeamLead: false, day: '2026-11-27', minutes: 63 },
  { kind: 'outsideWorkday', userId: 'u-16', person: 'Lalit G.', department: 'Retail Business', isTeamLead: false, day: '2026-11-27', minutes: 57 },
  { kind: 'noTicketWork', userId: 'u-09', person: 'Rohan M.', department: 'Retail Business', isTeamLead: true, day: '2026-11-27', minutes: 475 },
  { kind: 'noTicketWork', userId: 'u-14', person: 'Harish J.', department: 'Retail Business', isTeamLead: false, day: '2026-11-26', minutes: 516 },
  { kind: 'noTicketWork', userId: 'u-22', person: 'Kunal P.', department: 'Social Media Marketing', isTeamLead: false, day: '2026-11-26', minutes: 460 },
  { kind: 'noTicketWork', userId: 'u-14', person: 'Harish J.', department: 'Retail Business', isTeamLead: false, day: '2026-11-25', minutes: 469 },
  { kind: 'noTicketWork', userId: 'u-07', person: 'Imran Q.', department: 'QC Team', isTeamLead: false, day: '2026-11-24', minutes: 462 },
  { kind: 'autoClosed', userId: 'u-22', person: 'Kunal P.', department: 'Social Media Marketing', isTeamLead: false, day: '2026-11-23', minutes: null },
  { kind: 'autoClosed', userId: 'u-18', person: 'Tara S.', department: 'Social Media Marketing', isTeamLead: true, day: '2026-11-23', minutes: null },
  { kind: 'noTicketWork', userId: 'u-11', person: 'Bina D.', department: 'Retail Business', isTeamLead: false, day: '2026-11-21', minutes: 462 },
  { kind: 'autoClosed', userId: 'u-04', person: 'Divya P.', department: 'QC Team', isTeamLead: false, day: '2026-11-21', minutes: null },
  { kind: 'outsideWorkday', userId: 'u-04', person: 'Divya P.', department: 'QC Team', isTeamLead: false, day: '2026-11-20', minutes: 64 },
  { kind: 'noTicketWork', userId: 'u-11', person: 'Bina D.', department: 'Retail Business', isTeamLead: false, day: '2026-11-19', minutes: 495 },
  { kind: 'noTicketWork', userId: 'u-21', person: 'Esha B.', department: 'Social Media Marketing', isTeamLead: false, day: '2026-11-19', minutes: 495 },
  { kind: 'noTicketWork', userId: 'u-12', person: 'Faisal K.', department: 'Retail Business', isTeamLead: false, day: '2026-11-19', minutes: 491 },
  { kind: 'noTicketWork', userId: 'u-13', person: 'Geeta N.', department: 'Retail Business', isTeamLead: false, day: '2026-11-19', minutes: 458 },
  { kind: 'outsideWorkday', userId: 'u-23', person: 'Neel V.', department: 'Social Media Marketing', isTeamLead: false, day: '2026-11-19', minutes: 64 },
  { kind: 'noTicketWork', userId: 'u-03', person: 'Chetan R.', department: 'QC Team', isTeamLead: false, day: '2026-11-18', minutes: 475 },
];

const gapCounts = { all: 59, noTicketWork: 28, noWorkday: 2, overlappingTimers: 2, outsideWorkday: 13, autoClosed: 14, longTimer: 0 };
const GAP_TOTAL = 59;

const personRows: ProductivityPersonRow[] = [
  { userId: 'u-10', name: 'Aakash T.', department: 'Retail Business', isTeamLead: false, daysCompared: 105, comparableMinutes: 47222, matchedMinutes: 26879, coverage: { value: 56.920503155308964, numerator: 26879, denominator: 47222 }, unmatchedMinutes: 20343, daysNoTicketWork: 10, overlapMinutes: 42, daysLeftOut: 3, reasons: ['10 days no ticket work'] },
  { userId: 'u-02', name: 'Amit B.', department: 'QC Team', isTeamLead: false, daysCompared: 106, comparableMinutes: 47358, matchedMinutes: 34139, coverage: { value: 72.08708138012585, numerator: 34139, denominator: 47358 }, unmatchedMinutes: 13219, daysNoTicketWork: 5, overlapMinutes: 55, daysLeftOut: 1, reasons: ['5 days no ticket work'] },
  { userId: 'u-19', name: 'Anjali R.', department: 'Social Media Marketing', isTeamLead: false, daysCompared: 102, comparableMinutes: 45220, matchedMinutes: 31261, coverage: { value: 69.13091552410438, numerator: 31261, denominator: 45220 }, unmatchedMinutes: 13959, daysNoTicketWork: 6, overlapMinutes: 45, daysLeftOut: 6, reasons: ['6 days no ticket work', '6 days left out'] },
  { userId: 'u-11', name: 'Bina D.', department: 'Retail Business', isTeamLead: false, daysCompared: 94, comparableMinutes: 41667, matchedMinutes: 31086, coverage: { value: 74.60580315357477, numerator: 31086, denominator: 41667 }, unmatchedMinutes: 10581, daysNoTicketWork: 5, overlapMinutes: 50, daysLeftOut: 12, reasons: ['5 days no ticket work', '12 days left out'] },
  { userId: 'u-03', name: 'Chetan R.', department: 'QC Team', isTeamLead: false, daysCompared: 106, comparableMinutes: 47157, matchedMinutes: 37886, coverage: { value: 80.34014038212779, numerator: 37886, denominator: 47157 }, unmatchedMinutes: 9271, daysNoTicketWork: 5, overlapMinutes: 1529, daysLeftOut: 2, reasons: ['5 days no ticket work', '25 h timer overlap'] },
  { userId: 'u-20', name: 'Dhruv M.', department: 'Social Media Marketing', isTeamLead: false, daysCompared: 103, comparableMinutes: 47209, matchedMinutes: 37797, coverage: { value: 80.0631235569489, numerator: 37797, denominator: 47209 }, unmatchedMinutes: 9412, daysNoTicketWork: 5, overlapMinutes: 29, daysLeftOut: 3, reasons: ['5 days no ticket work'] },
  { userId: 'u-04', name: 'Divya P.', department: 'QC Team', isTeamLead: false, daysCompared: 99, comparableMinutes: 43642, matchedMinutes: 35653, coverage: { value: 81.69423949406534, numerator: 35653, denominator: 43642 }, unmatchedMinutes: 7989, daysNoTicketWork: 5, overlapMinutes: 58, daysLeftOut: 9, reasons: ['5 days no ticket work', '9 days left out'] },
  { userId: 'u-21', name: 'Esha B.', department: 'Social Media Marketing', isTeamLead: false, daysCompared: 105, comparableMinutes: 49126, matchedMinutes: 38122, coverage: { value: 77.60045597036192, numerator: 38122, denominator: 49126 }, unmatchedMinutes: 11004, daysNoTicketWork: 5, overlapMinutes: 1209, daysLeftOut: 2, reasons: ['5 days no ticket work', '20 h timer overlap'] },
  { userId: 'u-12', name: 'Faisal K.', department: 'Retail Business', isTeamLead: false, daysCompared: 103, comparableMinutes: 47901, matchedMinutes: 34029, coverage: { value: 71.04027055802592, numerator: 34029, denominator: 47901 }, unmatchedMinutes: 13872, daysNoTicketWork: 5, overlapMinutes: 37, daysLeftOut: 4, reasons: ['5 days no ticket work'] },
  { userId: 'u-13', name: 'Geeta N.', department: 'Retail Business', isTeamLead: false, daysCompared: 104, comparableMinutes: 45583, matchedMinutes: 41682, coverage: { value: 91.4419849505298, numerator: 41682, denominator: 45583 }, unmatchedMinutes: 3901, daysNoTicketWork: 1, overlapMinutes: 42, daysLeftOut: 2, reasons: [] },
  { userId: 'u-05', name: 'Gopal S.', department: 'QC Team', isTeamLead: false, daysCompared: 105, comparableMinutes: 47623, matchedMinutes: 34626, coverage: { value: 72.7085651890893, numerator: 34626, denominator: 47623 }, unmatchedMinutes: 12997, daysNoTicketWork: 5, overlapMinutes: 50, daysLeftOut: 2, reasons: ['5 days no ticket work'] },
  { userId: 'u-14', name: 'Harish J.', department: 'Retail Business', isTeamLead: false, daysCompared: 103, comparableMinutes: 46575, matchedMinutes: 17767, coverage: { value: 38.14707461084273, numerator: 17767, denominator: 46575 }, unmatchedMinutes: 28808, daysNoTicketWork: 15, overlapMinutes: 38, daysLeftOut: 1, reasons: ['15 days no ticket work'] },
  { userId: 'u-06', name: 'Hema V.', department: 'QC Team', isTeamLead: false, daysCompared: 107, comparableMinutes: 49230, matchedMinutes: 18625, coverage: { value: 37.832622384724765, numerator: 18625, denominator: 49230 }, unmatchedMinutes: 30605, daysNoTicketWork: 16, overlapMinutes: 30, daysLeftOut: 1, reasons: ['16 days no ticket work'] },
  { userId: 'u-07', name: 'Imran Q.', department: 'QC Team', isTeamLead: false, daysCompared: 104, comparableMinutes: 47457, matchedMinutes: 30364, coverage: { value: 63.9821311924479, numerator: 30364, denominator: 47457 }, unmatchedMinutes: 17093, daysNoTicketWork: 9, overlapMinutes: 33, daysLeftOut: 2, reasons: ['9 days no ticket work'] },
  { userId: 'u-08', name: 'Jaya L.', department: 'QC Team', isTeamLead: false, daysCompared: 103, comparableMinutes: 46100, matchedMinutes: 24631, coverage: { value: 53.4295010845987, numerator: 24631, denominator: 46100 }, unmatchedMinutes: 21469, daysNoTicketWork: 10, overlapMinutes: 47, daysLeftOut: 2, reasons: ['10 days no ticket work'] },
  { userId: 'u-15', name: 'Kriti A.', department: 'Retail Business', isTeamLead: false, daysCompared: 106, comparableMinutes: 48831, matchedMinutes: 43876, coverage: { value: 89.85275746964018, numerator: 43876, denominator: 48831 }, unmatchedMinutes: 4955, daysNoTicketWork: 3, overlapMinutes: 1027, daysLeftOut: 2, reasons: ['17 h timer overlap'] },
  { userId: 'u-22', name: 'Kunal P.', department: 'Social Media Marketing', isTeamLead: false, daysCompared: 102, comparableMinutes: 45466, matchedMinutes: 17122, coverage: { value: 37.65890995469142, numerator: 17122, denominator: 45466 }, unmatchedMinutes: 28344, daysNoTicketWork: 16, overlapMinutes: 43, daysLeftOut: 3, reasons: ['16 days no ticket work'] },
  { userId: 'u-16', name: 'Lalit G.', department: 'Retail Business', isTeamLead: false, daysCompared: 104, comparableMinutes: 45861, matchedMinutes: 34501, coverage: { value: 75.22949783040056, numerator: 34501, denominator: 45861 }, unmatchedMinutes: 11360, daysNoTicketWork: 5, overlapMinutes: 45, daysLeftOut: 1, reasons: ['5 days no ticket work'] },
  { userId: 'u-17', name: 'Mansi C.', department: 'Retail Business', isTeamLead: false, daysCompared: 107, comparableMinutes: 47704, matchedMinutes: 38484, coverage: { value: 80.67248029515345, numerator: 38484, denominator: 47704 }, unmatchedMinutes: 9220, daysNoTicketWork: 5, overlapMinutes: 51, daysLeftOut: 2, reasons: ['5 days no ticket work'] },
  { userId: 'u-23', name: 'Neel V.', department: 'Social Media Marketing', isTeamLead: false, daysCompared: 104, comparableMinutes: 45973, matchedMinutes: 32663, coverage: { value: 71.04822395754029, numerator: 32663, denominator: 45973 }, unmatchedMinutes: 13310, daysNoTicketWork: 5, overlapMinutes: 55, daysLeftOut: 2, reasons: ['5 days no ticket work'] },
  { userId: 'u-01', name: 'Nisha K.', department: 'QC Team', isTeamLead: true, daysCompared: 104, comparableMinutes: 46358, matchedMinutes: 24160, coverage: { value: 52.11613960912895, numerator: 24160, denominator: 46358 }, unmatchedMinutes: 22198, daysNoTicketWork: 11, overlapMinutes: 46, daysLeftOut: 1, reasons: ['11 days no ticket work'] },
  { userId: 'u-24', name: 'Pallavi H.', department: 'Social Media Marketing', isTeamLead: false, daysCompared: 106, comparableMinutes: 48183, matchedMinutes: 31190, coverage: { value: 64.73237448892763, numerator: 31190, denominator: 48183 }, unmatchedMinutes: 16993, daysNoTicketWork: 7, overlapMinutes: 50, daysLeftOut: 2, reasons: ['7 days no ticket work'] },
  { userId: 'u-09', name: 'Rohan M.', department: 'Retail Business', isTeamLead: true, daysCompared: 109, comparableMinutes: 49640, matchedMinutes: 41569, coverage: { value: 83.74093473005641, numerator: 41569, denominator: 49640 }, unmatchedMinutes: 8071, daysNoTicketWork: 4, overlapMinutes: 1312, daysLeftOut: 0, reasons: ['22 h timer overlap'] },
  { userId: 'u-18', name: 'Tara S.', department: 'Social Media Marketing', isTeamLead: true, daysCompared: 99, comparableMinutes: 45999, matchedMinutes: 38876, coverage: { value: 84.51488075827736, numerator: 38876, denominator: 45999 }, unmatchedMinutes: 7123, daysNoTicketWork: 4, overlapMinutes: 47, daysLeftOut: 13, reasons: ['13 days left out'] },
];

const totals: { everyone: ProductivityPeopleTotals; needsAttention: ProductivityPeopleTotals } = {
  everyone: { people: 24, daysCompared: 2490, comparableMinutes: 1123085, matchedMinutes: 776988, coverage: { value: 69.1833654620977, numerator: 776988, denominator: 1123085 }, unmatchedMinutes: 346097, daysNoTicketWork: 167, overlapMinutes: 5970, daysLeftOut: 78 },
  needsAttention: { people: 23, daysCompared: 2386, comparableMinutes: 1077502, matchedMinutes: 735306, coverage: { value: 68.24172948170862, numerator: 735306, denominator: 1077502 }, unmatchedMinutes: 342196, daysNoTicketWork: 166, overlapMinutes: 5928, daysLeftOut: 76 },
};

const filters: ProductivityFilters = { from: '2026-04', to: '2026-11', departmentId: null, q: null };
const options: ProductivityOptions = {
  departments: DEPARTMENTS.map((name, i) => ({ id: `dept-${i + 1}`, name })),
  firstMonth: '2026-06',
  currentMonth: '2026-11',
  financialYearStart: '2026-04',
};

function frame(view: ProductivityServerView, data: ProductivityViewData): ProductivityView {
  return {
    page: 'productivity',
    view,
    scope: { kind: 'COMPANY', description: 'everyone in the company', peopleInScope: PEOPLE_IN_SCOPE },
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

export const PRODUCTIVITY_DESIGN_FIXTURE: Record<ProductivityServerView, ProductivityView> = {
  coverage: frame('coverage', { view: 'coverage', kpis, charts: { months, departments } }),
  gaps: frame('gaps', { view: 'gaps', kpis, counts: gapCounts, kind: null, page: 1, pageSize: 25, total: GAP_TOTAL, rows: gapRows }),
  people: frame('people', { view: 'people', kpis, rows: personRows, totals }),
};
