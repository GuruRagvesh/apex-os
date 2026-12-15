// DEV ONLY: Team -> Approvals fed with the sample data of the owner’s design
// (docs/design/team/team.html, Approvals view, QC Team as a manager sees it), shaped like
// GET /team-analytics/approvals, for the pixel-diff. Made-up names, as in the design.
// Built by re-running the design’s own sample code; never used outside the fixture route.
// The design shows no "who else can decide" line, so no row here is shared.
import type { HrAccess } from '@/components/hr-management/hr-api';
import type { TeamApprovalsView } from '../work-api';

export const TEAM_APPROVALS_DESIGN_FIXTURE: TeamApprovalsView = {
  "page": "team",
  "view": "approvals",
  "scope": {
    "kind": "TEAM",
    "description": "Your team",
    "peopleInScope": 8
  },
  "timeZone": "Asia/Kolkata",
  "snapshotAt": "2026-11-30T10:10:00.000Z",
  "definitionsVersion": "fixture",
  "state": "ready",
  "kpis": [],
  "charts": [],
  "rows": [],
  "data": {
    "view": "approvals",
    "counts": {
      "review": 4,
      "signoff": 1,
      "leave": 3,
      "correction": 1,
      "asset": 1
    },
    "off": [],
    "rows": [
      {
        "kind": "review",
        "id": "fx-tk-1",
        "ticketId": "fx-ticket-T-4263",
        "number": "T-4263",
        "title": "Stock update",
        "leave": null,
        "correction": null,
        "personId": null,
        "person": "Jaya L.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 4
      },
      {
        "kind": "asset",
        "id": "fx-as-2",
        "ticketId": "fx-ticket-asset",
        "number": null,
        "title": "Replacement · laptop charger",
        "leave": null,
        "correction": null,
        "personId": null,
        "person": "Gopal S.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 3
      },
      {
        "kind": "review",
        "id": "fx-tk-3",
        "ticketId": "fx-ticket-T-4254",
        "number": "T-4254",
        "title": "QC summary",
        "leave": null,
        "correction": null,
        "personId": null,
        "person": "Imran Q.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 3
      },
      {
        "kind": "review",
        "id": "fx-tk-4",
        "ticketId": "fx-ticket-T-4209",
        "number": "T-4209",
        "title": "Stock update",
        "leave": null,
        "correction": null,
        "personId": null,
        "person": "Amit B.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 2
      },
      {
        "kind": "leave",
        "id": "fx-lv-5",
        "ticketId": null,
        "number": null,
        "title": null,
        "leave": {
          "from": "2026-12-03",
          "to": "2026-12-04",
          "days": 2,
          "halfDay": false,
          "stage": "MANAGER_REVIEW"
        },
        "correction": null,
        "personId": null,
        "person": "Amit B.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 2
      },
      {
        "kind": "leave",
        "id": "fx-lv-6",
        "ticketId": null,
        "number": null,
        "title": null,
        "leave": {
          "from": "2026-12-03",
          "to": "2026-12-04",
          "days": 2,
          "halfDay": false,
          "stage": "MANAGER_REVIEW"
        },
        "correction": null,
        "personId": null,
        "person": "Jaya L.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 2
      },
      {
        "kind": "signoff",
        "id": "fx-so-7",
        "ticketId": "fx-ticket-T-4406",
        "number": "T-4406",
        "title": null,
        "leave": null,
        "correction": null,
        "personId": null,
        "person": "Chetan R.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 1
      },
      {
        "kind": "review",
        "id": "fx-tk-8",
        "ticketId": "fx-ticket-T-4236",
        "number": "T-4236",
        "title": "Stock update",
        "leave": null,
        "correction": null,
        "personId": null,
        "person": "Gopal S.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 1
      },
      {
        "kind": "correction",
        "id": "fx-co-9",
        "ticketId": null,
        "number": null,
        "title": null,
        "leave": null,
        "correction": {
          "date": "2026-11-27",
          "type": "MISSING_PUNCH_OUT"
        },
        "personId": null,
        "person": "Imran Q.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 1
      },
      {
        "kind": "leave",
        "id": "fx-lv-10",
        "ticketId": null,
        "number": null,
        "title": null,
        "leave": {
          "from": "2026-12-09",
          "to": "2026-12-09",
          "days": 1,
          "halfDay": false,
          "stage": "MANAGER_REVIEW"
        },
        "correction": null,
        "personId": null,
        "person": "Jaya L.",
        "department": "QC Team",
        "shared": null,
        "since": null,
        "waitingDays": 0
      }
    ]
  }
};

/** HR Management on with its Attendance tab, and My assets on: the switches the design’s links assume. */
export const TEAM_FIXTURE_HR_ACCESS: HrAccess = {
  visible: true,
  scope: 'TEAM',
  tabs: { people: true, attendance: true, assets: true },
  selfService: { myAssets: true },
  retireOldPages: true,
  retireInventory: true,
} as HrAccess;
