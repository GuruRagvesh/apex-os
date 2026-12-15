// DEV ONLY. The Workday page fed with the sample data of the owner's design
// (docs/design/work-productivity/wp-workday.html), shaped exactly like the API
// responses (GET /work-analytics/workday/{view}), so the page can be compared
// with the design pixel for pixel without a backend. The values below are the
// output of the design's own sample-data script for its default state (this
// financial year, Apr – Nov 2026; all departments, no search), written out as
// plain data: the same numbers, names, departments and rows the design shows.
// Hours have one decimal and minutes are whole, as the API sends them. Names
// are the design's made-up ones. The auto-closed list is page 1 of the
// server's paging (25 rows); the design's preview showed 15.
import type { WorkdayView } from '../work-api';
import type {
  AutoClosedPage,
  NeedsReviewRow,
  WorkdayFilters,
  WorkdayKpis,
  WorkdayOptions,
  WorkdayOverviewCharts,
  WorkdayPeopleTotals,
  WorkdayPersonRow,
  WorkdayViewData,
} from './workday-types';
import type { WorkdayServerView } from './workday-query';

const DEPARTMENTS = ['QC Team', 'Retail Business', 'Social Media Marketing'];
const PEOPLE_IN_SCOPE = 24;

const kpis: WorkdayKpis = { workdayHours: { state: 'available', hours: 20414, people: 24, keptApartHours: 1025.5 }, meetingHours: { state: 'available', hours: 1741.1, share: { value: 8.5, numerator: 104469, denominator: 1224843 } }, breakHours: { state: 'available', hours: 2376.9, minutesPerWorkday: 57 }, workdaysRecorded: { state: 'available', count: 2568, sessions: 3030 }, averageWorkday: { state: 'available', minutes: 493, workdays: 2484, lastSix: [{ month: '2026-06', minutes: 494 }, { month: '2026-07', minutes: 492 }, { month: '2026-08', minutes: 490 }, { month: '2026-09', minutes: 492 }, { month: '2026-10', minutes: 496 }, { month: '2026-11', minutes: 496 }] }, activeNow: { state: 'available', total: 20, working: 12, inMeeting: 2, onBreakOrCall: 4, idle: 2 }, autoClosed: { state: 'available', workdays: 78, share: { value: 3.0, numerator: 78, denominator: 2568 }, hours: 925 }, keptApartForReview: { state: 'available', workdays: 6, hours: 100.5 }, needsReviewNow: { state: 'available', total: 4, openFromEarlierDay: 2, over16Hours: 2, endBeforeStart: 0 }, notRecorded: [{ key: 'idleMinutes', label: 'Idle time', state: 'unavailable', reason: 'Only the live Idle state exists; idle minutes are not stored.' }, { key: 'workFromHome', label: 'Work from home', state: 'unavailable', reason: 'Not recorded anywhere in Apex.' }, { key: 'autoCloseConfirmation', label: 'Confirming an auto-closed workday', state: 'unavailable', reason: 'There is no confirm step.' }] };

const charts: WorkdayOverviewCharts = {
  hoursByMonth: [
    { month: '2026-06', hours: 551.5, autoClosedHours: 128.3, reviewHours: null, partial: false },
    { month: '2026-07', hours: 4179.9, autoClosedHours: 151.9, reviewHours: null, partial: false },
    { month: '2026-08', hours: 3802.4, autoClosedHours: 142.4, reviewHours: null, partial: false },
    { month: '2026-09', hours: 4028.7, autoClosedHours: 157.8, reviewHours: 33.5, partial: false },
    { month: '2026-10', hours: 3993.2, autoClosedHours: 202, reviewHours: 33.5, partial: false },
    { month: '2026-11', hours: 3858.4, autoClosedHours: 142.6, reviewHours: 33.5, partial: true },
  ],
  timeSplit: [
    { month: '2026-06', workOutsideMeetings: 504, meetings: 47.5, breaksAndCalls: 63.4, partial: false },
    { month: '2026-07', workOutsideMeetings: 3845.3, meetings: 334.6, breaksAndCalls: 484.2, partial: false },
    { month: '2026-08', workOutsideMeetings: 3457.6, meetings: 344.8, breaksAndCalls: 454.2, partial: false },
    { month: '2026-09', workOutsideMeetings: 3672.2, meetings: 356.5, breaksAndCalls: 474.4, partial: false },
    { month: '2026-10', workOutsideMeetings: 3669.4, meetings: 323.8, breaksAndCalls: 465, partial: false },
    { month: '2026-11', workOutsideMeetings: 3524.4, meetings: 333.9, breaksAndCalls: 435.7, partial: true },
  ],
  hoursByDepartment: [
    { department: 'QC Team', hours: 6821.9, people: 8, workdays: 831, averageWorkdayMinutes: 493 },
    { department: 'Retail Business', hours: 7674.5, people: 9, workdays: 935, averageWorkdayMinutes: 492 },
    { department: 'Social Media Marketing', hours: 5917.6, people: 7, workdays: 718, averageWorkdayMinutes: 495 },
  ],
  averageByWeekday: [
    { weekday: 'Mon', workdays: 1, averageMinutes: 498 },
    { weekday: 'Tue', workdays: 1, averageMinutes: 504 },
    { weekday: 'Wed', workdays: 1, averageMinutes: 492 },
    { weekday: 'Thu', workdays: 1, averageMinutes: 498 },
    { weekday: 'Fri', workdays: 1, averageMinutes: 486 },
    { weekday: 'Sat', workdays: 1, averageMinutes: 312 },
    { weekday: 'Sun', workdays: 0, averageMinutes: null },
  ],
  endedByMonth: [
    { month: '2026-06', endedByPerson: 67, autoClosed: 11, needsReview: 0, stillOpenToday: 0, partial: false },
    { month: '2026-07', endedByPerson: 510, autoClosed: 13, needsReview: 0, stillOpenToday: 0, partial: false },
    { month: '2026-08', endedByPerson: 466, autoClosed: 12, needsReview: 0, stillOpenToday: 0, partial: false },
    { month: '2026-09', endedByPerson: 491, autoClosed: 13, needsReview: 2, stillOpenToday: 0, partial: false },
    { month: '2026-10', endedByPerson: 483, autoClosed: 17, needsReview: 2, stillOpenToday: 0, partial: false },
    { month: '2026-11', endedByPerson: 447, autoClosed: 12, needsReview: 2, stillOpenToday: 20, partial: true },
  ],
  startTimes: [
    { bucket: '8:30', workdays: 51 },
    { bucket: '9:00', workdays: 282 },
    { bucket: '9:30', workdays: 873 },
    { bucket: '10:00', workdays: 796 },
    { bucket: '10:30', workdays: 360 },
    { bucket: '11:00', workdays: 154 },
    { bucket: 'Later', workdays: 51 },
  ],
};

const needsReview: NeedsReviewRow[] = [
  { kind: 'over16Hours', userId: 'u-04', person: 'Divya P.', department: 'QC Team', isTeamLead: false, day: '2026-11-27', startedAt: '2026-11-27T03:30:00.000Z', endedAt: null, minutes: 1000 },
  { kind: 'openFromEarlierDay', userId: 'u-07', person: 'Imran Q.', department: 'QC Team', isTeamLead: false, day: '2026-11-28', startedAt: '2026-11-28T04:11:00.000Z', endedAt: null, minutes: 0 },
  { kind: 'openFromEarlierDay', userId: 'u-14', person: 'Harish J.', department: 'Retail Business', isTeamLead: false, day: '2026-11-27', startedAt: '2026-11-27T04:32:00.000Z', endedAt: null, minutes: 0 },
  { kind: 'over16Hours', userId: 'u-18', person: 'Tara S.', department: 'Social Media Marketing', isTeamLead: true, day: '2026-11-26', startedAt: '2026-11-26T03:30:00.000Z', endedAt: null, minutes: 1025 },
];

const autoClosed: AutoClosedPage = {
  rows: [
    { userId: 'u-02', person: 'Amit B.', department: 'QC Team', isTeamLead: false, day: '2026-11-27', how: 'midnightClose', closedAt: null, minutes: 859 },
    { userId: 'u-12', person: 'Faisal K.', department: 'Retail Business', isTeamLead: false, day: '2026-11-27', how: 'midnightClose', closedAt: null, minutes: 834 },
    { userId: 'u-13', person: 'Geeta N.', department: 'Retail Business', isTeamLead: false, day: '2026-11-26', how: 'inactivityLogout', closedAt: null, minutes: 560 },
    { userId: 'u-18', person: 'Tara S.', department: 'Social Media Marketing', isTeamLead: true, day: '2026-11-26', how: 'midnightClose', closedAt: null, minutes: 860 },
    { userId: 'u-19', person: 'Anjali R.', department: 'Social Media Marketing', isTeamLead: false, day: '2026-11-25', how: 'inactivityLogout', closedAt: null, minutes: 467 },
    { userId: 'u-04', person: 'Divya P.', department: 'QC Team', isTeamLead: false, day: '2026-11-25', how: 'inactivityLogout', closedAt: null, minutes: 566 },
    { userId: 'u-24', person: 'Pallavi H.', department: 'Social Media Marketing', isTeamLead: false, day: '2026-11-25', how: 'midnightClose', closedAt: null, minutes: 854 },
    { userId: 'u-10', person: 'Aakash T.', department: 'Retail Business', isTeamLead: false, day: '2026-11-24', how: 'inactivityLogout', closedAt: null, minutes: 552 },
    { userId: 'u-18', person: 'Tara S.', department: 'Social Media Marketing', isTeamLead: true, day: '2026-11-20', how: 'inactivityLogout', closedAt: null, minutes: 482 },
    { userId: 'u-04', person: 'Divya P.', department: 'QC Team', isTeamLead: false, day: '2026-11-19', how: 'midnightClose', closedAt: null, minutes: 893 },
    { userId: 'u-04', person: 'Divya P.', department: 'QC Team', isTeamLead: false, day: '2026-11-13', how: 'midnightClose', closedAt: null, minutes: 886 },
    { userId: 'u-04', person: 'Divya P.', department: 'QC Team', isTeamLead: false, day: '2026-11-07', how: 'inactivityLogout', closedAt: null, minutes: 485 },
  ],
  page: 1,
  pageSize: 25,
  pages: 1,
  total: 12,
};

const personRows: WorkdayPersonRow[] = [
  { userId: 'u-10', name: 'Aakash T.', department: 'Retail Business', isTeamLead: false, workdays: 108, hours: 858.1, averageWorkdayMinutes: 490, meetingHours: 71.1, breakHours: 102.1, autoClosed: 3, now: 'ON_CALL', reasons: ['3 auto-closed'] },
  { userId: 'u-02', name: 'Amit B.', department: 'QC Team', isTeamLead: false, workdays: 107, hours: 875.4, averageWorkdayMinutes: 496, meetingHours: 86.2, breakHours: 105.9, autoClosed: 1, now: 'WORKING', reasons: [] },
  { userId: 'u-19', name: 'Anjali R.', department: 'Social Media Marketing', isTeamLead: false, workdays: 108, hours: 825.4, averageWorkdayMinutes: 486, meetingHours: 71.8, breakHours: 99.7, autoClosed: 6, now: 'IDLE', reasons: ['6 auto-closed'] },
  { userId: 'u-11', name: 'Bina D.', department: 'Retail Business', isTeamLead: false, workdays: 106, hours: 764.9, averageWorkdayMinutes: 488, meetingHours: 70.5, breakHours: 91.9, autoClosed: 12, now: 'IN_MEETING', reasons: ['12 auto-closed'] },
  { userId: 'u-03', name: 'Chetan R.', department: 'QC Team', isTeamLead: false, workdays: 108, hours: 864.1, averageWorkdayMinutes: 489, meetingHours: 78.2, breakHours: 110.9, autoClosed: 2, now: 'LOGGED_OUT', reasons: [] },
  { userId: 'u-20', name: 'Dhruv M.', department: 'Social Media Marketing', isTeamLead: false, workdays: 106, hours: 844.9, averageWorkdayMinutes: 492, meetingHours: 58.1, breakHours: 105, autoClosed: 3, now: 'WORKING', reasons: ['3 auto-closed'] },
  { userId: 'u-04', name: 'Divya P.', department: 'QC Team', isTeamLead: false, workdays: 108, hours: 783.4, averageWorkdayMinutes: 490, meetingHours: 78.2, breakHours: 84.7, autoClosed: 9, now: 'WORKING', reasons: ['9 auto-closed', 'over 16 hours'] },
  { userId: 'u-21', name: 'Esha B.', department: 'Social Media Marketing', isTeamLead: false, workdays: 107, hours: 874.2, averageWorkdayMinutes: 500, meetingHours: 55.4, breakHours: 96.7, autoClosed: 2, now: 'ON_BREAK', reasons: [] },
  { userId: 'u-12', name: 'Faisal K.', department: 'Retail Business', isTeamLead: false, workdays: 107, hours: 864.4, averageWorkdayMinutes: 504, meetingHours: 66, breakHours: 97.6, autoClosed: 4, now: 'NO_WORKDAY_TODAY', reasons: ['4 auto-closed'] },
  { userId: 'u-13', name: 'Geeta N.', department: 'Retail Business', isTeamLead: false, workdays: 106, hours: 832.2, averageWorkdayMinutes: 480, meetingHours: 72.4, breakHours: 91.1, autoClosed: 2, now: 'WORKING', reasons: [] },
  { userId: 'u-05', name: 'Gopal S.', department: 'QC Team', isTeamLead: false, workdays: 107, hours: 872.6, averageWorkdayMinutes: 499, meetingHours: 78.9, breakHours: 100.2, autoClosed: 2, now: 'WORKING', reasons: [] },
  { userId: 'u-14', name: 'Harish J.', department: 'Retail Business', isTeamLead: false, workdays: 104, hours: 844.4, averageWorkdayMinutes: 492, meetingHours: 68.2, breakHours: 100.8, autoClosed: 1, now: 'WORKING', reasons: ['workday still open'] },
  { userId: 'u-06', name: 'Hema V.', department: 'QC Team', isTeamLead: false, workdays: 108, hours: 881.2, averageWorkdayMinutes: 494, meetingHours: 60.6, breakHours: 97.4, autoClosed: 1, now: 'WORKING', reasons: [] },
  { userId: 'u-07', name: 'Imran Q.', department: 'QC Team', isTeamLead: false, workdays: 106, hours: 853.7, averageWorkdayMinutes: 493, meetingHours: 62.7, breakHours: 102.8, autoClosed: 2, now: 'IDLE', reasons: ['workday still open'] },
  { userId: 'u-08', name: 'Jaya L.', department: 'QC Team', isTeamLead: false, workdays: 105, hours: 844.1, averageWorkdayMinutes: 492, meetingHours: 75.7, breakHours: 97.6, autoClosed: 2, now: 'WORKING', reasons: [] },
  { userId: 'u-15', name: 'Kriti A.', department: 'Retail Business', isTeamLead: false, workdays: 108, hours: 895.3, averageWorkdayMinutes: 507, meetingHours: 81.4, breakHours: 103.5, autoClosed: 2, now: 'LOGGED_OUT', reasons: [] },
  { userId: 'u-22', name: 'Kunal P.', department: 'Social Media Marketing', isTeamLead: false, workdays: 105, hours: 829.2, averageWorkdayMinutes: 488, meetingHours: 71.4, breakHours: 101.3, autoClosed: 3, now: 'ON_CALL', reasons: ['3 auto-closed'] },
  { userId: 'u-16', name: 'Lalit G.', department: 'Retail Business', isTeamLead: false, workdays: 105, hours: 839.8, averageWorkdayMinutes: 484, meetingHours: 75.4, breakHours: 89.2, autoClosed: 1, now: 'WORKING', reasons: [] },
  { userId: 'u-17', name: 'Mansi C.', department: 'Retail Business', isTeamLead: false, workdays: 109, hours: 876.8, averageWorkdayMinutes: 492, meetingHours: 81.7, breakHours: 108.5, autoClosed: 2, now: 'WORKING', reasons: [] },
  { userId: 'u-23', name: 'Neel V.', department: 'Social Media Marketing', isTeamLead: false, workdays: 106, hours: 850.5, averageWorkdayMinutes: 491, meetingHours: 84.3, breakHours: 103.2, autoClosed: 2, now: 'IN_MEETING', reasons: [] },
  { userId: 'u-01', name: 'Nisha K.', department: 'QC Team', isTeamLead: true, workdays: 105, hours: 847.4, averageWorkdayMinutes: 489, meetingHours: 74.7, breakHours: 100.7, autoClosed: 1, now: 'WORKING', reasons: [] },
  { userId: 'u-24', name: 'Pallavi H.', department: 'Social Media Marketing', isTeamLead: false, workdays: 108, hours: 882.3, averageWorkdayMinutes: 499, meetingHours: 79.3, breakHours: 88.3, autoClosed: 2, now: 'NO_WORKDAY_TODAY', reasons: [] },
  { userId: 'u-09', name: 'Rohan M.', department: 'Retail Business', isTeamLead: true, workdays: 109, hours: 898.6, averageWorkdayMinutes: 495, meetingHours: 71.2, breakHours: 105.9, autoClosed: 0, now: 'ON_BREAK', reasons: [] },
  { userId: 'u-18', name: 'Tara S.', department: 'Social Media Marketing', isTeamLead: true, workdays: 112, hours: 810.9, averageWorkdayMinutes: 507, meetingHours: 67.3, breakHours: 92, autoClosed: 13, now: 'WORKING', reasons: ['13 auto-closed', 'over 16 hours'] },
];

const totals: { everyone: WorkdayPeopleTotals; needsAttention: WorkdayPeopleTotals } = {
  everyone: { people: 24, workdays: 2568, hours: 20414, averageWorkdayMinutes: 493, meetingHours: 1741.1, breakHours: 2376.9, autoClosed: 78 },
  needsAttention: { people: 10, workdays: 1070, hours: 8279.6, averageWorkdayMinutes: 493, meetingHours: 685.4, breakHours: 977.8, autoClosed: 56 },
};

const filters: WorkdayFilters = { from: '2026-04', to: '2026-11', departmentId: null, q: null };
const options: WorkdayOptions = {
  departments: DEPARTMENTS.map((name, i) => ({ id: `dept-${i + 1}`, name })),
  firstMonth: '2026-06',
  currentMonth: '2026-11',
  financialYearStart: '2026-04',
};

function frame(view: WorkdayServerView, data: WorkdayViewData): WorkdayView {
  return {
    page: 'workday',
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

export const WORKDAY_DESIGN_FIXTURE: Record<WorkdayServerView, WorkdayView> = {
  overview: frame('overview', { view: 'overview', kpis, charts }),
  attention: frame('attention', { view: 'attention', kpis, needsReview, autoClosed }),
  people: frame('people', { view: 'people', kpis, rows: personRows, totals }),
};
