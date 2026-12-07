// DEV ONLY. The Attendance tab fed with the design's own sample data
// (generated from docs/design/hr-management/hr-attendance.html), to compare the
// page with the design. Work-from-home rows and the transfer/test-entry parts
// are left out, as the owner decided. Names are the design's invented names.
import type { AttendanceFixture } from './attendance-tab';

export const ATTENDANCE_DESIGN_FIXTURE = {
 "analytics": {
  "scope": "COMPANY",
  "range": {
   "fromMonth": "2026-04",
   "toMonth": "2026-11",
   "from": "2026-04-01",
   "until": "2026-11-30",
   "today": "2026-11-30",
   "fyStartMonth": 4
  },
  "processed": true,
  "matched": true,
  "assumptions": {
   "targetPct": {
    "value": 90,
    "toConfirm": true
   },
   "waitingAlertDays": 3,
   "lateDaysFlag": 5,
   "smallGroupMin": 5
  },
  "kpis": {
   "total": {
    "people": 38,
    "expected": 7296,

    "eligible": 7296,
    "inDays": 6556,
    "halfDays": 124,
    "noShow": 173,
    "paidLeave": 265,
    "unpaidLeave": 67,
    "unsettledLeave": 0,
    "late": 543,
    "shortDays": 930,
    "closedDays": 6556,
    "workedMinutes": 3178296,
    "missingIn": 120,
    "missingOut": 111,
    "corrections": 208,
    "toCheck": 111
   },
   "peopleLate5": 4,
   "peopleWithNoShow": 38,
   "noShowSpark": [
    3.070175438596491,
    2.2105263157894735,
    1.644736842105263,
    1.644736842105263,
    3.578947368421052,
    2.0334928229665072
   ],
   "decisions": {
    "waiting": 8,
    "waitingOverAlert": 6,
    "oldestDays": 64,
    "avgDaysToDecide": 1.4,
    "byKind": {
     "corrections": 6,
     "leave": 2
    }
   },
   "ready": {
    "month": "2026-11",
    "monthLabel": "November 2026",
    "expected": 836,

    "eligible": 836,
    "toCheck": 13,
    "share": 98.44497607655502
   }
  },
  "trend": {
   "granularity": "month",
   "buckets": [
    {
     "key": "b0",
     "label": "Apr ’26",
     "provisional": false,
     "agg": {
      "people": 0,
      "expected": 912,

      "eligible": 912,
      "inDays": 820,
      "halfDays": 20,
      "noShow": 20,
      "paidLeave": 32,
      "unpaidLeave": 6,
      "unsettledLeave": 0,
      "late": 67,
      "shortDays": 111,
      "closedDays": 820,
      "workedMinutes": 397496,
      "missingIn": 16,
      "missingOut": 14,
      "corrections": 27,
      "toCheck": 14
     }
    },
    {
     "key": "b1",
     "label": "May",
     "provisional": false,
     "agg": {
      "people": 0,
      "expected": 912,

      "eligible": 912,
      "inDays": 824,
      "halfDays": 15,
      "noShow": 23,
      "paidLeave": 27,
      "unpaidLeave": 9,
      "unsettledLeave": 0,
      "late": 74,
      "shortDays": 120,
      "closedDays": 824,
      "workedMinutes": 399209,
      "missingIn": 15,
      "missingOut": 14,
      "corrections": 27,
      "toCheck": 14
     }
    },
    {
     "key": "b2",
     "label": "Jun",
     "provisional": false,
     "agg": {
      "people": 0,
      "expected": 912,

      "eligible": 912,
      "inDays": 818,
      "halfDays": 4,
      "noShow": 28,
      "paidLeave": 42,
      "unpaidLeave": 5,
      "unsettledLeave": 0,
      "late": 66,
      "shortDays": 113,
      "closedDays": 818,
      "workedMinutes": 396770,
      "missingIn": 16,
      "missingOut": 15,
      "corrections": 28,
      "toCheck": 15
     }
    },
    {
     "key": "b3",
     "label": "Jul",
     "provisional": false,
     "agg": {
      "people": 0,
      "expected": 950,

      "eligible": 950,
      "inDays": 850,
      "halfDays": 19,
      "noShow": 21,
      "paidLeave": 32,
      "unpaidLeave": 13,
      "unsettledLeave": 0,
      "late": 68,
      "shortDays": 120,
      "closedDays": 850,
      "workedMinutes": 411931,
      "missingIn": 13,
      "missingOut": 15,
      "corrections": 24,
      "toCheck": 15
     }
    },
    {
     "key": "b4",
     "label": "Aug",
     "provisional": false,
     "agg": {
      "people": 0,
      "expected": 912,

      "eligible": 912,
      "inDays": 822,
      "halfDays": 12,
      "noShow": 15,
      "paidLeave": 41,
      "unpaidLeave": 11,
      "unsettledLeave": 0,
      "late": 68,
      "shortDays": 120,
      "closedDays": 822,
      "workedMinutes": 398635,
      "missingIn": 15,
      "missingOut": 11,
      "corrections": 23,
      "toCheck": 11
     }
    },
    {
     "key": "b5",
     "label": "Sep",
     "provisional": false,
     "agg": {
      "people": 0,
      "expected": 912,

      "eligible": 912,
      "inDays": 828,
      "halfDays": 14,
      "noShow": 15,
      "paidLeave": 31,
      "unpaidLeave": 9,
      "unsettledLeave": 0,
      "late": 70,
      "shortDays": 112,
      "closedDays": 828,
      "workedMinutes": 401522,
      "missingIn": 15,
      "missingOut": 15,
      "corrections": 26,
      "toCheck": 15
     }
    },
    {
     "key": "b6",
     "label": "Oct",
     "provisional": false,
     "agg": {
      "people": 0,
      "expected": 950,

      "eligible": 950,
      "inDays": 836,
      "halfDays": 27,
      "noShow": 34,
      "paidLeave": 34,
      "unpaidLeave": 5,
      "unsettledLeave": 0,
      "late": 69,
      "shortDays": 123,
      "closedDays": 836,
      "workedMinutes": 405209,
      "missingIn": 16,
      "missingOut": 14,
      "corrections": 28,
      "toCheck": 14
     }
    },
    {
     "key": "b7",
     "label": "Nov",
     "provisional": true,
     "agg": {
      "people": 0,
      "expected": 836,

      "eligible": 836,
      "inDays": 758,
      "halfDays": 13,
      "noShow": 17,
      "paidLeave": 26,
      "unpaidLeave": 9,
      "unsettledLeave": 0,
      "late": 61,
      "shortDays": 111,
      "closedDays": 758,
      "workedMinutes": 367524,
      "missingIn": 14,
      "missingOut": 13,
      "corrections": 25,
      "toCheck": 13
     }
    }
   ]
  },
  "byDepartment": [
   {
    "key": "corporate-training",
    "label": "Corporate Training",
    "agg": {
     "people": 18,
     "expected": 3456,

     "eligible": 3456,
     "inDays": 3063,
     "halfDays": 54,
     "noShow": 86,
     "paidLeave": 128,
     "unpaidLeave": 38,
     "unsettledLeave": 0,
     "late": 305,
     "shortDays": 438,
     "closedDays": 3063,
     "workedMinutes": 1489026,
     "missingIn": 74,
     "missingOut": 87,
     "corrections": 139,
     "toCheck": 87
    },
    "people": 18,
    "hidden": false
   },
   {
    "key": "sales-delivery",
    "label": "Sales Delivery",
    "agg": {
     "people": 12,
     "expected": 2304,

     "eligible": 2304,
     "inDays": 2098,
     "halfDays": 47,
     "noShow": 52,
     "paidLeave": 78,
     "unpaidLeave": 13,
     "unsettledLeave": 0,
     "late": 139,
     "shortDays": 296,
     "closedDays": 2098,
     "workedMinutes": 1012492,
     "missingIn": 26,
     "missingOut": 16,
     "corrections": 42,
     "toCheck": 16
    },
    "people": 12,
    "hidden": false
   },
   {
    "key": "platform",
    "label": "Platform",
    "agg": {
     "people": 4,
     "expected": 768,

     "eligible": 768,
     "inDays": 702,
     "halfDays": 10,
     "noShow": 17,
     "paidLeave": 30,
     "unpaidLeave": 5,
     "unsettledLeave": 0,
     "late": 50,
     "shortDays": 103,
     "closedDays": 702,
     "workedMinutes": 336843,
     "missingIn": 9,
     "missingOut": 4,
     "corrections": 12,
     "toCheck": 4
    },
    "people": 4,
    "hidden": false
   },
   {
    "key": "leadership",
    "label": "Leadership",
    "agg": {
     "people": 4,
     "expected": 768,

     "eligible": 768,
     "inDays": 693,
     "halfDays": 13,
     "noShow": 18,
     "paidLeave": 29,
     "unpaidLeave": 11,
     "unsettledLeave": 0,
     "late": 49,
     "shortDays": 93,
     "closedDays": 693,
     "workedMinutes": 339935,
     "missingIn": 11,
     "missingOut": 4,
     "corrections": 15,
     "toCheck": 4
    },
    "people": 4,
    "hidden": false
   }
  ],
  "byGender": [
   {
    "key": "F",
    "label": "Women",
    "agg": {
     "people": 18,
     "expected": 3456,

     "eligible": 3456,
     "inDays": 3151,
     "halfDays": 63,
     "noShow": 76,
     "paidLeave": 107,
     "unpaidLeave": 31,
     "unsettledLeave": 0,
     "late": 232,
     "shortDays": 450,
     "closedDays": 3151,
     "workedMinutes": 1527106,
     "missingIn": 46,
     "missingOut": 28,
     "corrections": 69,
     "toCheck": 28
    },
    "people": 18,
    "hidden": false
   },
   {
    "key": "M",
    "label": "Men",
    "agg": {
     "people": 20,
     "expected": 3840,

     "eligible": 3840,
     "inDays": 3405,
     "halfDays": 61,
     "noShow": 97,
     "paidLeave": 158,
     "unpaidLeave": 36,
     "unsettledLeave": 0,
     "late": 311,
     "shortDays": 480,
     "closedDays": 3405,
     "workedMinutes": 1651190,
     "missingIn": 74,
     "missingOut": 83,
     "corrections": 139,
     "toCheck": 83
    },
    "people": 20,
    "hidden": false
   }
  ],
  "byType": [
   {
    "key": "Full time",
    "label": "Full time",
    "agg": {
     "people": 28,
     "expected": 5376,

     "eligible": 5376,
     "inDays": 4837,
     "halfDays": 94,
     "noShow": 128,
     "paidLeave": 192,
     "unpaidLeave": 56,
     "unsettledLeave": 0,
     "late": 399,
     "shortDays": 687,
     "closedDays": 4837,
     "workedMinutes": 2345465,
     "missingIn": 87,
     "missingOut": 69,
     "corrections": 143,
     "toCheck": 69
    },
    "people": 28,
    "hidden": false
   },
   {
    "key": "Probation",
    "label": "Probation",
    "agg": {
     "people": 6,
     "expected": 1152,

     "eligible": 1152,
     "inDays": 1017,
     "halfDays": 14,
     "noShow": 32,
     "paidLeave": 46,
     "unpaidLeave": 8,
     "unsettledLeave": 0,
     "late": 94,
     "shortDays": 143,
     "closedDays": 1017,
     "workedMinutes": 492232,
     "missingIn": 24,
     "missingOut": 35,
     "corrections": 51,
     "toCheck": 35
    },
    "people": 6,
    "hidden": false
   },
   {
    "key": "Intern",
    "label": "Intern",
    "agg": {
     "people": 4,
     "expected": 768,

     "eligible": 768,
     "inDays": 702,
     "halfDays": 16,
     "noShow": 13,
     "paidLeave": 27,
     "unpaidLeave": 3,
     "unsettledLeave": 0,
     "late": 50,
     "shortDays": 100,
     "closedDays": 702,
     "workedMinutes": 340599,
     "missingIn": 9,
     "missingOut": 7,
     "corrections": 14,
     "toCheck": 7
    },
    "people": 4,
    "hidden": false
   }
  ],
  "punches": [
   {
    "key": "b0",
    "label": "Apr ’26",
    "missingIn": 16,
    "missingOut": 14
   },
   {
    "key": "b1",
    "label": "May",
    "missingIn": 15,
    "missingOut": 14
   },
   {
    "key": "b2",
    "label": "Jun",
    "missingIn": 16,
    "missingOut": 15
   },
   {
    "key": "b3",
    "label": "Jul",
    "missingIn": 13,
    "missingOut": 15
   },
   {
    "key": "b4",
    "label": "Aug",
    "missingIn": 15,
    "missingOut": 11
   },
   {
    "key": "b5",
    "label": "Sep",
    "missingIn": 15,
    "missingOut": 15
   },
   {
    "key": "b6",
    "label": "Oct",
    "missingIn": 16,
    "missingOut": 14
   },
   {
    "key": "b7",
    "label": "Nov",
    "missingIn": 14,
    "missingOut": 13
   }
  ],
  "corrections": [
   {
    "type": "MISSING_PUNCH",
    "label": "Missing punch",
    "count": 143
   },
   {
    "type": "LOCATION_EXCEPTION",
    "label": "Wrong location",
    "count": 0
   },
   {
    "type": "FACE_EXCEPTION",
    "label": "Face not matched",
    "count": 0
   },
   {
    "type": "LATE_CORRECTION",
    "label": "Late",
    "count": 44
   },
   {
    "type": "HALF_DAY_CORRECTION",
    "label": "Half day",
    "count": 0
   },
   {
    "type": "OTHER",
    "label": "Other",
    "count": 21
   }
  ],
  "leaders": [
   {
    "key": "bestAttendance",
    "label": "Best attendance",
    "rows": [
     {
      "personId": "Riya G.",
      "name": "Riya G.",
      "value": 95.57291666666666,
      "display": "95.6%"
     },
     {
      "personId": "Kavya N.",
      "name": "Kavya N.",
      "value": 94.79166666666666,
      "display": "94.8%"
     },
     {
      "personId": "Priya S.",
      "name": "Priya S.",
      "value": 94.79166666666666,
      "display": "94.8%"
     },
     {
      "personId": "Meera J.",
      "name": "Meera J.",
      "value": 94.53125,
      "display": "94.5%"
     },
     {
      "personId": "Bhavna J.",
      "name": "Bhavna J.",
      "value": 94.27083333333334,
      "display": "94.3%"
     }
    ]
   },
   {
    "key": "lowestAttendance",
    "label": "Lowest attendance",
    "rows": [
     {
      "personId": "Vikram R.",
      "name": "Vikram R.",
      "value": 76.5625,
      "display": "76.6%"
     },
     {
      "personId": "Rahul T.",
      "name": "Rahul T.",
      "value": 81.77083333333334,
      "display": "81.8%"
     },
     {
      "personId": "Aarav S.",
      "name": "Aarav S.",
      "value": 82.8125,
      "display": "82.8%"
     },
     {
      "personId": "Aditi R.",
      "name": "Aditi R.",
      "value": 82.8125,
      "display": "82.8%"
     },
     {
      "personId": "Pranav M.",
      "name": "Pranav M.",
      "value": 87.23958333333334,
      "display": "87.2%"
     }
    ]
   },
   {
    "key": "missingOut",
    "label": "Most missing punch-outs",
    "rows": [
     {
      "personId": "Vikram R.",
      "name": "Vikram R.",
      "value": 25,
      "display": "25"
     },
     {
      "personId": "Rahul T.",
      "name": "Rahul T.",
      "value": 15,
      "display": "15"
     },
     {
      "personId": "Aditi R.",
      "name": "Aditi R.",
      "value": 13,
      "display": "13"
     },
     {
      "personId": "Aarav S.",
      "name": "Aarav S.",
      "value": 11,
      "display": "11"
     },
     {
      "personId": "Gaurav L.",
      "name": "Gaurav L.",
      "value": 4,
      "display": "4"
     }
    ]
   },
   {
    "key": "missingIn",
    "label": "Most missing punch-ins",
    "rows": [
     {
      "personId": "Vikram R.",
      "name": "Vikram R.",
      "value": 13,
      "display": "13"
     },
     {
      "personId": "Rahul T.",
      "name": "Rahul T.",
      "value": 10,
      "display": "10"
     },
     {
      "personId": "Aditi R.",
      "name": "Aditi R.",
      "value": 9,
      "display": "9"
     },
     {
      "personId": "Aarav S.",
      "name": "Aarav S.",
      "value": 8,
      "display": "8"
     },
     {
      "personId": "Manish R.",
      "name": "Manish R.",
      "value": 6,
      "display": "6"
     }
    ]
   },
   {
    "key": "corrections",
    "label": "Most correction requests",
    "rows": [
     {
      "personId": "Vikram R.",
      "name": "Vikram R.",
      "value": 32,
      "display": "32"
     },
     {
      "personId": "Rahul T.",
      "name": "Rahul T.",
      "value": 22,
      "display": "22"
     },
     {
      "personId": "Aditi R.",
      "name": "Aditi R.",
      "value": 18,
      "display": "18"
     },
     {
      "personId": "Aarav S.",
      "name": "Aarav S.",
      "value": 16,
      "display": "16"
     },
     {
      "personId": "Manish R.",
      "name": "Manish R.",
      "value": 9,
      "display": "9"
     }
    ]
   },
   {
    "key": "leaveDays",
    "label": "Most leave days",
    "rows": [
     {
      "personId": "Pranav M.",
      "name": "Pranav M.",
      "value": 16,
      "display": "16"
     },
     {
      "personId": "Aarav S.",
      "name": "Aarav S.",
      "value": 14,
      "display": "14"
     },
     {
      "personId": "Rahul T.",
      "name": "Rahul T.",
      "value": 14,
      "display": "14"
     },
     {
      "personId": "Farhan A.",
      "name": "Farhan A.",
      "value": 13,
      "display": "13"
     },
     {
      "personId": "Salman Q.",
      "name": "Salman Q.",
      "value": 13,
      "display": "13"
     }
    ]
   }
  ],
  "filters": {
   "departments": [
    {
     "id": "corporate-training",
     "label": "Corporate Training"
    },
    {
     "id": "sales-delivery",
     "label": "Sales Delivery"
    },
    {
     "id": "platform",
     "label": "Platform"
    },
    {
     "id": "leadership",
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
  "generatedAt": "2026-11-30T06:00:00.000Z"
 },
 "daily": {
  "scope": "COMPANY",
  "date": "2026-12-02",
  "today": "2026-12-02",
  "live": true,
  "processed": true,
  "offDay": false,
  "offCount": 0,
  "tiles": [
   {
    "key": "all",
    "label": "Expected",
    "count": 38,
    "vsYesterday": null
   },
   {
    "key": "in",
    "label": "Present",
    "count": 33,
    "vsYesterday": 2
   },
   {
    "key": "lt",
    "label": "Came late",
    "count": 3,
    "vsYesterday": -1
   },
   {
    "key": "lv",
    "label": "On leave",
    "count": 4,
    "vsYesterday": 0
   },
   {
    "key": "ab",
    "label": "No-show",
    "count": 1,
    "vsYesterday": 1
   },
   {
    "key": "mp",
    "label": "Missing punch-out",
    "count": 0,
    "vsYesterday": null
   }
  ],
  "rows": [
   {
    "personId": "Rahul T.",
    "name": "Rahul T.",
    "employeeCode": "OWN0091",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "status": "ab",
    "firstIn": null,
    "lastOut": null,
    "stillIn": false,
    "sessions": [],
    "workedMinutes": null,
    "note": "Did not come, no approved leave"
   },
   {
    "personId": "Gaurav L.",
    "name": "Gaurav L.",
    "employeeCode": "OWN0043",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "lt",
    "firstIn": "09:46",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:46",
      "end": null
     }
    ],
    "workedMinutes": 354,
    "note": "Late 5 min"
   },
   {
    "personId": "Isha V.",
    "name": "Isha V.",
    "employeeCode": "OWN0046",
    "department": "Sales Delivery",
    "shift": "10:30–19:30",
    "status": "lt",
    "firstIn": "10:53",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "10:53",
      "end": null
     }
    ],
    "workedMinutes": 287,
    "note": "Late 18 min · excused"
   },
   {
    "personId": "Mohit C.",
    "name": "Mohit C.",
    "employeeCode": "OWN0073",
    "department": "Sales Delivery",
    "shift": "10:30–19:30",
    "status": "lt",
    "firstIn": "11:17",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "11:17",
      "end": null
     }
    ],
    "workedMinutes": 263,
    "note": "Late 34 min"
   },
   {
    "personId": "Asha M.",
    "name": "Asha M.",
    "employeeCode": "OWN0022",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "status": "lv",
    "firstIn": null,
    "lastOut": null,
    "stillIn": false,
    "sessions": [],
    "workedMinutes": null,
    "note": "Paid leave"
   },
   {
    "personId": "Karan S.",
    "name": "Karan S.",
    "employeeCode": "OWN0055",
    "department": "Platform",
    "shift": "10:30–19:30",
    "status": "lv",
    "firstIn": null,
    "lastOut": null,
    "stillIn": false,
    "sessions": [],
    "workedMinutes": null,
    "note": "Unpaid leave"
   },
   {
    "personId": "Pooja D.",
    "name": "Pooja D.",
    "employeeCode": "OWN0082",
    "department": "Platform",
    "shift": "10:30–19:30",
    "status": "lv",
    "firstIn": null,
    "lastOut": null,
    "stillIn": false,
    "sessions": [],
    "workedMinutes": null,
    "note": "Paid leave"
   },
   {
    "personId": "Vikram R.",
    "name": "Vikram R.",
    "employeeCode": "OWN0118",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "status": "lv",
    "firstIn": null,
    "lastOut": null,
    "stillIn": false,
    "sessions": [],
    "workedMinutes": null,
    "note": "Unpaid leave"
   },
   {
    "personId": "Aarav S.",
    "name": "Aarav S.",
    "employeeCode": "OWN0007",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:33",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:33",
      "end": null
     }
    ],
    "workedMinutes": 367,
    "note": ""
   },
   {
    "personId": "Aditi R.",
    "name": "Aditi R.",
    "employeeCode": "OWN0010",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "status": "in",
    "firstIn": "10:32",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "10:32",
      "end": null
     }
    ],
    "workedMinutes": 308,
    "note": ""
   },
   {
    "personId": "Akash P.",
    "name": "Akash P.",
    "employeeCode": "OWN0013",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:16",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:16",
      "end": "12:37"
     },
     {
      "start": "13:31",
      "end": null
     }
    ],
    "workedMinutes": 330,
    "note": ""
   },
   {
    "personId": "Ananya K.",
    "name": "Ananya K.",
    "employeeCode": "OWN0016",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:19",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:19",
      "end": "13:02"
     },
     {
      "start": "13:57",
      "end": null
     }
    ],
    "workedMinutes": 326,
    "note": ""
   },
   {
    "personId": "Arjun N.",
    "name": "Arjun N.",
    "employeeCode": "OWN0019",
    "department": "Sales Delivery",
    "shift": "10:30–19:30",
    "status": "in",
    "firstIn": "10:36",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "10:36",
      "end": "13:38"
     },
     {
      "start": "14:21",
      "end": null
     }
    ],
    "workedMinutes": 261,
    "note": ""
   },
   {
    "personId": "Bhavna J.",
    "name": "Bhavna J.",
    "employeeCode": "OWN0025",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:33",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:33",
      "end": "13:16"
     },
     {
      "start": "14:13",
      "end": null
     }
    ],
    "workedMinutes": 310,
    "note": ""
   },
   {
    "personId": "Chirag D.",
    "name": "Chirag D.",
    "employeeCode": "OWN0028",
    "department": "Platform",
    "shift": "10:30–19:30",
    "status": "in",
    "firstIn": "10:27",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "10:27",
      "end": "13:14"
     },
     {
      "start": "14:06",
      "end": null
     }
    ],
    "workedMinutes": 261,
    "note": ""
   },
   {
    "personId": "Deepa S.",
    "name": "Deepa S.",
    "employeeCode": "OWN0031",
    "department": "Leadership",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:26",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:26",
      "end": "12:53"
     },
     {
      "start": "13:47",
      "end": null
     }
    ],
    "workedMinutes": 320,
    "note": ""
   },
   {
    "personId": "Dev T.",
    "name": "Dev T.",
    "employeeCode": "OWN0034",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:34",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:34",
      "end": "12:27"
     },
     {
      "start": "13:16",
      "end": null
     }
    ],
    "workedMinutes": 317,
    "note": ""
   },
   {
    "personId": "Divya G.",
    "name": "Divya G.",
    "employeeCode": "OWN0037",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "status": "in",
    "firstIn": "10:34",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "10:34",
      "end": null
     }
    ],
    "workedMinutes": 306,
    "note": ""
   },
   {
    "personId": "Farhan A.",
    "name": "Farhan A.",
    "employeeCode": "OWN0040",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:18",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:18",
      "end": "11:55"
     },
     {
      "start": "12:23",
      "end": null
     }
    ],
    "workedMinutes": 354,
    "note": ""
   },
   {
    "personId": "Jatin B.",
    "name": "Jatin B.",
    "employeeCode": "OWN0049",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:37",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:37",
      "end": "12:43"
     },
     {
      "start": "13:18",
      "end": null
     }
    ],
    "workedMinutes": 328,
    "note": ""
   },
   {
    "personId": "Kavya N.",
    "name": "Kavya N.",
    "employeeCode": "OWN0052",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:28",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:28",
      "end": "12:35"
     },
     {
      "start": "13:34",
      "end": null
     }
    ],
    "workedMinutes": 313,
    "note": ""
   },
   {
    "personId": "Kiran V.",
    "name": "Kiran V.",
    "employeeCode": "OWN0058",
    "department": "Leadership",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:31",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:31",
      "end": null
     }
    ],
    "workedMinutes": 369,
    "note": ""
   },
   {
    "personId": "Komal P.",
    "name": "Komal P.",
    "employeeCode": "OWN0061",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:22",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:22",
      "end": "12:28"
     },
     {
      "start": "13:25",
      "end": null
     }
    ],
    "workedMinutes": 321,
    "note": ""
   },
   {
    "personId": "Manish R.",
    "name": "Manish R.",
    "employeeCode": "OWN0064",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "status": "in",
    "firstIn": "10:35",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "10:35",
      "end": "13:17"
     },
     {
      "start": "14:01",
      "end": null
     }
    ],
    "workedMinutes": 261,
    "note": ""
   },
   {
    "personId": "Meena R.",
    "name": "Meena R.",
    "employeeCode": "OWN0067",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:24",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:24",
      "end": null
     }
    ],
    "workedMinutes": 376,
    "note": ""
   },
   {
    "personId": "Meera J.",
    "name": "Meera J.",
    "employeeCode": "OWN0070",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:19",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:19",
      "end": "11:58"
     },
     {
      "start": "12:30",
      "end": null
     }
    ],
    "workedMinutes": 349,
    "note": ""
   },
   {
    "personId": "Neha P.",
    "name": "Neha P.",
    "employeeCode": "OWN0076",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:17",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:17",
      "end": "12:39"
     },
     {
      "start": "13:38",
      "end": null
     }
    ],
    "workedMinutes": 324,
    "note": ""
   },
   {
    "personId": "Nikhil A.",
    "name": "Nikhil A.",
    "employeeCode": "OWN0079",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:18",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:18",
      "end": "11:58"
     },
     {
      "start": "12:50",
      "end": null
     }
    ],
    "workedMinutes": 330,
    "note": ""
   },
   {
    "personId": "Pranav M.",
    "name": "Pranav M.",
    "employeeCode": "OWN0085",
    "department": "Leadership",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:31",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:31",
      "end": "13:12"
     },
     {
      "start": "13:57",
      "end": null
     }
    ],
    "workedMinutes": 324,
    "note": ""
   },
   {
    "personId": "Priya S.",
    "name": "Priya S.",
    "employeeCode": "OWN0088",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:23",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:23",
      "end": "11:56"
     },
     {
      "start": "12:37",
      "end": null
     }
    ],
    "workedMinutes": 336,
    "note": ""
   },
   {
    "personId": "Ravi K.",
    "name": "Ravi K.",
    "employeeCode": "OWN0094",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:31",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:31",
      "end": "13:13"
     },
     {
      "start": "13:58",
      "end": null
     }
    ],
    "workedMinutes": 324,
    "note": ""
   },
   {
    "personId": "Riya G.",
    "name": "Riya G.",
    "employeeCode": "OWN0097",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:27",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:27",
      "end": "13:04"
     },
     {
      "start": "13:38",
      "end": null
     }
    ],
    "workedMinutes": 339,
    "note": ""
   },
   {
    "personId": "Rohit T.",
    "name": "Rohit T.",
    "employeeCode": "OWN0100",
    "department": "Sales Delivery",
    "shift": "10:30–19:30",
    "status": "in",
    "firstIn": "10:24",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "10:24",
      "end": "13:18"
     },
     {
      "start": "14:04",
      "end": null
     }
    ],
    "workedMinutes": 270,
    "note": ""
   },
   {
    "personId": "Sakshi B.",
    "name": "Sakshi B.",
    "employeeCode": "OWN0103",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:32",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:32",
      "end": "12:25"
     },
     {
      "start": "12:57",
      "end": null
     }
    ],
    "workedMinutes": 336,
    "note": ""
   },
   {
    "personId": "Salman Q.",
    "name": "Salman Q.",
    "employeeCode": "OWN0106",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:30",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:30",
      "end": "12:33"
     },
     {
      "start": "13:17",
      "end": null
     }
    ],
    "workedMinutes": 326,
    "note": ""
   },
   {
    "personId": "Sneha L.",
    "name": "Sneha L.",
    "employeeCode": "OWN0109",
    "department": "Platform",
    "shift": "10:30–19:30",
    "status": "in",
    "firstIn": "10:30",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "10:30",
      "end": "13:22"
     },
     {
      "start": "13:59",
      "end": null
     }
    ],
    "workedMinutes": 273,
    "note": ""
   },
   {
    "personId": "Tanvi H.",
    "name": "Tanvi H.",
    "employeeCode": "OWN0112",
    "department": "Leadership",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:19",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:19",
      "end": null
     }
    ],
    "workedMinutes": 381,
    "note": ""
   },
   {
    "personId": "Varun K.",
    "name": "Varun K.",
    "employeeCode": "OWN0115",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "status": "in",
    "firstIn": "09:27",
    "lastOut": null,
    "stillIn": true,
    "sessions": [
     {
      "start": "09:27",
      "end": "12:52"
     },
     {
      "start": "13:21",
      "end": null
     }
    ],
    "workedMinutes": 344,
    "note": ""
   }
  ],
  "notRecorded": 0,
  "attention": {
   "title": "Needs attention",
   "lines": [
    { "key": "notRecorded", "label": "No record yet", "count": 0, "personIds": [], "names": [] },
    { "key": "needsReview", "label": "Needs review", "count": 0, "personIds": [], "names": [] },
    { "key": "missingOut", "label": "Missing punch-out", "count": 0, "personIds": [], "names": [] },
    { "key": "missingPunch", "label": "Missing punch", "count": 0, "personIds": [], "names": [] },
    { "key": "outsideGeofence", "label": "Outside geofence", "count": 0, "personIds": [], "names": [] },
    { "key": "corrections", "label": "Corrections waiting", "count": 0, "personIds": [], "names": [] },
    { "key": "setup", "label": "Setup incomplete", "count": null, "personIds": [], "names": [] }
   ]
  },
  "shifts": [
   "9:30–18:30",
   "10:30–19:30"
  ],
  "canExport": true,
  "generatedAt": "2026-12-02T06:00:00.000Z"
 },
 "monthly": {
  "scope": "COMPANY",
  "month": "2026-11",
  "label": "November 2026",
  "thisMonth": "2026-11",
  "final": false,
  "processed": true,
  "meta": {
   "workingDays": 22,
   "holidays": 1,
   "weeklyOffs": 7
  },
  "days": [
   {
    "day": 1,
    "dow": 0,
    "off": true
   },
   {
    "day": 2,
    "dow": 1,
    "off": false
   },
   {
    "day": 3,
    "dow": 2,
    "off": false
   },
   {
    "day": 4,
    "dow": 3,
    "off": false
   },
   {
    "day": 5,
    "dow": 4,
    "off": false
   },
   {
    "day": 6,
    "dow": 5,
    "off": false
   },
   {
    "day": 7,
    "dow": 6,
    "off": false
   },
   {
    "day": 8,
    "dow": 0,
    "off": true
   },
   {
    "day": 9,
    "dow": 1,
    "off": true
   },
   {
    "day": 10,
    "dow": 2,
    "off": false
   },
   {
    "day": 11,
    "dow": 3,
    "off": false
   },
   {
    "day": 12,
    "dow": 4,
    "off": false
   },
   {
    "day": 13,
    "dow": 5,
    "off": false
   },
   {
    "day": 14,
    "dow": 6,
    "off": true
   },
   {
    "day": 15,
    "dow": 0,
    "off": true
   },
   {
    "day": 16,
    "dow": 1,
    "off": false
   },
   {
    "day": 17,
    "dow": 2,
    "off": false
   },
   {
    "day": 18,
    "dow": 3,
    "off": false
   },
   {
    "day": 19,
    "dow": 4,
    "off": false
   },
   {
    "day": 20,
    "dow": 5,
    "off": false
   },
   {
    "day": 21,
    "dow": 6,
    "off": false
   },
   {
    "day": 22,
    "dow": 0,
    "off": true
   },
   {
    "day": 23,
    "dow": 1,
    "off": false
   },
   {
    "day": 24,
    "dow": 2,
    "off": false
   },
   {
    "day": 25,
    "dow": 3,
    "off": false
   },
   {
    "day": 26,
    "dow": 4,
    "off": false
   },
   {
    "day": 27,
    "dow": 5,
    "off": false
   },
   {
    "day": 28,
    "dow": 6,
    "off": true
   },
   {
    "day": 29,
    "dow": 0,
    "off": true
   },
   {
    "day": 30,
    "dow": 1,
    "off": false
   }
  ],
  "rows": [
   {
    "personId": "Aarav S.",
    "name": "Aarav S.",
    "employeeCode": "OWN0007",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 16,
    "halfDays": 0,
    "paidLeave": 4,
    "unpaidLeave": 1,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 4,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 72.7,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "L",
     "WO",
     "H",
     "L",
     "P",
     "P",
     "L",
     "WO",
     "WO",
     "P",
     "LWP",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "A",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "L"
    ]
   },
   {
    "personId": "Aditi R.",
    "name": "Aditi R.",
    "employeeCode": "OWN0010",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 20,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 4,
    "shortDays": 3,
    "unresolved": 2,
    "attendancePct": 90.9,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "?",
     "?",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Akash P.",
    "name": "Akash P.",
    "employeeCode": "OWN0013",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 20,
    "halfDays": 1,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 93.2,
    "codes": [
     "WO",
     "P",
     "P",
     "L",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "HD",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Ananya K.",
    "name": "Ananya K.",
    "employeeCode": "OWN0016",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 1,
    "paidLeave": 2,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 88.6,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "L",
     "P",
     "P",
     "L",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "HD",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Arjun N.",
    "name": "Arjun N.",
    "employeeCode": "OWN0019",
    "department": "Sales Delivery",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "A"
    ]
   },
   {
    "personId": "Asha M.",
    "name": "Asha M.",
    "employeeCode": "OWN0022",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 20,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 2,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 4,
    "unresolved": 0,
    "attendancePct": 90.9,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "A",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "A",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Bhavna J.",
    "name": "Bhavna J.",
    "employeeCode": "OWN0025",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "L",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Chirag D.",
    "name": "Chirag D.",
    "employeeCode": "OWN0028",
    "department": "Platform",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 4,
    "unresolved": 0,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "A",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Deepa S.",
    "name": "Deepa S.",
    "employeeCode": "OWN0031",
    "department": "Leadership",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "A",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Dev T.",
    "name": "Dev T.",
    "employeeCode": "OWN0034",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 1,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 97.7,
    "codes": [
     "WO",
     "HD",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Divya G.",
    "name": "Divya G.",
    "employeeCode": "OWN0037",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 1,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "?",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Farhan A.",
    "name": "Farhan A.",
    "employeeCode": "OWN0040",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 1,
    "paidLeave": 1,
    "unpaidLeave": 1,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 88.6,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "L",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "HD",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "LWP"
    ]
   },
   {
    "personId": "Gaurav L.",
    "name": "Gaurav L.",
    "employeeCode": "OWN0043",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 22,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 100,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Isha V.",
    "name": "Isha V.",
    "employeeCode": "OWN0046",
    "department": "Sales Delivery",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 1,
    "paidLeave": 1,
    "unpaidLeave": 1,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 88.6,
    "codes": [
     "WO",
     "P",
     "P",
     "HD",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "LWP",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "L",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Jatin B.",
    "name": "Jatin B.",
    "employeeCode": "OWN0049",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 1,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "?",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Kavya N.",
    "name": "Kavya N.",
    "employeeCode": "OWN0052",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "A",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Karan S.",
    "name": "Karan S.",
    "employeeCode": "OWN0055",
    "department": "Platform",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 1,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 2,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 2,
    "unresolved": 0,
    "attendancePct": 88.6,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "A",
     "WO",
     "WO",
     "P",
     "P",
     "A",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "HD",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Kiran V.",
    "name": "Kiran V.",
    "employeeCode": "OWN0058",
    "department": "Leadership",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 1,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 97.7,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "HD",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Komal P.",
    "name": "Komal P.",
    "employeeCode": "OWN0061",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 20,
    "halfDays": 1,
    "paidLeave": 0,
    "unpaidLeave": 1,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 2,
    "unresolved": 0,
    "attendancePct": 93.2,
    "codes": [
     "WO",
     "P",
     "P",
     "HD",
     "P",
     "P",
     "LWP",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Manish R.",
    "name": "Manish R.",
    "employeeCode": "OWN0064",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 2,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 1,
    "attendancePct": 86.4,
    "codes": [
     "WO",
     "P",
     "?",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "LWP",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "LWP",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Meena R.",
    "name": "Meena R.",
    "employeeCode": "OWN0067",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 20,
    "halfDays": 1,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 2,
    "unresolved": 0,
    "attendancePct": 93.2,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "L",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "HD",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Meera J.",
    "name": "Meera J.",
    "employeeCode": "OWN0070",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 20,
    "halfDays": 1,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 93.2,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "L",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "HD",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Mohit C.",
    "name": "Mohit C.",
    "employeeCode": "OWN0073",
    "department": "Sales Delivery",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 18,
    "halfDays": 1,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 2,
    "unresolved": 1,
    "attendancePct": 84.1,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "HD",
     "P",
     "WO",
     "WO",
     "P",
     "L",
     "A",
     "?",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Neha P.",
    "name": "Neha P.",
    "employeeCode": "OWN0076",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 2,
    "unresolved": 0,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "L",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Nikhil A.",
    "name": "Nikhil A.",
    "employeeCode": "OWN0079",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 20,
    "halfDays": 0,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 1,
    "attendancePct": 90.9,
    "codes": [
     "WO",
     "P",
     "P",
     "?",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "L",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Pooja D.",
    "name": "Pooja D.",
    "employeeCode": "OWN0082",
    "department": "Platform",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 18,
    "halfDays": 0,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 3,
    "unresolved": 2,
    "attendancePct": 81.8,
    "codes": [
     "WO",
     "?",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "L",
     "P",
     "A",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "?",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Pranav M.",
    "name": "Pranav M.",
    "employeeCode": "OWN0085",
    "department": "Leadership",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 0,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 3,
    "unresolved": 1,
    "attendancePct": 86.4,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "A",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "?",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "L",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Priya S.",
    "name": "Priya S.",
    "employeeCode": "OWN0088",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 22,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 4,
    "unresolved": 0,
    "attendancePct": 100,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Rahul T.",
    "name": "Rahul T.",
    "employeeCode": "OWN0091",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 0,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 4,
    "shortDays": 3,
    "unresolved": 1,
    "attendancePct": 86.4,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "L",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "?",
     "P",
     "A",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Ravi K.",
    "name": "Ravi K.",
    "employeeCode": "OWN0094",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 20,
    "halfDays": 0,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 90.9,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "L",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "A",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Riya G.",
    "name": "Riya G.",
    "employeeCode": "OWN0097",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 22,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 4,
    "unresolved": 0,
    "attendancePct": 100,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Rohit T.",
    "name": "Rohit T.",
    "employeeCode": "OWN0100",
    "department": "Sales Delivery",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 2,
    "unresolved": 0,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "A",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Sakshi B.",
    "name": "Sakshi B.",
    "employeeCode": "OWN0103",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 1,
    "paidLeave": 2,
    "unpaidLeave": 0,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 88.6,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "HD",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "L",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "L",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Salman Q.",
    "name": "Salman Q.",
    "employeeCode": "OWN0106",
    "department": "Sales Delivery",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 18,
    "halfDays": 0,
    "paidLeave": 2,
    "unpaidLeave": 1,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 2,
    "unresolved": 1,
    "attendancePct": 81.8,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "L",
     "P",
     "LWP",
     "L",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "?"
    ]
   },
   {
    "personId": "Sneha L.",
    "name": "Sneha L.",
    "employeeCode": "OWN0109",
    "department": "Platform",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 21,
    "halfDays": 0,
    "paidLeave": 0,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 4,
    "unresolved": 0,
    "attendancePct": 95.5,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "A",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Tanvi H.",
    "name": "Tanvi H.",
    "employeeCode": "OWN0112",
    "department": "Leadership",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 20,
    "halfDays": 0,
    "paidLeave": 1,
    "unpaidLeave": 1,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 1,
    "shortDays": 3,
    "unresolved": 0,
    "attendancePct": 90.9,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "LWP",
     "L",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Varun K.",
    "name": "Varun K.",
    "employeeCode": "OWN0115",
    "department": "Corporate Training",
    "shift": "9:30–18:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 1,
    "paidLeave": 1,
    "unpaidLeave": 0,
    "noShow": 1,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 2,
    "shortDays": 2,
    "unresolved": 0,
    "attendancePct": 88.6,
    "codes": [
     "WO",
     "A",
     "P",
     "P",
     "HD",
     "P",
     "P",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "L",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   },
   {
    "personId": "Vikram R.",
    "name": "Vikram R.",
    "employeeCode": "OWN0118",
    "department": "Corporate Training",
    "shift": "10:30–19:30",
    "workingDays": 22,
    "present": 19,
    "halfDays": 0,
    "paidLeave": 1,
    "unpaidLeave": 1,
    "noShow": 0,
    "holidays": 1,
    "weeklyOffs": 7,
    "lateDays": 4,
    "shortDays": 3,
    "unresolved": 1,
    "attendancePct": 86.4,
    "codes": [
     "WO",
     "P",
     "P",
     "P",
     "P",
     "P",
     "L",
     "WO",
     "H",
     "P",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P",
     "P",
     "LWP",
     "P",
     "P",
     "P",
     "WO",
     "P",
     "?",
     "P",
     "P",
     "P",
     "WO",
     "WO",
     "P"
    ]
   }
  ],
  "canDownloadReport": true,
  "generatedAt": "2026-11-30T06:00:00.000Z"
 },
 "requests": {
  "scope": "COMPANY",
  "summary": {
   "waiting": 8,
   "waitingOverAlert": 6,
   "oldestDays": 64,
   "avgDaysToDecide": 1.4,
   "byKind": {
    "corrections": 6,
    "leave": 2
   }
  },
  "rows": [
   {
    "id": "rq0",
    "kind": "cor",
    "personId": "OWN0039",
    "name": "Salman Q.",
    "employeeCode": "OWN0039",
    "role": "Employee",
    "department": "QC Team",
    "raisedOn": "2026-09-29",
    "forLabel": "28 Sep 2026",
    "what": "Missing punch",
    "reason": "Did the punch out but it may not have uploaded.",
    "recorded": {
     "in": "10:30",
     "out": null
    },
    "requested": {
     "in": "10:30",
     "out": "19:45"
    },
    "state": "p",
    "waitingDays": 64,
    "decidedBy": null,
    "decidedAt": null,
    "canDecide": true
   },
   {
    "id": "rq1",
    "kind": "cor",
    "personId": "OWN0047",
    "name": "Harshal T.",
    "employeeCode": "OWN0047",
    "role": "Employee",
    "department": "Sales Delivery",
    "raisedOn": "2026-09-29",
    "forLabel": "28 Sep 2026",
    "what": "Late",
    "reason": "Marked at 10:30 on the biometric machine; laptop had no network.",
    "recorded": {
     "in": "10:42",
     "out": "19:10"
    },
    "requested": {
     "in": "10:30",
     "out": "19:10"
    },
    "state": "p",
    "waitingDays": 64,
    "decidedBy": null,
    "decidedAt": null,
    "canDecide": true
   },
   {
    "id": "rq2",
    "kind": "cor",
    "personId": "OWN0067",
    "name": "Mitali K.",
    "employeeCode": "OWN0067",
    "role": "Employee",
    "department": "Sales Delivery",
    "raisedOn": "2026-10-01",
    "forLabel": "01 Oct 2026",
    "what": "Missing punch",
    "reason": "First time use",
    "recorded": {
     "in": null,
     "out": null
    },
    "requested": {
     "in": "09:50",
     "out": null
    },
    "state": "p",
    "waitingDays": 62,
    "decidedBy": null,
    "decidedAt": null,
    "canDecide": true
   },
   {
    "id": "rq3",
    "kind": "cor",
    "personId": "OWN0049",
    "name": "Sonali K.",
    "employeeCode": "OWN0049",
    "role": "Employee",
    "department": "Content",
    "raisedOn": "2026-10-05",
    "forLabel": "05 Oct 2026",
    "what": "Missing punch",
    "reason": "kl;kl;'lok",
    "recorded": {
     "in": null,
     "out": null
    },
    "requested": {
     "in": null,
     "out": "13:39"
    },
    "state": "p",
    "waitingDays": 58,
    "decidedBy": null,
    "decidedAt": null,
    "canDecide": true
   },
   {
    "id": "rq4",
    "kind": "cor",
    "personId": "OWN0049",
    "name": "Sonali K.",
    "employeeCode": "OWN0049",
    "role": "Employee",
    "department": "Content",
    "raisedOn": "2026-10-06",
    "forLabel": "06 Oct 2026",
    "what": "Late",
    "reason": "testing",
    "recorded": {
     "in": null,
     "out": null
    },
    "requested": {
     "in": "09:25",
     "out": null
    },
    "state": "p",
    "waitingDays": 57,
    "decidedBy": null,
    "decidedAt": null,
    "canDecide": true
   },
   {
    "id": "rq5",
    "kind": "cor",
    "personId": "OWN0029",
    "name": "Komal P.",
    "employeeCode": "OWN0029",
    "role": "Accountant",
    "department": "Accounts",
    "raisedOn": "2026-10-07",
    "forLabel": "06 Oct 2026",
    "what": "Missing punch",
    "reason": "Apex closed automatically and I did not punch out, so it shows 8 hours.",
    "recorded": {
     "in": "09:20",
     "out": null
    },
    "requested": {
     "in": "09:20",
     "out": "18:48"
    },
    "state": "p",
    "waitingDays": 56,
    "decidedBy": null,
    "decidedAt": null,
    "canDecide": true
   },
   {
    "id": "rq6",
    "kind": "lv",
    "personId": "OWN0012",
    "name": "Farhan A.",
    "employeeCode": "OWN0012",
    "role": "Employee",
    "department": "Sales Delivery",
    "raisedOn": "2026-11-30",
    "forLabel": "2–4 Dec 2026",
    "what": "Paid leave · 3 days",
    "reason": "Family function in hometown",
    "recorded": null,
    "requested": null,
    "state": "p",
    "waitingDays": 2,
    "decidedBy": null,
    "decidedAt": null,
    "canDecide": true
   },
   {
    "id": "rq7",
    "kind": "lv",
    "personId": "OWN0031",
    "name": "Sneha L.",
    "employeeCode": "OWN0031",
    "role": "Employee",
    "department": "Sales Delivery",
    "raisedOn": "2026-12-01",
    "forLabel": "24–31 Dec 2026",
    "what": "Paid leave · 6 days",
    "reason": "Year-end travel",
    "recorded": null,
    "requested": null,
    "state": "p",
    "waitingDays": 1,
    "decidedBy": null,
    "decidedAt": null,
    "canDecide": true
   }
  ],
  "total": 8,
  "generatedAt": "2026-12-02T06:00:00.000Z"
 }
} as unknown as AttendanceFixture;
