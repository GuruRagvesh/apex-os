// DEV ONLY: Team -> Today fed with the sample data of the owner's design
// (docs/design/team/team.html: QC Team picked, as a manager sees it, on Mon 30 Nov 2026 at 3:40 pm),
// shaped like GET /team-analytics/today, for the pixel-diff. Made-up names, as in the design.
// Built by re-running the design's own sample code; never used outside the fixture route.
import type { TeamTodayView } from '../work-api';

export const TEAM_DESIGN_FIXTURE: TeamTodayView = {
  page: 'team',
  view: 'today',
  scope: { kind: 'TEAM', description: 'Your team', peopleInScope: 8 },
  timeZone: 'Asia/Kolkata',
  snapshotAt: '2026-11-30T10:10:00.000Z',
  definitionsVersion: 'fixture',
  state: 'ready',
  data: {
    view: 'today',
    date: '2026-11-30',
    attendanceOn: true,
    kpis: {
      members: {
        total: 8,
        departments: 1,
        department: 'QC Team'
      },
      inToday: {
        present: 7,
        late: 1,
        expected: 8
      },
      onLeave: {
        total: 0,
        names: []
      },
      activeWorkdays: {
        total: 7,
        working: 7,
        inMeeting: 0,
        onBreakOrCall: 0,
        idle: 0
      },
      overdue: {
        total: 9,
        people: 3
      },
      reviewOverTwoDays: {
        total: 1,
        oldestDays: 4
      },
      myTicketDecisions: null,
      myOtherApprovals: null
    },
    rows: [
      {
        userId: 'u-1',
        name: 'Amit B.',
        department: 'QC Team',
        isTeamLead: false,
        attendance: 'in',
        firstIn: '09:12',
        workdayNow: 'WORKING',
        open: 5,
        overdue: 4,
        waitingForReview: 3,
        reviewOverTwoDays: 0,
        nextLeave: {
          from: '2026-12-03',
          to: '2026-12-04'
        },
        reasons: [
          'overdue'
        ]
      },
      {
        userId: 'u-2',
        name: 'Chetan R.',
        department: 'QC Team',
        isTeamLead: false,
        attendance: 'in',
        firstIn: '09:19',
        workdayNow: 'WORKING',
        open: 7,
        overdue: 0,
        waitingForReview: 0,
        reviewOverTwoDays: 0,
        nextLeave: null,
        reasons: []
      },
      {
        userId: 'u-3',
        name: 'Divya P.',
        department: 'QC Team',
        isTeamLead: false,
        attendance: 'lt',
        firstIn: '10:53',
        workdayNow: 'WORKING',
        open: 6,
        overdue: 0,
        waitingForReview: 0,
        reviewOverTwoDays: 0,
        nextLeave: null,
        reasons: []
      },
      {
        userId: 'u-4',
        name: 'Gopal S.',
        department: 'QC Team',
        isTeamLead: false,
        attendance: 'in',
        firstIn: '09:33',
        workdayNow: 'WORKING',
        open: 7,
        overdue: 3,
        waitingForReview: 1,
        reviewOverTwoDays: 0,
        nextLeave: null,
        reasons: [
          'overdue'
        ]
      },
      {
        userId: 'u-5',
        name: 'Hema V.',
        department: 'QC Team',
        isTeamLead: false,
        attendance: 'chk',
        firstIn: null,
        workdayNow: null,
        open: 6,
        overdue: 0,
        waitingForReview: 0,
        reviewOverTwoDays: 0,
        nextLeave: null,
        reasons: [
          'notInYet'
        ]
      },
      {
        userId: 'u-6',
        name: 'Imran Q.',
        department: 'QC Team',
        isTeamLead: false,
        attendance: 'in',
        firstIn: '09:47',
        workdayNow: 'WORKING',
        open: 7,
        overdue: 0,
        waitingForReview: 4,
        reviewOverTwoDays: 1,
        nextLeave: null,
        reasons: [
          'reviewOverTwoDays'
        ]
      },
      {
        userId: 'u-7',
        name: 'Jaya L.',
        department: 'QC Team',
        isTeamLead: false,
        attendance: 'in',
        firstIn: '09:10',
        workdayNow: 'WORKING',
        open: 5,
        overdue: 2,
        waitingForReview: 2,
        reviewOverTwoDays: 0,
        nextLeave: {
          from: '2026-12-03',
          to: '2026-12-04'
        },
        reasons: []
      },
      {
        userId: 'u-0',
        name: 'Nisha K.',
        department: 'QC Team',
        isTeamLead: true,
        attendance: 'in',
        firstIn: '09:05',
        workdayNow: 'WORKING',
        open: 2,
        overdue: 0,
        waitingForReview: 0,
        reviewOverTwoDays: 0,
        nextLeave: null,
        reasons: []
      }
    ],
    attention: [
      {
        kind: 'overdue',
        ticketId: 't-T-4134',
        number: 'T-4134',
        title: 'QC batch',
        person: 'Amit B.',
        isTeamLead: false,
        days: 12,
        reviewer: null
      },
      {
        kind: 'overdue',
        ticketId: 't-T-4127',
        number: 'T-4127',
        title: 'Weekly report',
        person: 'Amit B.',
        isTeamLead: false,
        days: 9,
        reviewer: null
      },
      {
        kind: 'overdue',
        ticketId: 't-T-4166',
        number: 'T-4166',
        title: 'Reel edit',
        person: 'Gopal S.',
        isTeamLead: false,
        days: 8,
        reviewer: null
      },
      {
        kind: 'overdue',
        ticketId: 't-T-4198',
        number: 'T-4198',
        title: 'QC batch',
        person: 'Jaya L.',
        isTeamLead: false,
        days: 8,
        reviewer: null
      },
      {
        kind: 'overdue',
        ticketId: 't-T-4120',
        number: 'T-4120',
        title: 'Reel edit',
        person: 'Amit B.',
        isTeamLead: false,
        days: 6,
        reviewer: null
      },
      {
        kind: 'overdue',
        ticketId: 't-T-4159',
        number: 'T-4159',
        title: 'Update prices',
        person: 'Gopal S.',
        isTeamLead: false,
        days: 5,
        reviewer: null
      },
      {
        kind: 'overdue',
        ticketId: 't-T-4191',
        number: 'T-4191',
        title: 'Weekly report',
        person: 'Jaya L.',
        isTeamLead: false,
        days: 5,
        reviewer: null
      },
      {
        kind: 'review',
        ticketId: 't-T-3966',
        number: 'T-3966',
        title: 'Check uploads',
        person: 'Imran Q.',
        isTeamLead: false,
        days: 4,
        reviewer: 'Nisha K.'
      },
      {
        kind: 'overdue',
        ticketId: 't-T-4113',
        number: 'T-4113',
        title: 'Update prices',
        person: 'Amit B.',
        isTeamLead: false,
        days: 3,
        reviewer: null
      },
      {
        kind: 'overdue',
        ticketId: 't-T-4152',
        number: 'T-4152',
        title: 'QC batch',
        person: 'Gopal S.',
        isTeamLead: false,
        days: 2,
        reviewer: null
      }
    ]
  },
  kpis: [],
  charts: [],
  rows: [],
};
