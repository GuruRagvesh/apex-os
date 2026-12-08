// DEV ONLY. The sample data of the owner's design (docs/design/hr-management/hr-people.html),
// generated from the design's own arrays and shaped as the People endpoint's response.
// Used only by app/dev/hr-people-fixture to compare the page with the design.
import type { PeopleTabData } from './people-types';

export const PEOPLE_DESIGN_FIXTURE: PeopleTabData = {
  "scope": "COMPANY",
  "range": {
    "fromMonth": "2026-04",
    "toMonth": "2026-11",
    "from": "2026-04-01",
    "to": "2026-11-30",
    "until": "2026-11-30",
    "today": "2026-11-28",
    "fyStartMonth": 4,
    "earliestMonth": "2024-04"
  },
  "canExportCsv": true,
  "assumptions": {
    "attritionFlagLevel": {
      "value": 0.15,
      "toConfirm": true
    },
    "probationLengthMonths": {
      "value": 6,
      "toConfirm": true
    },
    "newJoinerMonths": 6,
    "smallGroupMin": 5
  },
  "dataGaps": [],
  "kpis": {
    "headcount": 38,
    "employmentMix": {
      "FULL_TIME": 26,
      "PROBATION": 6,
      "INTERN": 4,
      "SERVING_NOTICE": 2,
      "OTHER": 0
    },
    "genderMix": {
      "women": {
        "count": 15,
        "share": 0.39473684210526316,
        "hidden": false
      },
      "men": {
        "count": 23,
        "share": 0.6052631578947368,
        "hidden": false
      },
      "nonBinary": {
        "count": 0,
        "share": 0,
        "hidden": false
      },
      "preferNotToSay": {
        "count": 0,
        "share": 0,
        "hidden": false
      },
      "notRecorded": {
        "count": 0,
        "share": 0,
        "hidden": false
      }
    },
    "attrition": {
      "rate": 0.20240963855421684,
      "leavers": 7,
      "averageHeadcount": 34.6,
      "fromMonth": "2025-12",
      "toMonth": "2026-11",
      "last12Months": 0.20240963855421684,
      "flagged": true
    },
    "tenure": {
      "averageYears": 1.6,
      "medianYears": 1.2,
      "longestYears": 6.1
    },
    "age": {
      "averageYears": 31,
      "known": 37,
      "notRecorded": 1,
      "largestGroup": {
        "key": "25to34",
        "label": "25–34",
        "count": 19
      }
    },
    "newJoiners": {
      "count": 9,
      "share": 0.23684210526315788
    },
    "netChange": {
      "joined": 10,
      "left": 5,
      "net": 5
    }
  },
  "upcoming": {
    "from": "2026-11-28",
    "to": "2026-12-28",
    "counts": {
      "lastWorkingDay": 1,
      "joining": 1,
      "birthday": 3,
      "anniversary": 2
    },
    "events": [
      {
        "kind": "birthday",
        "date": "2026-11-28",
        "dayLabel": "28 Nov",
        "personId": "p-ev-0",
        "name": "Asha M.",
        "department": "Corporate Training",
        "detail": "28 Nov"
      },
      {
        "kind": "joining",
        "date": "2026-12-01",
        "dayLabel": "01 Dec",
        "personId": "p-ev-1",
        "name": "Kiran V.",
        "department": "Platform",
        "detail": "Starts on probation · laptop and access"
      },
      {
        "kind": "anniversary",
        "date": "2026-12-03",
        "dayLabel": "03 Dec",
        "personId": "p-ev-2",
        "name": "Sneha L.",
        "department": "Sales Delivery",
        "detail": "2 years"
      },
      {
        "kind": "birthday",
        "date": "2026-12-10",
        "dayLabel": "10 Dec",
        "personId": "p-ev-3",
        "name": "Meena R.",
        "department": "Platform",
        "detail": "10 Dec"
      },
      {
        "kind": "lastWorkingDay",
        "date": "2026-12-15",
        "dayLabel": "15 Dec",
        "personId": "p-ev-4",
        "name": "Vikram R.",
        "department": "Platform",
        "detail": "Handover due"
      },
      {
        "kind": "birthday",
        "date": "2026-12-18",
        "dayLabel": "18 Dec",
        "personId": "p-ev-5",
        "name": "Farhan A.",
        "department": "Sales Delivery",
        "detail": "18 Dec"
      },
      {
        "kind": "anniversary",
        "date": "2026-12-22",
        "dayLabel": "22 Dec",
        "personId": "p-ev-6",
        "name": "Deepa S.",
        "department": "Corporate Training",
        "detail": "5 years · milestone"
      }
    ],
    "notAvailable": [
      {
        "key": "probationEnds",
        "label": "Probation ending",
        "reason": "Probation end dates are not stored."
      },
      {
        "key": "contractEnds",
        "label": "Internships / contracts ending",
        "reason": "Contract end dates are not stored."
      }
    ]
  },
  "makeup": {
    "byDepartment": [
      {
        "id": "d-corporate-training",
        "label": "Corporate Training",
        "total": 17,
        "split": {
          "FULL_TIME": 11,
          "PROBATION": 3,
          "INTERN": 2,
          "SERVING_NOTICE": 1,
          "OTHER": 0
        }
      },
      {
        "id": "d-sales-delivery",
        "label": "Sales Delivery",
        "total": 12,
        "split": {
          "FULL_TIME": 8,
          "PROBATION": 2,
          "INTERN": 2,
          "SERVING_NOTICE": 0,
          "OTHER": 0
        }
      },
      {
        "id": "d-platform",
        "label": "Platform",
        "total": 6,
        "split": {
          "FULL_TIME": 4,
          "PROBATION": 1,
          "INTERN": 0,
          "SERVING_NOTICE": 1,
          "OTHER": 0
        }
      },
      {
        "id": "d-leadership",
        "label": "Leadership",
        "total": 3,
        "split": {
          "FULL_TIME": 3,
          "PROBATION": 0,
          "INTERN": 0,
          "SERVING_NOTICE": 0,
          "OTHER": 0
        }
      }
    ],
    "ageGroups": {
      "averageYears": 31,
      "notRecorded": 1,
      "groups": [
        {
          "key": "under25",
          "label": "Under 25",
          "count": 8
        },
        {
          "key": "25to34",
          "label": "25–34",
          "count": 19
        },
        {
          "key": "35to44",
          "label": "35–44",
          "count": 7
        },
        {
          "key": "45plus",
          "label": "45+",
          "count": 3
        }
      ]
    },
    "genderByDepartment": [
      {
        "id": "d-corporate-training",
        "label": "Corporate Training",
        "total": 17,
        "hidden": false,
        "split": {
          "men": 10,
          "women": 7,
          "nonBinary": 0,
          "preferNotToSay": 0,
          "notRecorded": 0
        }
      },
      {
        "id": "d-sales-delivery",
        "label": "Sales Delivery",
        "total": 12,
        "hidden": false,
        "split": {
          "men": 9,
          "women": 3,
          "nonBinary": 0,
          "preferNotToSay": 0,
          "notRecorded": 0
        }
      },
      {
        "id": "d-platform",
        "label": "Platform",
        "total": 6,
        "hidden": false,
        "split": {
          "men": 3,
          "women": 3,
          "nonBinary": 0,
          "preferNotToSay": 0,
          "notRecorded": 0
        }
      },
      {
        "id": "d-leadership",
        "label": "Leadership",
        "total": 3,
        "hidden": true,
        "split": null
      }
    ],
    "tenureAgeByDepartment": {
      "rows": [
        {
          "id": "d-corporate-training",
          "label": "Corporate Training",
          "people": 17,
          "averageTenureYears": 1.9,
          "averageAgeYears": 32
        },
        {
          "id": "d-sales-delivery",
          "label": "Sales Delivery",
          "people": 12,
          "averageTenureYears": 1.3,
          "averageAgeYears": 29
        },
        {
          "id": "d-platform",
          "label": "Platform",
          "people": 6,
          "averageTenureYears": 1.4,
          "averageAgeYears": 30
        },
        {
          "id": "d-leadership",
          "label": "Leadership",
          "people": 3,
          "averageTenureYears": 3.8,
          "averageAgeYears": 41
        }
      ],
      "company": {
        "averageTenureYears": 1.6,
        "averageAgeYears": 31
      }
    }
  },
  "movement": {
    "granularity": "month",
    "buckets": [
      {
        "key": "2026-04",
        "label": "Apr",
        "joined": 2,
        "left": 1
      },
      {
        "key": "2026-05",
        "label": "May",
        "joined": 1,
        "left": 0
      },
      {
        "key": "2026-06",
        "label": "Jun",
        "joined": 0,
        "left": 0
      },
      {
        "key": "2026-07",
        "label": "Jul",
        "joined": 2,
        "left": 1
      },
      {
        "key": "2026-08",
        "label": "Aug",
        "joined": 1,
        "left": 1
      },
      {
        "key": "2026-09",
        "label": "Sep",
        "joined": 1,
        "left": 0
      },
      {
        "key": "2026-10",
        "label": "Oct",
        "joined": 0,
        "left": 0
      },
      {
        "key": "2026-11",
        "label": "Nov",
        "joined": 3,
        "left": 2
      }
    ],
    "byDepartment": [
      {
        "id": "d-corporate-training",
        "label": "Corporate Training",
        "joined": 4,
        "left": 2
      },
      {
        "id": "d-sales-delivery",
        "label": "Sales Delivery",
        "joined": 3,
        "left": 2
      },
      {
        "id": "d-platform",
        "label": "Platform",
        "joined": 3,
        "left": 1
      },
      {
        "id": "d-leadership",
        "label": "Leadership",
        "joined": 0,
        "left": 0
      }
    ],
    "heatmap": {
      "years": [
        {
          "label": "FY 2024–25",
          "months": [
            {
              "month": "2024-04",
              "left": 0
            },
            {
              "month": "2024-05",
              "left": 1
            },
            {
              "month": "2024-06",
              "left": 0
            },
            {
              "month": "2024-07",
              "left": 0
            },
            {
              "month": "2024-08",
              "left": 1
            },
            {
              "month": "2024-09",
              "left": 0
            },
            {
              "month": "2024-10",
              "left": 0
            },
            {
              "month": "2024-11",
              "left": 1
            },
            {
              "month": "2024-12",
              "left": 0
            },
            {
              "month": "2025-01",
              "left": 0
            },
            {
              "month": "2025-02",
              "left": 2
            },
            {
              "month": "2025-03",
              "left": 0
            }
          ],
          "left": 5,
          "attrition": 0.17964071856287425
        },
        {
          "label": "FY 2025–26",
          "months": [
            {
              "month": "2025-04",
              "left": 1
            },
            {
              "month": "2025-05",
              "left": 0
            },
            {
              "month": "2025-06",
              "left": 1
            },
            {
              "month": "2025-07",
              "left": 0
            },
            {
              "month": "2025-08",
              "left": 0
            },
            {
              "month": "2025-09",
              "left": 2
            },
            {
              "month": "2025-10",
              "left": 0
            },
            {
              "month": "2025-11",
              "left": 0
            },
            {
              "month": "2025-12",
              "left": 1
            },
            {
              "month": "2026-01",
              "left": 0
            },
            {
              "month": "2026-02",
              "left": 0
            },
            {
              "month": "2026-03",
              "left": 1
            }
          ],
          "left": 6,
          "attrition": 0.18922470433639949
        },
        {
          "label": "FY 2026–27",
          "months": [
            {
              "month": "2026-04",
              "left": 1
            },
            {
              "month": "2026-05",
              "left": 0
            },
            {
              "month": "2026-06",
              "left": 0
            },
            {
              "month": "2026-07",
              "left": 1
            },
            {
              "month": "2026-08",
              "left": 1
            },
            {
              "month": "2026-09",
              "left": 0
            },
            {
              "month": "2026-10",
              "left": 0
            },
            {
              "month": "2026-11",
              "left": 2
            },
            {
              "month": "2026-12",
              "left": null
            },
            {
              "month": "2027-01",
              "left": null
            },
            {
              "month": "2027-02",
              "left": null
            },
            {
              "month": "2027-03",
              "left": null
            }
          ],
          "left": 5,
          "attrition": 0.14010507880910683
        }
      ]
    }
  },
  "list": {
    "moving": {
      "total": 7,
      "rows": [
        {
          "id": "p-0-AshaM",
          "name": "Asha M.",
          "department": "Corporate Training",
          "type": "Probation",
          "joined": "2026-11-03",
          "lastDay": null,
          "status": "Joined",
          "tenure": "4 weeks"
        },
        {
          "id": "p-1-RaviK",
          "name": "Ravi K.",
          "department": "Sales Delivery",
          "type": "Full time",
          "joined": "2026-11-10",
          "lastDay": null,
          "status": "Joined",
          "tenure": "3 weeks"
        },
        {
          "id": "p-2-NehaP",
          "name": "Neha P.",
          "department": "Platform",
          "type": "Full time",
          "joined": "2026-11-17",
          "lastDay": null,
          "status": "Rejoined",
          "tenure": "2 weeks"
        },
        {
          "id": "p-3-KaranS",
          "name": "Karan S.",
          "department": "Sales Delivery",
          "type": "Full time",
          "joined": "2024-01-05",
          "lastDay": "2026-11-14",
          "status": "Left",
          "tenure": "2.9 years"
        },
        {
          "id": "p-4-MeeraJ",
          "name": "Meera J.",
          "department": "Corporate Training",
          "type": "Intern",
          "joined": "2026-06-12",
          "lastDay": "2026-11-28",
          "status": "Left",
          "tenure": "5 months"
        },
        {
          "id": "p-5-VikramR",
          "name": "Vikram R.",
          "department": "Platform",
          "type": "Full time",
          "joined": "2023-02-20",
          "lastDay": "2026-12-15",
          "status": "Serving notice",
          "tenure": "3.8 years"
        },
        {
          "id": "p-6-RohitT",
          "name": "Rohit T.",
          "department": "Corporate Training",
          "type": "Full time",
          "joined": "2022-08-08",
          "lastDay": "2027-01-09",
          "status": "Serving notice",
          "tenure": "4.3 years"
        }
      ]
    },
    "everyone": {
      "total": 38,
      "rows": [
        {
          "id": "p-0-ArjunN",
          "name": "Arjun N.",
          "department": "Corporate Training",
          "type": "Probation",
          "joined": "2026-06-08",
          "lastDay": null,
          "status": "Active",
          "tenure": "5 months"
        },
        {
          "id": "p-1-DeepaS",
          "name": "Deepa S.",
          "department": "Corporate Training",
          "type": "Full time",
          "joined": "2021-12-22",
          "lastDay": null,
          "status": "Active",
          "tenure": "4.9 years"
        },
        {
          "id": "p-2-FarhanA",
          "name": "Farhan A.",
          "department": "Sales Delivery",
          "type": "Full time",
          "joined": "2024-03-14",
          "lastDay": null,
          "status": "Active",
          "tenure": "2.7 years"
        },
        {
          "id": "p-3-KiranV",
          "name": "Kiran V.",
          "department": "Platform",
          "type": "Probation",
          "joined": "2026-12-01",
          "lastDay": null,
          "status": "Joining soon",
          "tenure": "—"
        },
        {
          "id": "p-4-MeenaR",
          "name": "Meena R.",
          "department": "Platform",
          "type": "Full time",
          "joined": "2023-09-02",
          "lastDay": null,
          "status": "Active",
          "tenure": "3.2 years"
        },
        {
          "id": "p-5-PoojaD",
          "name": "Pooja D.",
          "department": "Sales Delivery",
          "type": "Intern",
          "joined": "2026-10-01",
          "lastDay": null,
          "status": "Active",
          "tenure": "2 months"
        },
        {
          "id": "p-6-SnehaL",
          "name": "Sneha L.",
          "department": "Sales Delivery",
          "type": "Full time",
          "joined": "2024-12-03",
          "lastDay": null,
          "status": "Active",
          "tenure": "2.0 years"
        }
      ]
    }
  },
  "filters": {
    "departments": [
      {
        "id": "d-corporate-training",
        "label": "Corporate Training"
      },
      {
        "id": "d-sales-delivery",
        "label": "Sales Delivery"
      },
      {
        "id": "d-platform",
        "label": "Platform"
      },
      {
        "id": "d-leadership",
        "label": "Leadership"
      }
    ],
    "types": [
      {
        "key": "FULL_TIME",
        "label": "Full time"
      },
      {
        "key": "PROBATION",
        "label": "Probation"
      },
      {
        "key": "INTERN",
        "label": "Intern"
      },
      {
        "key": "SERVING_NOTICE",
        "label": "Serving notice"
      }
    ]
  },
  "generatedAt": "2026-11-28T06:00:00.000Z"
};
