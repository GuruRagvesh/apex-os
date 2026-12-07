// DEV ONLY. The Assets tab fed with the design's own sample data (generated from
// docs/design/hr-management/hr-assets.html by running its sample-data code), to compare
// the page with the design. Names and items are the design's invented sample.
import type { AssetsFixture } from './assets-tab';

export const ASSETS_DESIGN_FIXTURE = {
 "analytics": {
  "scope": "COMPANY",
  "generatedAt": "2026-11-30T06:00:00.000Z",
  "range": {
   "fromMonth": "2026-04",
   "toMonth": "2026-11",
   "from": "2026-04-01",
   "until": "2026-11-30",
   "today": "2026-11-30",
   "fyStartMonth": 4
  },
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
     "id": "type-Laptop",
     "label": "Laptop"
    },
    {
     "id": "type-Desktop PC",
     "label": "Desktop PC"
    },
    {
     "id": "type-Monitor",
     "label": "Monitor"
    },
    {
     "id": "type-Keyboard",
     "label": "Keyboard"
    },
    {
     "id": "type-Mouse",
     "label": "Mouse"
    },
    {
     "id": "type-Headset",
     "label": "Headset"
    },
    {
     "id": "type-Cables",
     "label": "Cables"
    },
    {
     "id": "type-Charger",
     "label": "Charger"
    },
    {
     "id": "type-Mobile",
     "label": "Mobile"
    },
    {
     "id": "type-SIM",
     "label": "SIM"
    }
   ]
  },
  "can": {
   "register": true,
   "stockActions": true,
   "adminActions": false
  },
  "kpis": {
   "total": 194,
   "byOwnership": {
    "owned": 184,
    "rented": 10
   },
   "inUse": 125,
   "spare": 56,
   "joinersNext30": 1,
   "needsAttention": {
    "count": 18,
    "inRepair": 5,
    "withLeavers": 8,
    "unclear": 5,
    "longRepairs": 2,
    "damaged": null,
    "missing": null,
    "alert": true
   },
   "healthRate": {
    "pct": 90.7,
    "healthy": 176,
    "total": 194
   },
   "unassigned90": 52,
   "monthlyRent": {
    "amount": 12050,
    "bars": [
     {
      "month": "2026-06",
      "label": "Jun",
      "amount": 12050
     },
     {
      "month": "2026-07",
      "label": "Jul",
      "amount": 12050
     },
     {
      "month": "2026-08",
      "label": "Aug",
      "amount": 12050
     },
     {
      "month": "2026-09",
      "label": "Sep",
      "amount": 12050
     },
     {
      "month": "2026-10",
      "label": "Oct",
      "amount": 12050
     },
     {
      "month": "2026-11",
      "label": "Nov",
      "amount": 12050
     }
    ]
   },
   "repairCost": {
    "amount": 33700,
    "bars": [
     {
      "month": "2026-04",
      "label": "Apr ’26",
      "amount": 2800
     },
     {
      "month": "2026-05",
      "label": "May",
      "amount": 4900
     },
     {
      "month": "2026-06",
      "label": "Jun",
      "amount": 6400
     },
     {
      "month": "2026-07",
      "label": "Jul",
      "amount": 0
     },
     {
      "month": "2026-08",
      "label": "Aug",
      "amount": 4300
     },
     {
      "month": "2026-09",
      "label": "Sep",
      "amount": 6000
     },
     {
      "month": "2026-10",
      "label": "Oct",
      "amount": 4800
     },
     {
      "month": "2026-11",
      "label": "Nov",
      "amount": 4500
     }
    ]
   }
  },
  "next30": {
   "joiners": [
    {
     "id": "j0",
     "name": "10 interns",
     "department": "Corporate Training",
     "joinsOn": "2026-12-03",
     "items": 0
    }
   ],
   "leavers": [
    {
     "id": "l0",
     "name": "Alok P.",
     "department": "Corporate Training",
     "leavesOn": "2026-12-02",
     "items": 2
    },
    {
     "id": "l1",
     "name": "Rohan D.",
     "department": "Sales Delivery",
     "leavesOn": "2026-12-21",
     "items": 3
    }
   ]
  },
  "byType": [
   {
    "id": "type-Laptop",
    "label": "Laptop",
    "total": 46,
    "inUse": 33,
    "spare": 4,
    "reserved": 0,
    "inRepair": 5,
    "withLeavers": 4
   },
   {
    "id": "type-Desktop PC",
    "label": "Desktop PC",
    "total": 5,
    "inUse": 4,
    "spare": 1,
    "reserved": 0,
    "inRepair": 0,
    "withLeavers": 0
   },
   {
    "id": "type-Monitor",
    "label": "Monitor",
    "total": 19,
    "inUse": 13,
    "spare": 4,
    "reserved": 0,
    "inRepair": 0,
    "withLeavers": 2
   },
   {
    "id": "type-Keyboard",
    "label": "Keyboard",
    "total": 9,
    "inUse": 1,
    "spare": 8,
    "reserved": 0,
    "inRepair": 0,
    "withLeavers": 0
   },
   {
    "id": "type-Mouse",
    "label": "Mouse",
    "total": 21,
    "inUse": 13,
    "spare": 8,
    "reserved": 0,
    "inRepair": 0,
    "withLeavers": 0
   },
   {
    "id": "type-Headset",
    "label": "Headset",
    "total": 16,
    "inUse": 10,
    "spare": 6,
    "reserved": 0,
    "inRepair": 0,
    "withLeavers": 0
   },
   {
    "id": "type-Cables",
    "label": "Cables",
    "total": 14,
    "inUse": 0,
    "spare": 14,
    "reserved": 0,
    "inRepair": 0,
    "withLeavers": 0
   },
   {
    "id": "type-Charger",
    "label": "Charger",
    "total": 17,
    "inUse": 13,
    "spare": 4,
    "reserved": 0,
    "inRepair": 0,
    "withLeavers": 0
   },
   {
    "id": "type-Mobile",
    "label": "Mobile",
    "total": 22,
    "inUse": 19,
    "spare": 2,
    "reserved": 0,
    "inRepair": 0,
    "withLeavers": 1
   },
   {
    "id": "type-SIM",
    "label": "SIM",
    "total": 25,
    "inUse": 19,
    "spare": 5,
    "reserved": 0,
    "inRepair": 0,
    "withLeavers": 1
   }
  ],
  "byDepartment": [
   {
    "id": "corporate-training",
    "label": "Corporate Training",
    "items": 64,
    "people": 18,
    "perPerson": 3.6,
    "inRepair": 2,
    "withLeavers": 4
   },
   {
    "id": "sales-delivery",
    "label": "Sales Delivery",
    "items": 50,
    "people": 12,
    "perPerson": 4.2,
    "inRepair": 1,
    "withLeavers": 3
   },
   {
    "id": "platform",
    "label": "Platform",
    "items": 15,
    "people": 4,
    "perPerson": 3.8,
    "inRepair": 1,
    "withLeavers": 1
   },
   {
    "id": "leadership",
    "label": "Leadership",
    "items": 9,
    "people": 4,
    "perPerson": 2.3,
    "inRepair": 1,
    "withLeavers": 0
   }
  ],
  "topHolders": [
   {
    "person": {
     "id": "Aarav S.",
     "name": "Aarav S.",
     "department": "Corporate Training"
    },
    "items": 6,
    "types": [
     "Laptop",
     "Monitor",
     "Mobile",
     "SIM",
     "Mouse",
     "Desktop PC"
    ]
   },
   {
    "person": {
     "id": "Divya G.",
     "name": "Divya G.",
     "department": "Corporate Training"
    },
    "items": 5,
    "types": [
     "Laptop",
     "Monitor",
     "Mobile",
     "SIM",
     "Charger"
    ]
   },
   {
    "person": {
     "id": "Isha V.",
     "name": "Isha V.",
     "department": "Sales Delivery"
    },
    "items": 5,
    "types": [
     "Laptop",
     "Mobile",
     "SIM",
     "Headset",
     "Charger"
    ]
   },
   {
    "person": {
     "id": "Pooja D.",
     "name": "Pooja D.",
     "department": "Platform"
    },
    "items": 5,
    "types": [
     "Laptop",
     "Mobile",
     "SIM",
     "Headset",
     "Charger"
    ]
   },
   {
    "person": {
     "id": "Riya G.",
     "name": "Riya G.",
     "department": "Corporate Training"
    },
    "items": 5,
    "types": [
     "Laptop",
     "Monitor",
     "Mobile",
     "SIM",
     "Mouse"
    ]
   },
   {
    "person": {
     "id": "Salman Q.",
     "name": "Salman Q.",
     "department": "Sales Delivery"
    },
    "items": 5,
    "types": [
     "Laptop",
     "Mobile",
     "SIM",
     "Mouse",
     "Headset"
    ]
   },
   {
    "person": {
     "id": "Vikram R.",
     "name": "Vikram R.",
     "department": "Corporate Training"
    },
    "items": 5,
    "types": [
     "Laptop",
     "Mobile",
     "SIM",
     "Headset",
     "Charger"
    ]
   },
   {
    "person": {
     "id": "Aditi R.",
     "name": "Aditi R.",
     "department": "Corporate Training"
    },
    "items": 4,
    "types": [
     "Laptop",
     "Headset",
     "Charger",
     "Desktop PC"
    ]
   },
   {
    "person": {
     "id": "Arjun N.",
     "name": "Arjun N.",
     "department": "Sales Delivery"
    },
    "items": 4,
    "types": [
     "Laptop",
     "Mobile",
     "SIM",
     "Charger"
    ]
   },
   {
    "person": {
     "id": "Asha M.",
     "name": "Asha M.",
     "department": "Sales Delivery"
    },
    "items": 4,
    "types": [
     "Laptop",
     "Mobile",
     "SIM",
     "Headset"
    ]
   },
   {
    "person": {
     "id": "Bhavna J.",
     "name": "Bhavna J.",
     "department": "Sales Delivery"
    },
    "items": 4,
    "types": [
     "Laptop",
     "Mobile",
     "SIM",
     "Mouse"
    ]
   },
   {
    "person": {
     "id": "Karan S.",
     "name": "Karan S.",
     "department": "Platform"
    },
    "items": 4,
    "types": [
     "Laptop",
     "Monitor",
     "Charger",
     "Keyboard"
    ]
   }
  ],
  "available": [
   {
    "type": "Laptop",
    "ready": 4,
    "checkFirst": 0
   },
   {
    "type": "Desktop PC",
    "ready": 1,
    "checkFirst": 0
   },
   {
    "type": "Monitor",
    "ready": 4,
    "checkFirst": 0
   },
   {
    "type": "Keyboard",
    "ready": 8,
    "checkFirst": 0
   },
   {
    "type": "Mouse",
    "ready": 8,
    "checkFirst": 0
   },
   {
    "type": "Headset",
    "ready": 6,
    "checkFirst": 0
   },
   {
    "type": "Cables",
    "ready": 14,
    "checkFirst": 0
   },
   {
    "type": "Charger",
    "ready": 4,
    "checkFirst": 0
   },
   {
    "type": "Mobile",
    "ready": 2,
    "checkFirst": 0
   },
   {
    "type": "SIM",
    "ready": 5,
    "checkFirst": 0
   }
  ],
  "attention": [
   {
    "assetId": "as4",
    "code": "TE-MS-001",
    "type": "Mouse",
    "reason": "UNCLEAR",
    "holder": {
     "id": "Aarav S.",
     "name": "Aarav S.",
     "department": "Corporate Training"
    },
    "since": "2026-05-27",
    "days": null
   },
   {
    "assetId": "as11",
    "code": "TE-MS-002",
    "type": "Mouse",
    "reason": "UNCLEAR",
    "holder": {
     "id": "Ananya K.",
     "name": "Ananya K.",
     "department": "Corporate Training"
    },
    "since": "2026-07-13",
    "days": null
   },
   {
    "assetId": "as12",
    "code": "TE-LAP-005",
    "type": "Laptop",
    "reason": "IN_REPAIR",
    "holder": {
     "id": "Arjun N.",
     "name": "Arjun N.",
     "department": "Sales Delivery"
    },
    "since": "2025-11-22",
    "days": 17
   },
   {
    "assetId": "as26",
    "code": "TE-LAP-009",
    "type": "Laptop",
    "reason": "IN_REPAIR",
    "holder": {
     "id": "Deepa S.",
     "name": "Deepa S.",
     "department": "Leadership"
    },
    "since": "2025-12-15",
    "days": 6
   },
   {
    "assetId": "as40",
    "code": "TE-LAP-014",
    "type": "Laptop",
    "reason": "UNCLEAR",
    "holder": {
     "id": "Isha V.",
     "name": "Isha V.",
     "department": "Sales Delivery"
    },
    "since": "2026-05-25",
    "days": null
   },
   {
    "assetId": "as55",
    "code": "TE-KB-001",
    "type": "Keyboard",
    "reason": "UNCLEAR",
    "holder": {
     "id": "Karan S.",
     "name": "Karan S.",
     "department": "Platform"
    },
    "since": "2026-05-15",
    "days": null
   },
   {
    "assetId": "as61",
    "code": "TE-LAP-020",
    "type": "Laptop",
    "reason": "IN_REPAIR",
    "holder": {
     "id": "Manish R.",
     "name": "Manish R.",
     "department": "Corporate Training"
    },
    "since": "2026-02-02",
    "days": 4
   },
   {
    "assetId": "as95",
    "code": "TE-LAP-031",
    "type": "Laptop",
    "reason": "IN_REPAIR",
    "holder": {
     "id": "Riya G.",
     "name": "Riya G.",
     "department": "Corporate Training"
    },
    "since": "2025-10-12",
    "days": 2
   },
   {
    "assetId": "as112",
    "code": "TE-LAP-035",
    "type": "Laptop",
    "reason": "IN_REPAIR",
    "holder": {
     "id": "Sneha L.",
     "name": "Sneha L.",
     "department": "Platform"
    },
    "since": "2025-11-11",
    "days": 21
   },
   {
    "assetId": "as131",
    "code": "TE-LAP-039",
    "type": "Laptop",
    "reason": "WITH_LEAVER",
    "holder": {
     "id": "Rohan D.",
     "name": "Rohan D.",
     "department": "Sales Delivery"
    },
    "since": "2025-12-27",
    "days": 38
   },
   {
    "assetId": "as132",
    "code": "TE-MOB-020",
    "type": "Mobile",
    "reason": "WITH_LEAVER",
    "holder": {
     "id": "Rohan D.",
     "name": "Rohan D.",
     "department": "Sales Delivery"
    },
    "since": "2026-04-06",
    "days": 38
   },
   {
    "assetId": "as133",
    "code": "TE-SIM-020",
    "type": "SIM",
    "reason": "WITH_LEAVER",
    "holder": {
     "id": "Rohan D.",
     "name": "Rohan D.",
     "department": "Sales Delivery"
    },
    "since": "2026-04-06",
    "days": 38
   },
   {
    "assetId": "as134",
    "code": "TE-LAP-040",
    "type": "Laptop",
    "reason": "WITH_LEAVER",
    "holder": {
     "id": "Shreya M.",
     "name": "Shreya M.",
     "department": "Corporate Training"
    },
    "since": "2026-01-13",
    "days": 21
   },
   {
    "assetId": "as135",
    "code": "TE-MON-014",
    "type": "Monitor",
    "reason": "WITH_LEAVER",
    "holder": {
     "id": "Shreya M.",
     "name": "Shreya M.",
     "department": "Corporate Training"
    },
    "since": "2026-04-23",
    "days": 21
   },
   {
    "assetId": "as136",
    "code": "TE-LAP-041",
    "type": "Laptop",
    "reason": "WITH_LEAVER",
    "holder": {
     "id": "Nitin G.",
     "name": "Nitin G.",
     "department": "Platform"
    },
    "since": "2026-01-25",
    "days": 9
   },
   {
    "assetId": "as137",
    "code": "TE-LAP-042",
    "type": "Laptop",
    "reason": "WITH_LEAVER",
    "holder": {
     "id": "Alok P.",
     "name": "Alok P.",
     "department": "Corporate Training"
    },
    "since": "2025-12-13",
    "days": 52
   },
   {
    "assetId": "as138",
    "code": "TE-MON-015",
    "type": "Monitor",
    "reason": "WITH_LEAVER",
    "holder": {
     "id": "Alok P.",
     "name": "Alok P.",
     "department": "Corporate Training"
    },
    "since": "2026-03-23",
    "days": 52
   }
  ],
  "repairsByMonth": [
   {
    "month": "2026-04",
    "label": "Apr ’26",
    "count": 2,
    "cost": 2800
   },
   {
    "month": "2026-05",
    "label": "May",
    "count": 2,
    "cost": 4900
   },
   {
    "month": "2026-06",
    "label": "Jun",
    "count": 2,
    "cost": 6400
   },
   {
    "month": "2026-07",
    "label": "Jul",
    "count": 0,
    "cost": 0
   },
   {
    "month": "2026-08",
    "label": "Aug",
    "count": 2,
    "cost": 4300
   },
   {
    "month": "2026-09",
    "label": "Sep",
    "count": 2,
    "cost": 6000
   },
   {
    "month": "2026-10",
    "label": "Oct",
    "count": 5,
    "cost": 4800
   },
   {
    "month": "2026-11",
    "label": "Nov",
    "count": 3,
    "cost": 4500
   }
  ],
  "ageByType": [
   {
    "type": "Laptop",
    "buckets": [
     4,
     12,
     16,
     11,
     2,
     1
    ]
   },
   {
    "type": "Desktop PC",
    "buckets": [
     3,
     0,
     0,
     2,
     0,
     0
    ]
   },
   {
    "type": "Monitor",
    "buckets": [
     7,
     7,
     5,
     0,
     0,
     0
    ]
   },
   {
    "type": "Keyboard",
    "buckets": [
     3,
     3,
     3,
     0,
     0,
     0
    ]
   },
   {
    "type": "Mouse",
    "buckets": [
     8,
     4,
     8,
     1,
     0,
     0
    ]
   },
   {
    "type": "Headset",
    "buckets": [
     1,
     8,
     5,
     2,
     0,
     0
    ]
   },
   {
    "type": "Cables",
    "buckets": [
     3,
     5,
     6,
     0,
     0,
     0
    ]
   },
   {
    "type": "Charger",
    "buckets": [
     3,
     7,
     7,
     0,
     0,
     0
    ]
   },
   {
    "type": "Mobile",
    "buckets": [
     5,
     5,
     8,
     3,
     0,
     1
    ]
   },
   {
    "type": "SIM",
    "buckets": [
     8,
     7,
     7,
     2,
     0,
     1
    ]
   }
  ],
  "repairsPer10ByAge": [
   {
    "bucket": "Under 1 y",
    "items": 4,
    "repairs": 0,
    "per10": 0
   },
   {
    "bucket": "1–2 y",
    "items": 12,
    "repairs": 4,
    "per10": 3.3
   },
   {
    "bucket": "2–3 y",
    "items": 16,
    "repairs": 4,
    "per10": 2.5
   },
   {
    "bucket": "3–4 y",
    "items": 11,
    "repairs": 10,
    "per10": 9.1
   },
   {
    "bucket": "Over 4 y",
    "items": 2,
    "repairs": 1,
    "per10": 5
   }
  ],
  "configurations": [
   {
    "type": "SIM",
    "config": "Jio Postpaid ₹399",
    "count": 19
   },
   {
    "type": "Mouse",
    "config": "Logitech B100 · Wired",
    "count": 14
   },
   {
    "type": "Charger",
    "config": "HP 65W USB-C · 65W",
    "count": 12
   },
   {
    "type": "Laptop",
    "config": "HP EliteBook 840 G6 · i7 8th gen · 16 GB · 512 GB SSD",
    "count": 10
   },
   {
    "type": "Laptop",
    "config": "Dell Latitude 3410 · i5 10th gen · 8 GB · 256 GB SSD",
    "count": 10
   },
   {
    "type": "Headset",
    "config": "Jabra Evolve 20 · Bluetooth",
    "count": 9
   },
   {
    "type": "Monitor",
    "config": "Dell P2422H 24\" · 24\" · Full HD",
    "count": 8
   },
   {
    "type": "Headset",
    "config": "Jabra Evolve 20 · Wired USB",
    "count": 7
   },
   {
    "type": "Mobile",
    "config": "Honor 8X",
    "count": 7
   },
   {
    "type": "Mobile",
    "config": "Honor A14",
    "count": 6
   },
   {
    "type": "SIM",
    "config": "Airtel Postpaid ₹399",
    "count": 6
   },
   {
    "type": "Laptop",
    "config": "Lenovo IdeaPad 3 · i3 11th gen · 8 GB · 256 GB SSD",
    "count": 6
   },
   {
    "type": "Mobile",
    "config": "Samsung 8X",
    "count": 5
   },
   {
    "type": "Laptop",
    "config": "Lenovo ThinkPad E14 G4 · i5 12th gen · 16 GB · 512 GB SSD",
    "count": 5
   },
   {
    "type": "Charger",
    "config": "HP 65W USB-C · 90W",
    "count": 5
   }
  ],
  "lifecycle": {
   "byYear": [
    {
     "year": "FY 21–22",
     "bought": 0,
     "rented": 0,
     "left": 7
    },
    {
     "year": "FY 22–23",
     "bought": 9,
     "rented": 0,
     "left": 9
    },
    {
     "year": "FY 23–24",
     "bought": 26,
     "rented": 0,
     "left": 7
    },
    {
     "year": "FY 24–25",
     "bought": 69,
     "rented": 3,
     "left": 7
    },
    {
     "year": "FY 25–26",
     "bought": 52,
     "rented": 6,
     "left": 6
    },
    {
     "year": "FY 26–27",
     "bought": 25,
     "rented": 1,
     "left": 5
    }
   ],
   "whyLeft": [
    {
     "reason": "Scrapped",
     "count": 3
    },
    {
     "reason": "Sold",
     "count": 1
    },
    {
     "reason": "Lost or stolen",
     "count": 1
    }
   ],
   "movesByMonth": [
    {
     "month": "2026-04",
     "label": "Apr ’26",
     "given": 6,
     "returned": 3
    },
    {
     "month": "2026-05",
     "label": "May",
     "given": 5,
     "returned": 5
    },
    {
     "month": "2026-06",
     "label": "Jun",
     "given": 6,
     "returned": 4
    },
    {
     "month": "2026-07",
     "label": "Jul",
     "given": 9,
     "returned": 5
    },
    {
     "month": "2026-08",
     "label": "Aug",
     "given": 6,
     "returned": 5
    },
    {
     "month": "2026-09",
     "label": "Sep",
     "given": 4,
     "returned": 3
    },
    {
     "month": "2026-10",
     "label": "Oct",
     "given": 4,
     "returned": 4
    },
    {
     "month": "2026-11",
     "label": "Nov",
     "given": 6,
     "returned": 4
    }
   ]
  },
  "money": {
   "valueByType": [
    {
     "type": "Laptop",
     "bought": 2531200,
     "rentYear": 90000
    },
    {
     "type": "Desktop PC",
     "bought": 438000,
     "rentYear": null
    },
    {
     "type": "Monitor",
     "bought": 117600,
     "rentYear": 54600
    },
    {
     "type": "Keyboard",
     "bought": 5850,
     "rentYear": null
    },
    {
     "type": "Mouse",
     "bought": 9450,
     "rentYear": null
    },
    {
     "type": "Headset",
     "bought": 51200,
     "rentYear": null
    },
    {
     "type": "Cables",
     "bought": 8400,
     "rentYear": null
    },
    {
     "type": "Charger",
     "bought": 40800,
     "rentYear": null
    },
    {
     "type": "Mobile",
     "bought": 319000,
     "rentYear": null
    },
    {
     "type": "SIM",
     "bought": null,
     "rentYear": null
    }
   ],
   "rentByMonth": [
    {
     "month": "2026-04",
     "label": "Apr ’26",
     "amount": 11400
    },
    {
     "month": "2026-05",
     "label": "May",
     "amount": 12050
    },
    {
     "month": "2026-06",
     "label": "Jun",
     "amount": 12050
    },
    {
     "month": "2026-07",
     "label": "Jul",
     "amount": 12050
    },
    {
     "month": "2026-08",
     "label": "Aug",
     "amount": 12050
    },
    {
     "month": "2026-09",
     "label": "Sep",
     "amount": 12050
    },
    {
     "month": "2026-10",
     "label": "Oct",
     "amount": 12050
    },
    {
     "month": "2026-11",
     "label": "Nov",
     "amount": 12050
    }
   ],
   "rentVsBuy": {
    "rented": {
     "items": 10,
     "rentYear": 144600
    },
    "owned": {
     "items": 184,
     "value": 3521500
    }
   },
   "byVendor": [
    {
     "vendor": "Amazon Business",
     "bought": 101,
     "rented": 0
    },
    {
     "vendor": "Croma Business",
     "bought": 46,
     "rented": 0
    },
    {
     "vendor": "Jio Business",
     "bought": 20,
     "rented": 0
    },
    {
     "vendor": "Dell direct",
     "bought": 9,
     "rented": 0
    },
    {
     "vendor": "VRN Rentals",
     "bought": 0,
     "rented": 7
    },
    {
     "vendor": "Local reseller (Pune)",
     "bought": 7,
     "rented": 0
    },
    {
     "vendor": "DAD Rentals",
     "bought": 0,
     "rented": 3
    },
    {
     "vendor": "Apple reseller (Pune)",
     "bought": 1,
     "rented": 0
    }
   ]
  },
  "handledByAdmin": [
   {
    "actor": "Sneha L.",
    "given": 26,
    "taken": 21,
    "repairs": 14
   },
   {
    "actor": "Ravi K.",
    "given": 20,
    "taken": 12,
    "repairs": 4
   }
  ],
  "completeness": [
   {
    "field": "holderLinked",
    "label": "Holder linked to a person",
    "filled": 189,
    "total": 194
   },
   {
    "field": "assetCode",
    "label": "Asset tag",
    "filled": 192,
    "total": 194
   },
   {
    "field": "brandModel",
    "label": "Company and model",
    "filled": 192,
    "total": 194
   },
   {
    "field": "acquiredOn",
    "label": "Purchase or rent date",
    "filled": 191,
    "total": 194
   },
   {
    "field": "serial",
    "label": "Serial number",
    "filled": 194,
    "total": 194
   },
   {
    "field": "vendor",
    "label": "Vendor",
    "filled": 194,
    "total": 194
   }
  ],
  "needsSchema": [
   "damaged",
   "missing",
   "condition",
   "company",
   "problemCategory",
   "laptopTiers",
   "structuredSpecs",
   "forms"
  ],
  "assumptions": {
   "waitingAlertDays": 3,
   "unassignedDays": 90,
   "longRepairDays": 14
  }
 },
 "register": {
  "view": "person",
  "assets": [
   {
    "id": "as0",
    "code": "TE-LAP-001",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Vostro 3520",
    "specification": "i5 12th gen · 16 GB · 512 GB SSD",
    "serial": "LAP4NBB9",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-12-01",
    "cost": 59300,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aarav S.",
     "name": "Aarav S.",
     "department": "Corporate Training"
    },
    "since": "2026-01-13",
    "allocationId": "al0",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as1",
    "code": "TE-MON-001",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell 22MP410",
    "specification": null,
    "serial": "MON2VQTV",
    "ownership": "RENTED",
    "vendor": "VRN Rentals",
    "acquiredOn": "2025-09-01",
    "cost": null,
    "rent": 650,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aarav S.",
     "name": "Aarav S.",
     "department": "Corporate Training"
    },
    "since": "2025-12-08",
    "allocationId": "al1",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as2",
    "code": "TE-MOB-001",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor A14",
    "specification": null,
    "serial": "MOB1D0A8",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-08-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aarav S.",
     "name": "Aarav S.",
     "department": "Corporate Training"
    },
    "since": "2026-08-31",
    "allocationId": "al2",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as3",
    "code": "TE-SIM-001",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Airtel Postpaid ₹399",
    "specification": null,
    "serial": "SIM3DBC8",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2025-08-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aarav S.",
     "name": "Aarav S.",
     "department": "Corporate Training"
    },
    "since": "2026-09-20",
    "allocationId": "al3",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as4",
    "code": "TE-MS-001",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS3CAHI",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-11-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aarav S.",
     "name": "Aarav S.",
     "department": "Corporate Training"
    },
    "since": "2026-05-27",
    "allocationId": "al4",
    "openRepairId": null,
    "unclear": true,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as5",
    "code": "TE-LAP-002",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP ZBook 17 G4",
    "specification": "i7 7th gen · 32 GB · 512 GB SSD",
    "serial": "LAPV2Q4",
    "ownership": "RENTED",
    "vendor": "DAD Rentals",
    "acquiredOn": "2026-03-01",
    "cost": null,
    "rent": 2500,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aditi R.",
     "name": "Aditi R.",
     "department": "Corporate Training"
    },
    "since": "2025-09-21",
    "allocationId": "al5",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as6",
    "code": "TE-HS-001",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS20BXI",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2022-08-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aditi R.",
     "name": "Aditi R.",
     "department": "Corporate Training"
    },
    "since": "2026-09-12",
    "allocationId": "al6",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as7",
    "code": "—",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH19ZO2",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2023-01-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aditi R.",
     "name": "Aditi R.",
     "department": "Corporate Training"
    },
    "since": "2025-12-05",
    "allocationId": "al7",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as8",
    "code": "TE-LAP-003",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP ProBook 440 G8",
    "specification": "i5 11th gen · 16 GB · 512 GB SSD",
    "serial": "LAP33N77",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-08-01",
    "cost": 66200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Akash P.",
     "name": "Akash P.",
     "department": "Corporate Training"
    },
    "since": "2026-06-12",
    "allocationId": "al8",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as9",
    "code": "TE-MON-002",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "LG 22MP410",
    "specification": null,
    "serial": "MON3NVIS",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-07-01",
    "cost": 9800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Akash P.",
     "name": "Akash P.",
     "department": "Corporate Training"
    },
    "since": "2026-10-23",
    "allocationId": "al9",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as10",
    "code": "TE-LAP-004",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · storage unknown",
    "serial": "LAP2TD7U",
    "ownership": "OWNED",
    "vendor": "Dell direct",
    "acquiredOn": "2023-01-01",
    "cost": 57000,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Ananya K.",
     "name": "Ananya K.",
     "department": "Corporate Training"
    },
    "since": "2026-04-26",
    "allocationId": "al10",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as11",
    "code": "TE-MS-002",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "HP B100",
    "specification": null,
    "serial": "MS47NMZ",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-06-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Ananya K.",
     "name": "Ananya K.",
     "department": "Corporate Training"
    },
    "since": "2026-07-13",
    "allocationId": "al11",
    "openRepairId": null,
    "unclear": true,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as12",
    "code": "TE-LAP-005",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAP15RK3",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2023-04-01",
    "cost": 83300,
    "rent": null,
    "status": "IN_REPAIR",
    "state": "IN_REPAIR",
    "holder": {
     "id": "Arjun N.",
     "name": "Arjun N.",
     "department": "Sales Delivery"
    },
    "since": "2025-11-22",
    "allocationId": "al12",
    "openRepairId": "rp12",
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as13",
    "code": "TE-MOB-002",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Samsung A14",
    "specification": null,
    "serial": "MOB2JVVL",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-10-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Arjun N.",
     "name": "Arjun N.",
     "department": "Sales Delivery"
    },
    "since": "2025-11-07",
    "allocationId": "al13",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as14",
    "code": "TE-SIM-002",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM2NZX3",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": null,
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Arjun N.",
     "name": "Arjun N.",
     "department": "Sales Delivery"
    },
    "since": "2026-07-10",
    "allocationId": "al14",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as15",
    "code": "TE-CH-002",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH215B3",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2022-12-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Arjun N.",
     "name": "Arjun N.",
     "department": "Sales Delivery"
    },
    "since": "2026-05-31",
    "allocationId": "al15",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as16",
    "code": "TE-LAP-006",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAP4T2WY",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2022-08-01",
    "cost": 78900,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Asha M.",
     "name": "Asha M.",
     "department": "Sales Delivery"
    },
    "since": "2025-05-21",
    "allocationId": "al16",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as17",
    "code": "TE-MOB-003",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Samsung 8X",
    "specification": null,
    "serial": "MOB3P6P4",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2026-07-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Asha M.",
     "name": "Asha M.",
     "department": "Sales Delivery"
    },
    "since": "2026-02-23",
    "allocationId": "al17",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as18",
    "code": "TE-SIM-003",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM3Z9N4",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2022-07-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Asha M.",
     "name": "Asha M.",
     "department": "Sales Delivery"
    },
    "since": "2026-09-17",
    "allocationId": "al18",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as19",
    "code": "TE-HS-002",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS2DZTV",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2022-10-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Asha M.",
     "name": "Asha M.",
     "department": "Sales Delivery"
    },
    "since": "2026-01-10",
    "allocationId": "al19",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as20",
    "code": "TE-LAP-007",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 5490",
    "specification": "i5 8th gen · 8 GB · 1 TB HDD",
    "serial": "LAP1O1U9",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2021-12-01",
    "cost": 47900,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Bhavna J.",
     "name": "Bhavna J.",
     "department": "Sales Delivery"
    },
    "since": "2025-10-04",
    "allocationId": "al20",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as21",
    "code": "TE-MOB-004",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor A14",
    "specification": null,
    "serial": "MOB464Z1",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2022-10-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Bhavna J.",
     "name": "Bhavna J.",
     "department": "Sales Delivery"
    },
    "since": "2026-11-08",
    "allocationId": "al21",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as22",
    "code": "TE-SIM-004",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIMLKKO",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2024-10-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Bhavna J.",
     "name": "Bhavna J.",
     "department": "Sales Delivery"
    },
    "since": "2026-04-26",
    "allocationId": "al22",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as23",
    "code": "TE-MS-003",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MSWCST",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2023-03-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Bhavna J.",
     "name": "Bhavna J.",
     "department": "Sales Delivery"
    },
    "since": "2026-10-07",
    "allocationId": "al23",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as24",
    "code": "TE-LAP-008",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Vostro 3520",
    "specification": "i5 12th gen · 16 GB · 512 GB SSD",
    "serial": "LAP3FN5D",
    "ownership": "OWNED",
    "vendor": "Dell direct",
    "acquiredOn": "2025-05-01",
    "cost": 52800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Chirag D.",
     "name": "Chirag D.",
     "department": "Platform"
    },
    "since": "2026-04-03",
    "allocationId": "al24",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as25",
    "code": "TE-CH-003",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH34TDO",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-06-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Chirag D.",
     "name": "Chirag D.",
     "department": "Platform"
    },
    "since": "2026-10-21",
    "allocationId": "al25",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as26",
    "code": "TE-LAP-009",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 5490",
    "specification": "i5 8th gen · 8 GB · storage unknown",
    "serial": "LAP27EZP",
    "ownership": "OWNED",
    "vendor": "Dell direct",
    "acquiredOn": "2022-03-01",
    "cost": 50200,
    "rent": null,
    "status": "IN_REPAIR",
    "state": "IN_REPAIR",
    "holder": {
     "id": "Deepa S.",
     "name": "Deepa S.",
     "department": "Leadership"
    },
    "since": "2025-12-15",
    "allocationId": "al26",
    "openRepairId": "rp26",
    "unclear": true,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as27",
    "code": "TE-MON-003",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell 22MP410",
    "specification": null,
    "serial": "MON3NRTO",
    "ownership": "RENTED",
    "vendor": "VRN Rentals",
    "acquiredOn": "2026-02-01",
    "cost": null,
    "rent": 650,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Deepa S.",
     "name": "Deepa S.",
     "department": "Leadership"
    },
    "since": "2026-11-09",
    "allocationId": "al27",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as28",
    "code": "TE-LAP-010",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP4HHXQ",
    "ownership": "OWNED",
    "vendor": "Dell direct",
    "acquiredOn": "2024-07-01",
    "cost": 55300,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Dev T.",
     "name": "Dev T.",
     "department": "Corporate Training"
    },
    "since": "2026-07-25",
    "allocationId": "al28",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as29",
    "code": "TE-MS-004",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS4GQEN",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-05-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Dev T.",
     "name": "Dev T.",
     "department": "Corporate Training"
    },
    "since": "2026-10-01",
    "allocationId": "al29",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as30",
    "code": "TE-HS-003",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS1230L",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-09-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Dev T.",
     "name": "Dev T.",
     "department": "Corporate Training"
    },
    "since": "2025-11-22",
    "allocationId": "al30",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as31",
    "code": "TE-LAP-011",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo ThinkPad E14 G4",
    "specification": "i5 12th gen · 16 GB · 512 GB SSD",
    "serial": "LAP3YLQB",
    "ownership": "OWNED",
    "vendor": "Local reseller (Pune)",
    "acquiredOn": "2025-09-01",
    "cost": 65000,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Divya G.",
     "name": "Divya G.",
     "department": "Corporate Training"
    },
    "since": "2026-04-09",
    "allocationId": "al31",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as32",
    "code": "TE-MON-004",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "LG P2422H 24\"",
    "specification": null,
    "serial": "MON1970K",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-03-01",
    "cost": 9800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Divya G.",
     "name": "Divya G.",
     "department": "Corporate Training"
    },
    "since": "2026-03-05",
    "allocationId": "al32",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as33",
    "code": "TE-MOB-005",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor A14",
    "specification": null,
    "serial": "MOB4PVSD",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": null,
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Divya G.",
     "name": "Divya G.",
     "department": "Corporate Training"
    },
    "since": "2026-04-16",
    "allocationId": "al33",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as34",
    "code": "TE-SIM-005",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM59Y3H",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2026-01-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Divya G.",
     "name": "Divya G.",
     "department": "Corporate Training"
    },
    "since": "2026-09-15",
    "allocationId": "al34",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as35",
    "code": "TE-CH-004",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH2UFG4",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2022-12-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Divya G.",
     "name": "Divya G.",
     "department": "Corporate Training"
    },
    "since": "2025-11-04",
    "allocationId": "al35",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as36",
    "code": "TE-LAP-012",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAP11OFT",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2022-03-01",
    "cost": 71700,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Farhan A.",
     "name": "Farhan A.",
     "department": "Corporate Training"
    },
    "since": "2026-09-22",
    "allocationId": "al36",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as37",
    "code": "TE-LAP-013",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo IdeaPad 3",
    "specification": "i3 11th gen · 8 GB · 256 GB SSD",
    "serial": "LAPW8LS",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-08-01",
    "cost": 40600,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Gaurav L.",
     "name": "Gaurav L.",
     "department": "Corporate Training"
    },
    "since": "2026-03-08",
    "allocationId": "al37",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as38",
    "code": "TE-MON-005",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell P2422H 24\"",
    "specification": null,
    "serial": "MON4V96G",
    "ownership": "RENTED",
    "vendor": "VRN Rentals",
    "acquiredOn": "2026-01-01",
    "cost": null,
    "rent": 650,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Gaurav L.",
     "name": "Gaurav L.",
     "department": "Corporate Training"
    },
    "since": "2026-03-23",
    "allocationId": "al38",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as39",
    "code": "TE-MS-005",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "HP B100",
    "specification": null,
    "serial": "MS5BPB5",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-05-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Gaurav L.",
     "name": "Gaurav L.",
     "department": "Corporate Training"
    },
    "since": "2026-06-24",
    "allocationId": "al39",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as40",
    "code": "TE-LAP-014",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAP53JAI",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2022-01-01",
    "cost": 74200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Isha V.",
     "name": "Isha V.",
     "department": "Sales Delivery"
    },
    "since": "2026-05-25",
    "allocationId": "al40",
    "openRepairId": null,
    "unclear": true,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as41",
    "code": "TE-MOB-006",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Samsung 8X",
    "specification": null,
    "serial": "MOB44JA8",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2026-07-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Isha V.",
     "name": "Isha V.",
     "department": "Sales Delivery"
    },
    "since": "2026-09-07",
    "allocationId": "al41",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as42",
    "code": "TE-SIM-006",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM2NHZB",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2026-02-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Isha V.",
     "name": "Isha V.",
     "department": "Sales Delivery"
    },
    "since": "2026-01-01",
    "allocationId": "al42",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as43",
    "code": "TE-HS-004",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS3H7RH",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-11-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Isha V.",
     "name": "Isha V.",
     "department": "Sales Delivery"
    },
    "since": "2026-02-13",
    "allocationId": "al43",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as44",
    "code": "TE-CH-005",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH47CSX",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-08-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Isha V.",
     "name": "Isha V.",
     "department": "Sales Delivery"
    },
    "since": "2025-11-06",
    "allocationId": "al44",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as45",
    "code": "TE-LAP-015",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo IdeaPad 3",
    "specification": "i3 11th gen · 8 GB · 256 GB SSD",
    "serial": "LAP3336B",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-11-01",
    "cost": 34800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Jatin B.",
     "name": "Jatin B.",
     "department": "Sales Delivery"
    },
    "since": "2025-10-24",
    "allocationId": "al45",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as46",
    "code": "TE-MOB-007",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor A14",
    "specification": null,
    "serial": "MOB18COF",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2022-11-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Jatin B.",
     "name": "Jatin B.",
     "department": "Sales Delivery"
    },
    "since": "2025-11-16",
    "allocationId": "al46",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as47",
    "code": "TE-SIM-007",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM4BTM9",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2024-12-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Jatin B.",
     "name": "Jatin B.",
     "department": "Sales Delivery"
    },
    "since": "2025-10-20",
    "allocationId": "al47",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as48",
    "code": "—",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAP3Y3I3",
    "ownership": "OWNED",
    "vendor": "Local reseller (Pune)",
    "acquiredOn": "2022-06-01",
    "cost": 75200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Kavya N.",
     "name": "Kavya N.",
     "department": "Sales Delivery"
    },
    "since": "2026-10-13",
    "allocationId": "al48",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as49",
    "code": "TE-MOB-008",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor A14",
    "specification": null,
    "serial": "MOB16FJW",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-05-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Kavya N.",
     "name": "Kavya N.",
     "department": "Sales Delivery"
    },
    "since": "2026-10-03",
    "allocationId": "al49",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as50",
    "code": "TE-SIM-008",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM1ZIDC",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2024-09-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Kavya N.",
     "name": "Kavya N.",
     "department": "Sales Delivery"
    },
    "since": "2026-07-04",
    "allocationId": "al50",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as51",
    "code": "TE-MS-006",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS58GG3",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-11-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Kavya N.",
     "name": "Kavya N.",
     "department": "Sales Delivery"
    },
    "since": "2026-04-03",
    "allocationId": "al51",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as52",
    "code": "TE-LAP-017",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo ThinkPad E14 G4",
    "specification": "i5 12th gen · 16 GB · 512 GB SSD",
    "serial": "LAP371VH",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2026-03-01",
    "cost": 69100,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Karan S.",
     "name": "Karan S.",
     "department": "Platform"
    },
    "since": "2026-03-08",
    "allocationId": "al52",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as53",
    "code": "TE-MON-006",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "LG 22MP410",
    "specification": null,
    "serial": "MON1XF5N",
    "ownership": "RENTED",
    "vendor": "VRN Rentals",
    "acquiredOn": "2026-05-01",
    "cost": null,
    "rent": 650,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Karan S.",
     "name": "Karan S.",
     "department": "Platform"
    },
    "since": "2026-07-13",
    "allocationId": "al53",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as54",
    "code": "TE-CH-006",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH4TI8B",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-07-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Karan S.",
     "name": "Karan S.",
     "department": "Platform"
    },
    "since": "2026-06-03",
    "allocationId": "al54",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as55",
    "code": "TE-KB-001",
    "typeId": "type-Keyboard",
    "type": "Keyboard",
    "brandModel": "Logitech K120",
    "specification": null,
    "serial": "KB3BA37",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-07-01",
    "cost": 650,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Karan S.",
     "name": "Karan S.",
     "department": "Platform"
    },
    "since": "2026-05-15",
    "allocationId": "al55",
    "openRepairId": null,
    "unclear": true,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as56",
    "code": "TE-LAP-018",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP4XZT0",
    "ownership": "OWNED",
    "vendor": "Dell direct",
    "acquiredOn": "2024-08-01",
    "cost": 47400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Kiran V.",
     "name": "Kiran V.",
     "department": "Leadership"
    },
    "since": "2026-03-21",
    "allocationId": "al56",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as57",
    "code": "TE-HS-005",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS3HV9W",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-09-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Kiran V.",
     "name": "Kiran V.",
     "department": "Leadership"
    },
    "since": "2026-11-07",
    "allocationId": "al57",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as58",
    "code": "TE-LAP-019",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 5490",
    "specification": "i5 8th gen · 8 GB · 1 TB HDD",
    "serial": "LAP3KYEI",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2022-01-01",
    "cost": 50800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Komal P.",
     "name": "Komal P.",
     "department": "Corporate Training"
    },
    "since": "2025-05-24",
    "allocationId": "al58",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as59",
    "code": "TE-MON-007",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell 22MP410",
    "specification": null,
    "serial": "MON17USS",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-05-01",
    "cost": 9800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Komal P.",
     "name": "Komal P.",
     "department": "Corporate Training"
    },
    "since": "2026-10-15",
    "allocationId": "al59",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as60",
    "code": "TE-MS-007",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS45I6F",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2023-02-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Komal P.",
     "name": "Komal P.",
     "department": "Corporate Training"
    },
    "since": "2026-11-01",
    "allocationId": "al60",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as61",
    "code": "TE-LAP-020",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAP2E7UH",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": null,
    "cost": 70900,
    "rent": null,
    "status": "IN_REPAIR",
    "state": "IN_REPAIR",
    "holder": {
     "id": "Manish R.",
     "name": "Manish R.",
     "department": "Corporate Training"
    },
    "since": "2026-02-02",
    "allocationId": "al61",
    "openRepairId": "rp61",
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as62",
    "code": "TE-CH-007",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH14SFD",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-09-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Manish R.",
     "name": "Manish R.",
     "department": "Corporate Training"
    },
    "since": "2026-09-09",
    "allocationId": "al62",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as63",
    "code": "TE-LAP-021",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP ProBook 440 G8",
    "specification": "i5 11th gen · 16 GB · 512 GB SSD",
    "serial": "LAP2H7OD",
    "ownership": "OWNED",
    "vendor": "Local reseller (Pune)",
    "acquiredOn": "2025-03-01",
    "cost": 65200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Meena R.",
     "name": "Meena R.",
     "department": "Corporate Training"
    },
    "since": "2025-07-18",
    "allocationId": "al63",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as64",
    "code": "TE-MON-008",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell P2422H 24\"",
    "specification": null,
    "serial": "MON3R8NM",
    "ownership": "RENTED",
    "vendor": "VRN Rentals",
    "acquiredOn": "2025-09-01",
    "cost": null,
    "rent": 650,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Meena R.",
     "name": "Meena R.",
     "department": "Corporate Training"
    },
    "since": "2026-06-06",
    "allocationId": "al64",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as65",
    "code": "TE-MOB-009",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Samsung 8X",
    "specification": null,
    "serial": "MOB2LOV5",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-07-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Meena R.",
     "name": "Meena R.",
     "department": "Corporate Training"
    },
    "since": "2025-10-20",
    "allocationId": "al65",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as66",
    "code": "TE-SIM-009",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM3MBSE",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2025-11-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Meena R.",
     "name": "Meena R.",
     "department": "Corporate Training"
    },
    "since": "2026-10-15",
    "allocationId": "al66",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as67",
    "code": "TE-LAP-022",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo ThinkPad E14 G4",
    "specification": "i5 12th gen · 16 GB · 512 GB SSD",
    "serial": "LAP4FQ6K",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2026-05-01",
    "cost": 65700,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Meera J.",
     "name": "Meera J.",
     "department": "Corporate Training"
    },
    "since": "2025-09-27",
    "allocationId": "al67",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as68",
    "code": "TE-MS-008",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS56AUZ",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-03-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Meera J.",
     "name": "Meera J.",
     "department": "Corporate Training"
    },
    "since": "2026-05-29",
    "allocationId": "al68",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as69",
    "code": "TE-HS-006",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS1LKUI",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-09-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Meera J.",
     "name": "Meera J.",
     "department": "Corporate Training"
    },
    "since": "2026-11-05",
    "allocationId": "al69",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as70",
    "code": "TE-LAP-023",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP ZBook 17 G4",
    "specification": "i7 7th gen · 32 GB · 512 GB SSD",
    "serial": "LAP4SS57",
    "ownership": "RENTED",
    "vendor": "DAD Rentals",
    "acquiredOn": "2025-03-01",
    "cost": null,
    "rent": 2500,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Mohit C.",
     "name": "Mohit C.",
     "department": "Sales Delivery"
    },
    "since": "2026-08-18",
    "allocationId": "al70",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as71",
    "code": "TE-MOB-010",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Samsung 8X",
    "specification": null,
    "serial": "MOB11V2I",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-09-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Mohit C.",
     "name": "Mohit C.",
     "department": "Sales Delivery"
    },
    "since": "2026-10-30",
    "allocationId": "al71",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as72",
    "code": "TE-SIM-010",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIMVXYO",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2026-01-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Mohit C.",
     "name": "Mohit C.",
     "department": "Sales Delivery"
    },
    "since": "2026-07-14",
    "allocationId": "al72",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as73",
    "code": "TE-CH-008",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH2T9EQ",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-11-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Mohit C.",
     "name": "Mohit C.",
     "department": "Sales Delivery"
    },
    "since": "2026-08-03",
    "allocationId": "al73",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as74",
    "code": "TE-LAP-024",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo IdeaPad 3",
    "specification": "i3 11th gen · 8 GB · 256 GB SSD",
    "serial": "LAP15MY8",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-08-01",
    "cost": 35700,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Neha P.",
     "name": "Neha P.",
     "department": "Sales Delivery"
    },
    "since": "2025-10-14",
    "allocationId": "al74",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as75",
    "code": "TE-MOB-011",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor 8X",
    "specification": null,
    "serial": "MOB1U2KY",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-09-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Neha P.",
     "name": "Neha P.",
     "department": "Sales Delivery"
    },
    "since": "2026-09-06",
    "allocationId": "al75",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as76",
    "code": "TE-SIM-011",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Airtel Postpaid ₹399",
    "specification": null,
    "serial": "SIM1PG2D",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2026-01-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Neha P.",
     "name": "Neha P.",
     "department": "Sales Delivery"
    },
    "since": "2026-11-05",
    "allocationId": "al76",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as77",
    "code": "TE-LAP-025",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP259YE",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-08-01",
    "cost": 50200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Nikhil A.",
     "name": "Nikhil A.",
     "department": "Sales Delivery"
    },
    "since": "2025-05-16",
    "allocationId": "al77",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as78",
    "code": "TE-MOB-012",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Samsung A14",
    "specification": null,
    "serial": "MOB3S6HL",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-12-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Nikhil A.",
     "name": "Nikhil A.",
     "department": "Sales Delivery"
    },
    "since": "2026-05-26",
    "allocationId": "al78",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as79",
    "code": "TE-SIM-012",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Airtel Postpaid ₹399",
    "specification": null,
    "serial": "SIM2G9QQ",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2022-11-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Nikhil A.",
     "name": "Nikhil A.",
     "department": "Sales Delivery"
    },
    "since": "2026-01-08",
    "allocationId": "al79",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as80",
    "code": "TE-MS-009",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS1YYYA",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2022-10-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Nikhil A.",
     "name": "Nikhil A.",
     "department": "Sales Delivery"
    },
    "since": "2026-10-13",
    "allocationId": "al80",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as81",
    "code": "TE-LAP-026",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo IdeaPad 3",
    "specification": "i3 11th gen · 8 GB · 256 GB SSD",
    "serial": "LAP3YGOV",
    "ownership": "OWNED",
    "vendor": "Local reseller (Pune)",
    "acquiredOn": "2025-02-01",
    "cost": 34500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Pooja D.",
     "name": "Pooja D.",
     "department": "Platform"
    },
    "since": "2025-10-30",
    "allocationId": "al81",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as82",
    "code": "TE-MOB-013",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Samsung 8X",
    "specification": null,
    "serial": "MOB572CO",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2022-10-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Pooja D.",
     "name": "Pooja D.",
     "department": "Platform"
    },
    "since": "2026-02-23",
    "allocationId": "al82",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as83",
    "code": "TE-SIM-013",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM54BY4",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2023-03-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Pooja D.",
     "name": "Pooja D.",
     "department": "Platform"
    },
    "since": "2026-10-19",
    "allocationId": "al83",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as84",
    "code": "TE-HS-007",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS1APAG",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-04-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Pooja D.",
     "name": "Pooja D.",
     "department": "Platform"
    },
    "since": "2026-02-27",
    "allocationId": "al84",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as85",
    "code": "TE-CH-009",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH2J6RC",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-12-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Pooja D.",
     "name": "Pooja D.",
     "department": "Platform"
    },
    "since": "2025-11-15",
    "allocationId": "al85",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as86",
    "code": "TE-LAP-027",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAP3GTU7",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2021-08-01",
    "cost": 72500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Pranav M.",
     "name": "Pranav M.",
     "department": "Leadership"
    },
    "since": "2025-08-22",
    "allocationId": "al86",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as87",
    "code": "TE-MON-009",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "LG 22MP410",
    "specification": null,
    "serial": "MON2OM71",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-11-01",
    "cost": 9800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Pranav M.",
     "name": "Pranav M.",
     "department": "Leadership"
    },
    "since": "2026-05-19",
    "allocationId": "al87",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as88",
    "code": "TE-LAP-028",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAP259G2",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2022-03-01",
    "cost": 81500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Priya S.",
     "name": "Priya S.",
     "department": "Corporate Training"
    },
    "since": "2026-07-04",
    "allocationId": "al88",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as89",
    "code": "TE-MS-010",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MSM94S",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-02-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Priya S.",
     "name": "Priya S.",
     "department": "Corporate Training"
    },
    "since": "2025-12-15",
    "allocationId": "al89",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as90",
    "code": "TE-LAP-029",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo ThinkPad E14 G4",
    "specification": "i5 12th gen · 16 GB · 512 GB SSD",
    "serial": "LAPXNOC",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2026-05-01",
    "cost": 67200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Rahul T.",
     "name": "Rahul T.",
     "department": "Corporate Training"
    },
    "since": "2026-08-01",
    "allocationId": "al90",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as91",
    "code": "TE-MON-010",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell P2422H 24\"",
    "specification": null,
    "serial": "MON4ALEP",
    "ownership": "RENTED",
    "vendor": "VRN Rentals",
    "acquiredOn": "2025-03-01",
    "cost": null,
    "rent": 650,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Rahul T.",
     "name": "Rahul T.",
     "department": "Corporate Training"
    },
    "since": "2026-02-24",
    "allocationId": "al91",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as92",
    "code": "TE-CH-010",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH49MW1",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-11-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Rahul T.",
     "name": "Rahul T.",
     "department": "Corporate Training"
    },
    "since": "2026-07-29",
    "allocationId": "al92",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as93",
    "code": "TE-LAP-030",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP ProBook 440 G8",
    "specification": "i5 11th gen · 16 GB · 512 GB SSD",
    "serial": "LAP17MMY",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-05-01",
    "cost": 60900,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Ravi K.",
     "name": "Ravi K.",
     "department": "Corporate Training"
    },
    "since": "2025-07-13",
    "allocationId": "al93",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as94",
    "code": "TE-HS-008",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS4RYMC",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-04-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Ravi K.",
     "name": "Ravi K.",
     "department": "Corporate Training"
    },
    "since": "2026-01-26",
    "allocationId": "al94",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as95",
    "code": "TE-LAP-031",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP2GYH0",
    "ownership": "OWNED",
    "vendor": "Dell direct",
    "acquiredOn": "2023-03-01",
    "cost": 53700,
    "rent": null,
    "status": "IN_REPAIR",
    "state": "IN_REPAIR",
    "holder": {
     "id": "Riya G.",
     "name": "Riya G.",
     "department": "Corporate Training"
    },
    "since": "2025-10-12",
    "allocationId": "al95",
    "openRepairId": "rp95",
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as96",
    "code": "TE-MON-011",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "LG P2422H 24\"",
    "specification": null,
    "serial": "MON3BDUK",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-02-01",
    "cost": 9800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Riya G.",
     "name": "Riya G.",
     "department": "Corporate Training"
    },
    "since": "2025-10-15",
    "allocationId": "al96",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as97",
    "code": "TE-MOB-014",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor 8X",
    "specification": null,
    "serial": "MOB2X89A",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-10-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Riya G.",
     "name": "Riya G.",
     "department": "Corporate Training"
    },
    "since": "2026-07-11",
    "allocationId": "al97",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as98",
    "code": "TE-SIM-014",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Airtel Postpaid ₹399",
    "specification": null,
    "serial": "SIM582I1",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2024-05-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Riya G.",
     "name": "Riya G.",
     "department": "Corporate Training"
    },
    "since": "2026-05-26",
    "allocationId": "al98",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as99",
    "code": "TE-MS-011",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS2O88H",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-07-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Riya G.",
     "name": "Riya G.",
     "department": "Corporate Training"
    },
    "since": "2026-08-01",
    "allocationId": "al99",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as100",
    "code": "TE-LAP-032",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAP4O2PP",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2022-06-01",
    "cost": 79600,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Rohit T.",
     "name": "Rohit T.",
     "department": "Sales Delivery"
    },
    "since": "2025-07-26",
    "allocationId": "al100",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as101",
    "code": "TE-MOB-015",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor 8X",
    "specification": null,
    "serial": "MOB4H4L7",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2026-05-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Rohit T.",
     "name": "Rohit T.",
     "department": "Sales Delivery"
    },
    "since": "2026-08-17",
    "allocationId": "al101",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as102",
    "code": "TE-SIM-015",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Airtel Postpaid ₹399",
    "specification": null,
    "serial": "SIM10MC3",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2024-12-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Rohit T.",
     "name": "Rohit T.",
     "department": "Sales Delivery"
    },
    "since": "2026-04-18",
    "allocationId": "al102",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as103",
    "code": "TE-CH-011",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH2VUWF",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-03-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Rohit T.",
     "name": "Rohit T.",
     "department": "Sales Delivery"
    },
    "since": "2025-10-30",
    "allocationId": "al103",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as104",
    "code": "TE-LAP-033",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP3GW2T",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2022-12-01",
    "cost": 51200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Sakshi B.",
     "name": "Sakshi B.",
     "department": "Sales Delivery"
    },
    "since": "2025-09-18",
    "allocationId": "al104",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as105",
    "code": "TE-MOB-016",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor 8X",
    "specification": null,
    "serial": "MOB3RKKF",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-06-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Sakshi B.",
     "name": "Sakshi B.",
     "department": "Sales Delivery"
    },
    "since": "2026-06-10",
    "allocationId": "al105",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as106",
    "code": "TE-SIM-016",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM3CD2P",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2024-09-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Sakshi B.",
     "name": "Sakshi B.",
     "department": "Sales Delivery"
    },
    "since": "2026-02-21",
    "allocationId": "al106",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as107",
    "code": "TE-LAP-034",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo IdeaPad 3",
    "specification": "i3 11th gen · 8 GB · 256 GB SSD",
    "serial": "LAP1H2MU",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-10-01",
    "cost": 38400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Salman Q.",
     "name": "Salman Q.",
     "department": "Sales Delivery"
    },
    "since": "2026-08-15",
    "allocationId": "al107",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as108",
    "code": "TE-MOB-017",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor 8X",
    "specification": null,
    "serial": "MOB11UVE",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2026-03-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Salman Q.",
     "name": "Salman Q.",
     "department": "Sales Delivery"
    },
    "since": "2026-07-03",
    "allocationId": "al108",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as109",
    "code": "TE-SIM-017",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM3QAEL",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2024-04-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Salman Q.",
     "name": "Salman Q.",
     "department": "Sales Delivery"
    },
    "since": "2025-12-12",
    "allocationId": "al109",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as110",
    "code": "TE-MS-012",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS3D4KG",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-10-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Salman Q.",
     "name": "Salman Q.",
     "department": "Sales Delivery"
    },
    "since": "2025-10-25",
    "allocationId": "al110",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as111",
    "code": "TE-HS-009",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS1GY72",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-07-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Salman Q.",
     "name": "Salman Q.",
     "department": "Sales Delivery"
    },
    "since": "2026-07-05",
    "allocationId": "al111",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as112",
    "code": "TE-LAP-035",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP EliteBook 840 G6",
    "specification": "i7 8th gen · 16 GB · 512 GB SSD",
    "serial": "LAPZCF6",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2021-08-01",
    "cost": 78000,
    "rent": null,
    "status": "IN_REPAIR",
    "state": "IN_REPAIR",
    "holder": {
     "id": "Sneha L.",
     "name": "Sneha L.",
     "department": "Platform"
    },
    "since": "2025-11-11",
    "allocationId": "al112",
    "openRepairId": "rp112",
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as113",
    "code": "TE-MON-012",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "LG 22MP410",
    "specification": null,
    "serial": "MON1K4RD",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-02-01",
    "cost": 9800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Sneha L.",
     "name": "Sneha L.",
     "department": "Platform"
    },
    "since": "2026-07-08",
    "allocationId": "al113",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as114",
    "code": "TE-CH-012",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH49OOU",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-01-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Sneha L.",
     "name": "Sneha L.",
     "department": "Platform"
    },
    "since": "2025-10-14",
    "allocationId": "al114",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as115",
    "code": "TE-LAP-036",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP55DN8",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2023-02-01",
    "cost": 54400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Tanvi H.",
     "name": "Tanvi H.",
     "department": "Leadership"
    },
    "since": "2026-01-23",
    "allocationId": "al115",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as116",
    "code": "TE-MOB-018",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor A14",
    "specification": null,
    "serial": "MOB14HW7",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-10-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Tanvi H.",
     "name": "Tanvi H.",
     "department": "Leadership"
    },
    "since": "2026-10-04",
    "allocationId": "al116",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as117",
    "code": "TE-SIM-018",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Airtel Postpaid ₹399",
    "specification": null,
    "serial": "SIM3U3LA",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2024-08-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Tanvi H.",
     "name": "Tanvi H.",
     "department": "Leadership"
    },
    "since": "2026-06-09",
    "allocationId": "al117",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as118",
    "code": "TE-LAP-037",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 5490",
    "specification": "i5 8th gen · 8 GB · 1 TB HDD",
    "serial": "LAP1BXY1",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2022-03-01",
    "cost": 44000,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Varun K.",
     "name": "Varun K.",
     "department": "Corporate Training"
    },
    "since": "2026-01-02",
    "allocationId": "al118",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as119",
    "code": "TE-MON-013",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell 22MP410",
    "specification": null,
    "serial": "MON4RA5N",
    "ownership": "RENTED",
    "vendor": "VRN Rentals",
    "acquiredOn": "2025-07-01",
    "cost": null,
    "rent": 650,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Varun K.",
     "name": "Varun K.",
     "department": "Corporate Training"
    },
    "since": "2026-08-31",
    "allocationId": "al119",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as120",
    "code": "TE-MS-013",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS3S48R",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-12-01",
    "cost": 450,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Varun K.",
     "name": "Varun K.",
     "department": "Corporate Training"
    },
    "since": "2026-07-23",
    "allocationId": "al120",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as121",
    "code": "TE-LAP-038",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Apple MacBook Air M1",
    "specification": "Apple M1 · 16 GB · 512 GB SSD",
    "serial": "LAP37DUL",
    "ownership": "OWNED",
    "vendor": "Apple reseller (Pune)",
    "acquiredOn": "2024-05-01",
    "cost": 94300,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Vikram R.",
     "name": "Vikram R.",
     "department": "Corporate Training"
    },
    "since": "2025-06-20",
    "allocationId": "al121",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as122",
    "code": "TE-MOB-019",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor 8X",
    "specification": null,
    "serial": "MOB3TFB5",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-08-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Vikram R.",
     "name": "Vikram R.",
     "department": "Corporate Training"
    },
    "since": "2026-02-24",
    "allocationId": "al122",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as123",
    "code": "TE-SIM-019",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM5CTTY",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2026-05-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Vikram R.",
     "name": "Vikram R.",
     "department": "Corporate Training"
    },
    "since": "2026-02-26",
    "allocationId": "al123",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as124",
    "code": "TE-HS-010",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS1ZS4V",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-01-01",
    "cost": 3200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Vikram R.",
     "name": "Vikram R.",
     "department": "Corporate Training"
    },
    "since": "2026-01-25",
    "allocationId": "al124",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as125",
    "code": "TE-CH-013",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH54IBC",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-08-01",
    "cost": 2400,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Vikram R.",
     "name": "Vikram R.",
     "department": "Corporate Training"
    },
    "since": "2026-07-02",
    "allocationId": "al125",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as126",
    "code": "TE-PC-001",
    "typeId": "type-Desktop PC",
    "type": "Desktop PC",
    "brandModel": "Zotac Gaming PC i5-14600K",
    "specification": "i5 14th gen · 32 GB · 954 GB SSD",
    "serial": "PC3DOF3",
    "ownership": "OWNED",
    "vendor": "Local reseller (Pune)",
    "acquiredOn": "2026-11-01",
    "cost": 118000,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aarav S.",
     "name": "Aarav S.",
     "department": "Corporate Training"
    },
    "since": "2026-10-01",
    "allocationId": "al126",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as127",
    "code": "TE-PC-002",
    "typeId": "type-Desktop PC",
    "type": "Desktop PC",
    "brandModel": "Zotac Gaming PC i5-14600K",
    "specification": "i5 14th gen · 32 GB · 954 GB SSD",
    "serial": "PC4BK04",
    "ownership": "OWNED",
    "vendor": "Local reseller (Pune)",
    "acquiredOn": "2026-10-01",
    "cost": 118000,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Aditi R.",
     "name": "Aditi R.",
     "department": "Corporate Training"
    },
    "since": "2026-09-01",
    "allocationId": "al127",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as128",
    "code": "TE-PC-003",
    "typeId": "type-Desktop PC",
    "type": "Desktop PC",
    "brandModel": "Zotac Gaming PC i5-14600K",
    "specification": "i5 14th gen · 32 GB · 954 GB SSD",
    "serial": "PC46QTC",
    "ownership": "OWNED",
    "vendor": "Local reseller (Pune)",
    "acquiredOn": "2026-07-01",
    "cost": 118000,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as129",
    "code": "TE-PC-004",
    "typeId": "type-Desktop PC",
    "type": "Desktop PC",
    "brandModel": "Dell OptiPlex 3080",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "PC2I4EK",
    "ownership": "OWNED",
    "vendor": "Dell direct",
    "acquiredOn": "2022-07-01",
    "cost": 42000,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Akash P.",
     "name": "Akash P.",
     "department": "Corporate Training"
    },
    "since": "2026-10-01",
    "allocationId": "al129",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as130",
    "code": "TE-PC-005",
    "typeId": "type-Desktop PC",
    "type": "Desktop PC",
    "brandModel": "Dell OptiPlex 3080",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "PC1YI1D",
    "ownership": "OWNED",
    "vendor": "Dell direct",
    "acquiredOn": "2022-07-01",
    "cost": 42000,
    "rent": null,
    "status": "ALLOCATED",
    "state": "IN_USE",
    "holder": {
     "id": "Ananya K.",
     "name": "Ananya K.",
     "department": "Corporate Training"
    },
    "since": "2026-09-01",
    "allocationId": "al130",
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as131",
    "code": "TE-LAP-039",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP4QR16",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2023-03-01",
    "cost": 48000,
    "rent": null,
    "status": "ALLOCATED",
    "state": "WITH_LEAVER",
    "holder": {
     "id": "Rohan D.",
     "name": "Rohan D.",
     "department": "Sales Delivery"
    },
    "since": "2025-12-27",
    "allocationId": "al131",
    "openRepairId": null,
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as132",
    "code": "TE-MOB-020",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Honor 8X",
    "specification": null,
    "serial": "MOB20XZH",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-01-01",
    "cost": 14500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "WITH_LEAVER",
    "holder": {
     "id": "Rohan D.",
     "name": "Rohan D.",
     "department": "Sales Delivery"
    },
    "since": "2026-04-06",
    "allocationId": "al132",
    "openRepairId": null,
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as133",
    "code": "TE-SIM-020",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM4JMGJ",
    "ownership": "OWNED",
    "vendor": "Jio Business",
    "acquiredOn": "2025-01-01",
    "cost": null,
    "rent": null,
    "status": "ALLOCATED",
    "state": "WITH_LEAVER",
    "holder": {
     "id": "Rohan D.",
     "name": "Rohan D.",
     "department": "Sales Delivery"
    },
    "since": "2026-04-06",
    "allocationId": "al133",
    "openRepairId": null,
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as134",
    "code": "TE-LAP-040",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP ZBook 17 G4",
    "specification": "i7 7th gen · 32 GB · 512 GB SSD",
    "serial": "LAP14B1K",
    "ownership": "RENTED",
    "vendor": "DAD Rentals",
    "acquiredOn": "2025-02-01",
    "cost": null,
    "rent": 2500,
    "status": "ALLOCATED",
    "state": "WITH_LEAVER",
    "holder": {
     "id": "Shreya M.",
     "name": "Shreya M.",
     "department": "Corporate Training"
    },
    "since": "2026-01-13",
    "allocationId": "al134",
    "openRepairId": null,
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as135",
    "code": "TE-MON-014",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell P2422H 24\"",
    "specification": null,
    "serial": "MON44FAD",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-01-01",
    "cost": 9800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "WITH_LEAVER",
    "holder": {
     "id": "Shreya M.",
     "name": "Shreya M.",
     "department": "Corporate Training"
    },
    "since": "2026-04-23",
    "allocationId": "al135",
    "openRepairId": null,
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as136",
    "code": "TE-LAP-041",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP3JBWN",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-07-01",
    "cost": 47500,
    "rent": null,
    "status": "ALLOCATED",
    "state": "WITH_LEAVER",
    "holder": {
     "id": "Nitin G.",
     "name": "Nitin G.",
     "department": "Platform"
    },
    "since": "2026-01-25",
    "allocationId": "al136",
    "openRepairId": null,
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as137",
    "code": "TE-LAP-042",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP3L9MQ",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2023-03-01",
    "cost": 56200,
    "rent": null,
    "status": "ALLOCATED",
    "state": "WITH_LEAVER",
    "holder": {
     "id": "Alok P.",
     "name": "Alok P.",
     "department": "Corporate Training"
    },
    "since": "2025-12-13",
    "allocationId": "al137",
    "openRepairId": null,
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as138",
    "code": "TE-MON-015",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell P2422H 24\"",
    "specification": null,
    "serial": "MONT4ED",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-01-01",
    "cost": 9800,
    "rent": null,
    "status": "ALLOCATED",
    "state": "WITH_LEAVER",
    "holder": {
     "id": "Alok P.",
     "name": "Alok P.",
     "department": "Corporate Training"
    },
    "since": "2026-03-23",
    "allocationId": "al138",
    "openRepairId": null,
    "unclear": false,
    "attention": true,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as139",
    "code": "TE-LAP-043",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "HP ProBook 440 G8",
    "specification": "i5 11th gen · 16 GB · 512 GB SSD",
    "serial": "LAP302FY",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-02-01",
    "cost": 57900,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as140",
    "code": "TE-LAP-044",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Dell Latitude 3410",
    "specification": "i5 10th gen · 8 GB · 256 GB SSD",
    "serial": "LAP3HLFE",
    "ownership": "OWNED",
    "vendor": "Dell direct",
    "acquiredOn": "2024-09-01",
    "cost": 50100,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as141",
    "code": "TE-LAP-045",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo ThinkPad E14 G4",
    "specification": "i5 12th gen · 16 GB · 512 GB SSD",
    "serial": "LAP1T8PA",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2025-10-01",
    "cost": 58400,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as142",
    "code": "TE-LAP-046",
    "typeId": "type-Laptop",
    "type": "Laptop",
    "brandModel": "Lenovo IdeaPad 3",
    "specification": "i3 11th gen · 8 GB · 256 GB SSD",
    "serial": "LAP4WU6S",
    "ownership": "OWNED",
    "vendor": "Croma Business",
    "acquiredOn": "2024-08-01",
    "cost": 35500,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as143",
    "code": "TE-MON-016",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell P2422H 24\"",
    "specification": null,
    "serial": "MON1OV6U",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-05-01",
    "cost": 9800,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as144",
    "code": "TE-MON-017",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell P2422H 24\"",
    "specification": null,
    "serial": "MON3Y1MH",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-10-01",
    "cost": 9800,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as145",
    "code": "TE-MON-018",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell P2422H 24\"",
    "specification": null,
    "serial": "MON4F286",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-03-01",
    "cost": 9800,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as146",
    "code": "TE-MON-019",
    "typeId": "type-Monitor",
    "type": "Monitor",
    "brandModel": "Dell P2422H 24\"",
    "specification": null,
    "serial": "MON592JK",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-12-01",
    "cost": 9800,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as147",
    "code": "TE-KB-002",
    "typeId": "type-Keyboard",
    "type": "Keyboard",
    "brandModel": "Logitech K120",
    "specification": null,
    "serial": "KB1NTFE",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-11-01",
    "cost": 650,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as148",
    "code": "TE-KB-003",
    "typeId": "type-Keyboard",
    "type": "Keyboard",
    "brandModel": "Logitech K120",
    "specification": null,
    "serial": "KB283EV",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-11-01",
    "cost": 650,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as149",
    "code": "TE-KB-004",
    "typeId": "type-Keyboard",
    "type": "Keyboard",
    "brandModel": "Logitech K120",
    "specification": null,
    "serial": "KB1LEMD",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-09-01",
    "cost": 650,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as150",
    "code": "TE-KB-005",
    "typeId": "type-Keyboard",
    "type": "Keyboard",
    "brandModel": "Logitech K120",
    "specification": null,
    "serial": "KB3ZLML",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-10-01",
    "cost": 650,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as151",
    "code": "TE-KB-006",
    "typeId": "type-Keyboard",
    "type": "Keyboard",
    "brandModel": "Dell K120",
    "specification": null,
    "serial": "KB1TGCA",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-09-01",
    "cost": 650,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as152",
    "code": "TE-KB-007",
    "typeId": "type-Keyboard",
    "type": "Keyboard",
    "brandModel": "Logitech K120",
    "specification": null,
    "serial": "KB2WBJK",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-10-01",
    "cost": 650,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as153",
    "code": "TE-KB-008",
    "typeId": "type-Keyboard",
    "type": "Keyboard",
    "brandModel": "Logitech K120",
    "specification": null,
    "serial": "KB11V3N",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-03-01",
    "cost": 650,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as154",
    "code": "TE-KB-009",
    "typeId": "type-Keyboard",
    "type": "Keyboard",
    "brandModel": "Dell K120",
    "specification": null,
    "serial": "KB2O726",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-08-01",
    "cost": 650,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as155",
    "code": "TE-MS-014",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "HP B100",
    "specification": null,
    "serial": "MS220GN",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-09-01",
    "cost": 450,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as156",
    "code": "TE-MS-015",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "HP B100",
    "specification": null,
    "serial": "MS4Z7BN",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-06-01",
    "cost": 450,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as157",
    "code": "TE-MS-016",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS3EJJK",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-07-01",
    "cost": 450,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as158",
    "code": "TE-MS-017",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MS4GO8J",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-10-01",
    "cost": 450,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as159",
    "code": "TE-MS-018",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MSWH3Q",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-10-01",
    "cost": 450,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as160",
    "code": "TE-MS-019",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MSNCQP",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-06-01",
    "cost": 450,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as161",
    "code": "TE-MS-020",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "HP B100",
    "specification": null,
    "serial": "MS56WU9",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-10-01",
    "cost": 450,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as162",
    "code": "TE-MS-021",
    "typeId": "type-Mouse",
    "type": "Mouse",
    "brandModel": "Logitech B100",
    "specification": null,
    "serial": "MSLJ94",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-04-01",
    "cost": 450,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as163",
    "code": "TE-HS-011",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS30P68",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-10-01",
    "cost": 3200,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as164",
    "code": "TE-HS-012",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS3BN7R",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-07-01",
    "cost": 3200,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as165",
    "code": "TE-HS-013",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS28XO0",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-03-01",
    "cost": 3200,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as166",
    "code": "TE-HS-014",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS4FHRC",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-07-01",
    "cost": 3200,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as167",
    "code": "TE-HS-015",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS2VZKR",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-05-01",
    "cost": 3200,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as168",
    "code": "TE-HS-016",
    "typeId": "type-Headset",
    "type": "Headset",
    "brandModel": "Jabra Evolve 20",
    "specification": null,
    "serial": "HS59I0B",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-11-01",
    "cost": 3200,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as169",
    "code": "TE-CB-001",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "HDMI + power set",
    "specification": null,
    "serial": "CB1N3LJ",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-07-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as170",
    "code": "TE-CB-002",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zeb HDMI + power set",
    "specification": null,
    "serial": "CBQMHT",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-02-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as171",
    "code": "TE-CB-003",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zeb HDMI + power set",
    "specification": null,
    "serial": "CB3G865",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-10-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as172",
    "code": "TE-CB-004",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zotex HDMI + power set",
    "specification": null,
    "serial": "CB3EI7I",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-03-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as173",
    "code": "TE-CB-005",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "HDMI + power set",
    "specification": null,
    "serial": "CB4LIDL",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-10-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as174",
    "code": "TE-CB-006",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zotex HDMI + power set",
    "specification": null,
    "serial": "CB2W4UY",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-07-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as175",
    "code": "TE-CB-007",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zeb HDMI + power set",
    "specification": null,
    "serial": "CBPDSL",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-07-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as176",
    "code": "TE-CB-008",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zeb HDMI + power set",
    "specification": null,
    "serial": "CB1CVX4",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-09-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as177",
    "code": "TE-CB-009",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zeb HDMI + power set",
    "specification": null,
    "serial": "CB42BQR",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-11-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as178",
    "code": "TE-CB-010",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zeb HDMI + power set",
    "specification": null,
    "serial": "CB1QKEC",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-03-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as179",
    "code": "TE-CB-011",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zeb HDMI + power set",
    "specification": null,
    "serial": "CB3SVWM",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-03-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as180",
    "code": "TE-CB-012",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zeb HDMI + power set",
    "specification": null,
    "serial": "CB2PEME",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-07-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as181",
    "code": "TE-CB-013",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zotex HDMI + power set",
    "specification": null,
    "serial": "CBPKY4",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-10-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as182",
    "code": "TE-CB-014",
    "typeId": "type-Cables",
    "type": "Cables",
    "brandModel": "Zotex HDMI + power set",
    "specification": null,
    "serial": "CB1EZFE",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-08-01",
    "cost": 600,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as183",
    "code": "TE-CH-014",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH41VQR",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-04-01",
    "cost": 2400,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as184",
    "code": "TE-CH-015",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH5AYX1",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-12-01",
    "cost": 2400,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as185",
    "code": "TE-CH-016",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH4BVGK",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-09-01",
    "cost": 2400,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as186",
    "code": "TE-CH-017",
    "typeId": "type-Charger",
    "type": "Charger",
    "brandModel": "HP 65W USB-C",
    "specification": null,
    "serial": "CH4LCPO",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-06-01",
    "cost": 2400,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as187",
    "code": "TE-MOB-021",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Samsung A14",
    "specification": null,
    "serial": "MOBSZK2",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-09-01",
    "cost": 14500,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as188",
    "code": "TE-MOB-022",
    "typeId": "type-Mobile",
    "type": "Mobile",
    "brandModel": "Samsung A14",
    "specification": null,
    "serial": "MOB4LA9A",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2024-05-01",
    "cost": 14500,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as189",
    "code": "TE-SIM-021",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM3ZFQB",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-10-01",
    "cost": null,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as190",
    "code": "TE-SIM-022",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM4JPJW",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2025-02-01",
    "cost": null,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as191",
    "code": "TE-SIM-023",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM445EB",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-02-01",
    "cost": null,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as192",
    "code": "TE-SIM-024",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM3MJYM",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-01-01",
    "cost": null,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   },
   {
    "id": "as193",
    "code": "TE-SIM-025",
    "typeId": "type-SIM",
    "type": "SIM",
    "brandModel": "Jio Postpaid ₹399",
    "specification": null,
    "serial": "SIM4IE0Y",
    "ownership": "OWNED",
    "vendor": "Amazon Business",
    "acquiredOn": "2026-04-01",
    "cost": null,
    "rent": null,
    "status": "AVAILABLE",
    "state": "SPARE",
    "holder": null,
    "since": null,
    "allocationId": null,
    "openRepairId": null,
    "unclear": false,
    "attention": false,
    "chargerIncluded": false,
    "notes": null
   }
  ],
  "people": [
   {
    "person": {
     "id": "Aarav S.",
     "name": "Aarav S.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as0",
      "code": "TE-LAP-001",
      "type": "Laptop",
      "brandModel": "Dell Vostro 3520",
      "since": "2026-01-13",
      "allocationId": "al0",
      "unclear": false
     },
     {
      "assetId": "as1",
      "code": "TE-MON-001",
      "type": "Monitor",
      "brandModel": "Dell 22MP410",
      "since": "2025-12-08",
      "allocationId": "al1",
      "unclear": false
     },
     {
      "assetId": "as2",
      "code": "TE-MOB-001",
      "type": "Mobile",
      "brandModel": "Honor A14",
      "since": "2026-08-31",
      "allocationId": "al2",
      "unclear": false
     },
     {
      "assetId": "as3",
      "code": "TE-SIM-001",
      "type": "SIM",
      "brandModel": "Airtel Postpaid ₹399",
      "since": "2026-09-20",
      "allocationId": "al3",
      "unclear": false
     },
     {
      "assetId": "as4",
      "code": "TE-MS-001",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2026-05-27",
      "allocationId": "al4",
      "unclear": true
     },
     {
      "assetId": "as126",
      "code": "TE-PC-001",
      "type": "Desktop PC",
      "brandModel": "Zotac Gaming PC i5-14600K",
      "since": "2026-10-01",
      "allocationId": "al126",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Aditi R.",
     "name": "Aditi R.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as5",
      "code": "TE-LAP-002",
      "type": "Laptop",
      "brandModel": "HP ZBook 17 G4",
      "since": "2025-09-21",
      "allocationId": "al5",
      "unclear": false
     },
     {
      "assetId": "as6",
      "code": "TE-HS-001",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2026-09-12",
      "allocationId": "al6",
      "unclear": false
     },
     {
      "assetId": "as7",
      "code": "—",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2025-12-05",
      "allocationId": "al7",
      "unclear": false
     },
     {
      "assetId": "as127",
      "code": "TE-PC-002",
      "type": "Desktop PC",
      "brandModel": "Zotac Gaming PC i5-14600K",
      "since": "2026-09-01",
      "allocationId": "al127",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Akash P.",
     "name": "Akash P.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as8",
      "code": "TE-LAP-003",
      "type": "Laptop",
      "brandModel": "HP ProBook 440 G8",
      "since": "2026-06-12",
      "allocationId": "al8",
      "unclear": false
     },
     {
      "assetId": "as9",
      "code": "TE-MON-002",
      "type": "Monitor",
      "brandModel": "LG 22MP410",
      "since": "2026-10-23",
      "allocationId": "al9",
      "unclear": false
     },
     {
      "assetId": "as129",
      "code": "TE-PC-004",
      "type": "Desktop PC",
      "brandModel": "Dell OptiPlex 3080",
      "since": "2026-10-01",
      "allocationId": "al129",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Ananya K.",
     "name": "Ananya K.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as10",
      "code": "TE-LAP-004",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2026-04-26",
      "allocationId": "al10",
      "unclear": false
     },
     {
      "assetId": "as11",
      "code": "TE-MS-002",
      "type": "Mouse",
      "brandModel": "HP B100",
      "since": "2026-07-13",
      "allocationId": "al11",
      "unclear": true
     },
     {
      "assetId": "as130",
      "code": "TE-PC-005",
      "type": "Desktop PC",
      "brandModel": "Dell OptiPlex 3080",
      "since": "2026-09-01",
      "allocationId": "al130",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Arjun N.",
     "name": "Arjun N.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as12",
      "code": "TE-LAP-005",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2025-11-22",
      "allocationId": "al12",
      "unclear": false
     },
     {
      "assetId": "as13",
      "code": "TE-MOB-002",
      "type": "Mobile",
      "brandModel": "Samsung A14",
      "since": "2025-11-07",
      "allocationId": "al13",
      "unclear": false
     },
     {
      "assetId": "as14",
      "code": "TE-SIM-002",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-07-10",
      "allocationId": "al14",
      "unclear": false
     },
     {
      "assetId": "as15",
      "code": "TE-CH-002",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2026-05-31",
      "allocationId": "al15",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Asha M.",
     "name": "Asha M.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as16",
      "code": "TE-LAP-006",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2025-05-21",
      "allocationId": "al16",
      "unclear": false
     },
     {
      "assetId": "as17",
      "code": "TE-MOB-003",
      "type": "Mobile",
      "brandModel": "Samsung 8X",
      "since": "2026-02-23",
      "allocationId": "al17",
      "unclear": false
     },
     {
      "assetId": "as18",
      "code": "TE-SIM-003",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-09-17",
      "allocationId": "al18",
      "unclear": false
     },
     {
      "assetId": "as19",
      "code": "TE-HS-002",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2026-01-10",
      "allocationId": "al19",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Bhavna J.",
     "name": "Bhavna J.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as20",
      "code": "TE-LAP-007",
      "type": "Laptop",
      "brandModel": "Dell Latitude 5490",
      "since": "2025-10-04",
      "allocationId": "al20",
      "unclear": false
     },
     {
      "assetId": "as21",
      "code": "TE-MOB-004",
      "type": "Mobile",
      "brandModel": "Honor A14",
      "since": "2026-11-08",
      "allocationId": "al21",
      "unclear": false
     },
     {
      "assetId": "as22",
      "code": "TE-SIM-004",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-04-26",
      "allocationId": "al22",
      "unclear": false
     },
     {
      "assetId": "as23",
      "code": "TE-MS-003",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2026-10-07",
      "allocationId": "al23",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Chirag D.",
     "name": "Chirag D.",
     "department": "Platform"
    },
    "left": false,
    "items": [
     {
      "assetId": "as24",
      "code": "TE-LAP-008",
      "type": "Laptop",
      "brandModel": "Dell Vostro 3520",
      "since": "2026-04-03",
      "allocationId": "al24",
      "unclear": false
     },
     {
      "assetId": "as25",
      "code": "TE-CH-003",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2026-10-21",
      "allocationId": "al25",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Deepa S.",
     "name": "Deepa S.",
     "department": "Leadership"
    },
    "left": false,
    "items": [
     {
      "assetId": "as26",
      "code": "TE-LAP-009",
      "type": "Laptop",
      "brandModel": "Dell Latitude 5490",
      "since": "2025-12-15",
      "allocationId": "al26",
      "unclear": true
     },
     {
      "assetId": "as27",
      "code": "TE-MON-003",
      "type": "Monitor",
      "brandModel": "Dell 22MP410",
      "since": "2026-11-09",
      "allocationId": "al27",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Dev T.",
     "name": "Dev T.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as28",
      "code": "TE-LAP-010",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2026-07-25",
      "allocationId": "al28",
      "unclear": false
     },
     {
      "assetId": "as29",
      "code": "TE-MS-004",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2026-10-01",
      "allocationId": "al29",
      "unclear": false
     },
     {
      "assetId": "as30",
      "code": "TE-HS-003",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2025-11-22",
      "allocationId": "al30",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Divya G.",
     "name": "Divya G.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as31",
      "code": "TE-LAP-011",
      "type": "Laptop",
      "brandModel": "Lenovo ThinkPad E14 G4",
      "since": "2026-04-09",
      "allocationId": "al31",
      "unclear": false
     },
     {
      "assetId": "as32",
      "code": "TE-MON-004",
      "type": "Monitor",
      "brandModel": "LG P2422H 24\"",
      "since": "2026-03-05",
      "allocationId": "al32",
      "unclear": false
     },
     {
      "assetId": "as33",
      "code": "TE-MOB-005",
      "type": "Mobile",
      "brandModel": "Honor A14",
      "since": "2026-04-16",
      "allocationId": "al33",
      "unclear": false
     },
     {
      "assetId": "as34",
      "code": "TE-SIM-005",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-09-15",
      "allocationId": "al34",
      "unclear": false
     },
     {
      "assetId": "as35",
      "code": "TE-CH-004",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2025-11-04",
      "allocationId": "al35",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Farhan A.",
     "name": "Farhan A.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as36",
      "code": "TE-LAP-012",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2026-09-22",
      "allocationId": "al36",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Gaurav L.",
     "name": "Gaurav L.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as37",
      "code": "TE-LAP-013",
      "type": "Laptop",
      "brandModel": "Lenovo IdeaPad 3",
      "since": "2026-03-08",
      "allocationId": "al37",
      "unclear": false
     },
     {
      "assetId": "as38",
      "code": "TE-MON-005",
      "type": "Monitor",
      "brandModel": "Dell P2422H 24\"",
      "since": "2026-03-23",
      "allocationId": "al38",
      "unclear": false
     },
     {
      "assetId": "as39",
      "code": "TE-MS-005",
      "type": "Mouse",
      "brandModel": "HP B100",
      "since": "2026-06-24",
      "allocationId": "al39",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Isha V.",
     "name": "Isha V.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as40",
      "code": "TE-LAP-014",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2026-05-25",
      "allocationId": "al40",
      "unclear": true
     },
     {
      "assetId": "as41",
      "code": "TE-MOB-006",
      "type": "Mobile",
      "brandModel": "Samsung 8X",
      "since": "2026-09-07",
      "allocationId": "al41",
      "unclear": false
     },
     {
      "assetId": "as42",
      "code": "TE-SIM-006",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-01-01",
      "allocationId": "al42",
      "unclear": false
     },
     {
      "assetId": "as43",
      "code": "TE-HS-004",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2026-02-13",
      "allocationId": "al43",
      "unclear": false
     },
     {
      "assetId": "as44",
      "code": "TE-CH-005",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2025-11-06",
      "allocationId": "al44",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Jatin B.",
     "name": "Jatin B.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as45",
      "code": "TE-LAP-015",
      "type": "Laptop",
      "brandModel": "Lenovo IdeaPad 3",
      "since": "2025-10-24",
      "allocationId": "al45",
      "unclear": false
     },
     {
      "assetId": "as46",
      "code": "TE-MOB-007",
      "type": "Mobile",
      "brandModel": "Honor A14",
      "since": "2025-11-16",
      "allocationId": "al46",
      "unclear": false
     },
     {
      "assetId": "as47",
      "code": "TE-SIM-007",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2025-10-20",
      "allocationId": "al47",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Kavya N.",
     "name": "Kavya N.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as48",
      "code": "—",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2026-10-13",
      "allocationId": "al48",
      "unclear": false
     },
     {
      "assetId": "as49",
      "code": "TE-MOB-008",
      "type": "Mobile",
      "brandModel": "Honor A14",
      "since": "2026-10-03",
      "allocationId": "al49",
      "unclear": false
     },
     {
      "assetId": "as50",
      "code": "TE-SIM-008",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-07-04",
      "allocationId": "al50",
      "unclear": false
     },
     {
      "assetId": "as51",
      "code": "TE-MS-006",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2026-04-03",
      "allocationId": "al51",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Karan S.",
     "name": "Karan S.",
     "department": "Platform"
    },
    "left": false,
    "items": [
     {
      "assetId": "as52",
      "code": "TE-LAP-017",
      "type": "Laptop",
      "brandModel": "Lenovo ThinkPad E14 G4",
      "since": "2026-03-08",
      "allocationId": "al52",
      "unclear": false
     },
     {
      "assetId": "as53",
      "code": "TE-MON-006",
      "type": "Monitor",
      "brandModel": "LG 22MP410",
      "since": "2026-07-13",
      "allocationId": "al53",
      "unclear": false
     },
     {
      "assetId": "as54",
      "code": "TE-CH-006",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2026-06-03",
      "allocationId": "al54",
      "unclear": false
     },
     {
      "assetId": "as55",
      "code": "TE-KB-001",
      "type": "Keyboard",
      "brandModel": "Logitech K120",
      "since": "2026-05-15",
      "allocationId": "al55",
      "unclear": true
     }
    ]
   },
   {
    "person": {
     "id": "Kiran V.",
     "name": "Kiran V.",
     "department": "Leadership"
    },
    "left": false,
    "items": [
     {
      "assetId": "as56",
      "code": "TE-LAP-018",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2026-03-21",
      "allocationId": "al56",
      "unclear": false
     },
     {
      "assetId": "as57",
      "code": "TE-HS-005",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2026-11-07",
      "allocationId": "al57",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Komal P.",
     "name": "Komal P.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as58",
      "code": "TE-LAP-019",
      "type": "Laptop",
      "brandModel": "Dell Latitude 5490",
      "since": "2025-05-24",
      "allocationId": "al58",
      "unclear": false
     },
     {
      "assetId": "as59",
      "code": "TE-MON-007",
      "type": "Monitor",
      "brandModel": "Dell 22MP410",
      "since": "2026-10-15",
      "allocationId": "al59",
      "unclear": false
     },
     {
      "assetId": "as60",
      "code": "TE-MS-007",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2026-11-01",
      "allocationId": "al60",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Manish R.",
     "name": "Manish R.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as61",
      "code": "TE-LAP-020",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2026-02-02",
      "allocationId": "al61",
      "unclear": false
     },
     {
      "assetId": "as62",
      "code": "TE-CH-007",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2026-09-09",
      "allocationId": "al62",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Meena R.",
     "name": "Meena R.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as63",
      "code": "TE-LAP-021",
      "type": "Laptop",
      "brandModel": "HP ProBook 440 G8",
      "since": "2025-07-18",
      "allocationId": "al63",
      "unclear": false
     },
     {
      "assetId": "as64",
      "code": "TE-MON-008",
      "type": "Monitor",
      "brandModel": "Dell P2422H 24\"",
      "since": "2026-06-06",
      "allocationId": "al64",
      "unclear": false
     },
     {
      "assetId": "as65",
      "code": "TE-MOB-009",
      "type": "Mobile",
      "brandModel": "Samsung 8X",
      "since": "2025-10-20",
      "allocationId": "al65",
      "unclear": false
     },
     {
      "assetId": "as66",
      "code": "TE-SIM-009",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-10-15",
      "allocationId": "al66",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Meera J.",
     "name": "Meera J.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as67",
      "code": "TE-LAP-022",
      "type": "Laptop",
      "brandModel": "Lenovo ThinkPad E14 G4",
      "since": "2025-09-27",
      "allocationId": "al67",
      "unclear": false
     },
     {
      "assetId": "as68",
      "code": "TE-MS-008",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2026-05-29",
      "allocationId": "al68",
      "unclear": false
     },
     {
      "assetId": "as69",
      "code": "TE-HS-006",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2026-11-05",
      "allocationId": "al69",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Mohit C.",
     "name": "Mohit C.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as70",
      "code": "TE-LAP-023",
      "type": "Laptop",
      "brandModel": "HP ZBook 17 G4",
      "since": "2026-08-18",
      "allocationId": "al70",
      "unclear": false
     },
     {
      "assetId": "as71",
      "code": "TE-MOB-010",
      "type": "Mobile",
      "brandModel": "Samsung 8X",
      "since": "2026-10-30",
      "allocationId": "al71",
      "unclear": false
     },
     {
      "assetId": "as72",
      "code": "TE-SIM-010",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-07-14",
      "allocationId": "al72",
      "unclear": false
     },
     {
      "assetId": "as73",
      "code": "TE-CH-008",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2026-08-03",
      "allocationId": "al73",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Neha P.",
     "name": "Neha P.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as74",
      "code": "TE-LAP-024",
      "type": "Laptop",
      "brandModel": "Lenovo IdeaPad 3",
      "since": "2025-10-14",
      "allocationId": "al74",
      "unclear": false
     },
     {
      "assetId": "as75",
      "code": "TE-MOB-011",
      "type": "Mobile",
      "brandModel": "Honor 8X",
      "since": "2026-09-06",
      "allocationId": "al75",
      "unclear": false
     },
     {
      "assetId": "as76",
      "code": "TE-SIM-011",
      "type": "SIM",
      "brandModel": "Airtel Postpaid ₹399",
      "since": "2026-11-05",
      "allocationId": "al76",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Nikhil A.",
     "name": "Nikhil A.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as77",
      "code": "TE-LAP-025",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2025-05-16",
      "allocationId": "al77",
      "unclear": false
     },
     {
      "assetId": "as78",
      "code": "TE-MOB-012",
      "type": "Mobile",
      "brandModel": "Samsung A14",
      "since": "2026-05-26",
      "allocationId": "al78",
      "unclear": false
     },
     {
      "assetId": "as79",
      "code": "TE-SIM-012",
      "type": "SIM",
      "brandModel": "Airtel Postpaid ₹399",
      "since": "2026-01-08",
      "allocationId": "al79",
      "unclear": false
     },
     {
      "assetId": "as80",
      "code": "TE-MS-009",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2026-10-13",
      "allocationId": "al80",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Pooja D.",
     "name": "Pooja D.",
     "department": "Platform"
    },
    "left": false,
    "items": [
     {
      "assetId": "as81",
      "code": "TE-LAP-026",
      "type": "Laptop",
      "brandModel": "Lenovo IdeaPad 3",
      "since": "2025-10-30",
      "allocationId": "al81",
      "unclear": false
     },
     {
      "assetId": "as82",
      "code": "TE-MOB-013",
      "type": "Mobile",
      "brandModel": "Samsung 8X",
      "since": "2026-02-23",
      "allocationId": "al82",
      "unclear": false
     },
     {
      "assetId": "as83",
      "code": "TE-SIM-013",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-10-19",
      "allocationId": "al83",
      "unclear": false
     },
     {
      "assetId": "as84",
      "code": "TE-HS-007",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2026-02-27",
      "allocationId": "al84",
      "unclear": false
     },
     {
      "assetId": "as85",
      "code": "TE-CH-009",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2025-11-15",
      "allocationId": "al85",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Pranav M.",
     "name": "Pranav M.",
     "department": "Leadership"
    },
    "left": false,
    "items": [
     {
      "assetId": "as86",
      "code": "TE-LAP-027",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2025-08-22",
      "allocationId": "al86",
      "unclear": false
     },
     {
      "assetId": "as87",
      "code": "TE-MON-009",
      "type": "Monitor",
      "brandModel": "LG 22MP410",
      "since": "2026-05-19",
      "allocationId": "al87",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Priya S.",
     "name": "Priya S.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as88",
      "code": "TE-LAP-028",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2026-07-04",
      "allocationId": "al88",
      "unclear": false
     },
     {
      "assetId": "as89",
      "code": "TE-MS-010",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2025-12-15",
      "allocationId": "al89",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Rahul T.",
     "name": "Rahul T.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as90",
      "code": "TE-LAP-029",
      "type": "Laptop",
      "brandModel": "Lenovo ThinkPad E14 G4",
      "since": "2026-08-01",
      "allocationId": "al90",
      "unclear": false
     },
     {
      "assetId": "as91",
      "code": "TE-MON-010",
      "type": "Monitor",
      "brandModel": "Dell P2422H 24\"",
      "since": "2026-02-24",
      "allocationId": "al91",
      "unclear": false
     },
     {
      "assetId": "as92",
      "code": "TE-CH-010",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2026-07-29",
      "allocationId": "al92",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Ravi K.",
     "name": "Ravi K.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as93",
      "code": "TE-LAP-030",
      "type": "Laptop",
      "brandModel": "HP ProBook 440 G8",
      "since": "2025-07-13",
      "allocationId": "al93",
      "unclear": false
     },
     {
      "assetId": "as94",
      "code": "TE-HS-008",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2026-01-26",
      "allocationId": "al94",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Riya G.",
     "name": "Riya G.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as95",
      "code": "TE-LAP-031",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2025-10-12",
      "allocationId": "al95",
      "unclear": false
     },
     {
      "assetId": "as96",
      "code": "TE-MON-011",
      "type": "Monitor",
      "brandModel": "LG P2422H 24\"",
      "since": "2025-10-15",
      "allocationId": "al96",
      "unclear": false
     },
     {
      "assetId": "as97",
      "code": "TE-MOB-014",
      "type": "Mobile",
      "brandModel": "Honor 8X",
      "since": "2026-07-11",
      "allocationId": "al97",
      "unclear": false
     },
     {
      "assetId": "as98",
      "code": "TE-SIM-014",
      "type": "SIM",
      "brandModel": "Airtel Postpaid ₹399",
      "since": "2026-05-26",
      "allocationId": "al98",
      "unclear": false
     },
     {
      "assetId": "as99",
      "code": "TE-MS-011",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2026-08-01",
      "allocationId": "al99",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Rohit T.",
     "name": "Rohit T.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as100",
      "code": "TE-LAP-032",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2025-07-26",
      "allocationId": "al100",
      "unclear": false
     },
     {
      "assetId": "as101",
      "code": "TE-MOB-015",
      "type": "Mobile",
      "brandModel": "Honor 8X",
      "since": "2026-08-17",
      "allocationId": "al101",
      "unclear": false
     },
     {
      "assetId": "as102",
      "code": "TE-SIM-015",
      "type": "SIM",
      "brandModel": "Airtel Postpaid ₹399",
      "since": "2026-04-18",
      "allocationId": "al102",
      "unclear": false
     },
     {
      "assetId": "as103",
      "code": "TE-CH-011",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2025-10-30",
      "allocationId": "al103",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Sakshi B.",
     "name": "Sakshi B.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as104",
      "code": "TE-LAP-033",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2025-09-18",
      "allocationId": "al104",
      "unclear": false
     },
     {
      "assetId": "as105",
      "code": "TE-MOB-016",
      "type": "Mobile",
      "brandModel": "Honor 8X",
      "since": "2026-06-10",
      "allocationId": "al105",
      "unclear": false
     },
     {
      "assetId": "as106",
      "code": "TE-SIM-016",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-02-21",
      "allocationId": "al106",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Salman Q.",
     "name": "Salman Q.",
     "department": "Sales Delivery"
    },
    "left": false,
    "items": [
     {
      "assetId": "as107",
      "code": "TE-LAP-034",
      "type": "Laptop",
      "brandModel": "Lenovo IdeaPad 3",
      "since": "2026-08-15",
      "allocationId": "al107",
      "unclear": false
     },
     {
      "assetId": "as108",
      "code": "TE-MOB-017",
      "type": "Mobile",
      "brandModel": "Honor 8X",
      "since": "2026-07-03",
      "allocationId": "al108",
      "unclear": false
     },
     {
      "assetId": "as109",
      "code": "TE-SIM-017",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2025-12-12",
      "allocationId": "al109",
      "unclear": false
     },
     {
      "assetId": "as110",
      "code": "TE-MS-012",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2025-10-25",
      "allocationId": "al110",
      "unclear": false
     },
     {
      "assetId": "as111",
      "code": "TE-HS-009",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2026-07-05",
      "allocationId": "al111",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Sneha L.",
     "name": "Sneha L.",
     "department": "Platform"
    },
    "left": false,
    "items": [
     {
      "assetId": "as112",
      "code": "TE-LAP-035",
      "type": "Laptop",
      "brandModel": "HP EliteBook 840 G6",
      "since": "2025-11-11",
      "allocationId": "al112",
      "unclear": false
     },
     {
      "assetId": "as113",
      "code": "TE-MON-012",
      "type": "Monitor",
      "brandModel": "LG 22MP410",
      "since": "2026-07-08",
      "allocationId": "al113",
      "unclear": false
     },
     {
      "assetId": "as114",
      "code": "TE-CH-012",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2025-10-14",
      "allocationId": "al114",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Tanvi H.",
     "name": "Tanvi H.",
     "department": "Leadership"
    },
    "left": false,
    "items": [
     {
      "assetId": "as115",
      "code": "TE-LAP-036",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2026-01-23",
      "allocationId": "al115",
      "unclear": false
     },
     {
      "assetId": "as116",
      "code": "TE-MOB-018",
      "type": "Mobile",
      "brandModel": "Honor A14",
      "since": "2026-10-04",
      "allocationId": "al116",
      "unclear": false
     },
     {
      "assetId": "as117",
      "code": "TE-SIM-018",
      "type": "SIM",
      "brandModel": "Airtel Postpaid ₹399",
      "since": "2026-06-09",
      "allocationId": "al117",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Varun K.",
     "name": "Varun K.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as118",
      "code": "TE-LAP-037",
      "type": "Laptop",
      "brandModel": "Dell Latitude 5490",
      "since": "2026-01-02",
      "allocationId": "al118",
      "unclear": false
     },
     {
      "assetId": "as119",
      "code": "TE-MON-013",
      "type": "Monitor",
      "brandModel": "Dell 22MP410",
      "since": "2026-08-31",
      "allocationId": "al119",
      "unclear": false
     },
     {
      "assetId": "as120",
      "code": "TE-MS-013",
      "type": "Mouse",
      "brandModel": "Logitech B100",
      "since": "2026-07-23",
      "allocationId": "al120",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Vikram R.",
     "name": "Vikram R.",
     "department": "Corporate Training"
    },
    "left": false,
    "items": [
     {
      "assetId": "as121",
      "code": "TE-LAP-038",
      "type": "Laptop",
      "brandModel": "Apple MacBook Air M1",
      "since": "2025-06-20",
      "allocationId": "al121",
      "unclear": false
     },
     {
      "assetId": "as122",
      "code": "TE-MOB-019",
      "type": "Mobile",
      "brandModel": "Honor 8X",
      "since": "2026-02-24",
      "allocationId": "al122",
      "unclear": false
     },
     {
      "assetId": "as123",
      "code": "TE-SIM-019",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-02-26",
      "allocationId": "al123",
      "unclear": false
     },
     {
      "assetId": "as124",
      "code": "TE-HS-010",
      "type": "Headset",
      "brandModel": "Jabra Evolve 20",
      "since": "2026-01-25",
      "allocationId": "al124",
      "unclear": false
     },
     {
      "assetId": "as125",
      "code": "TE-CH-013",
      "type": "Charger",
      "brandModel": "HP 65W USB-C",
      "since": "2026-07-02",
      "allocationId": "al125",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Rohan D.",
     "name": "Rohan D.",
     "department": "Sales Delivery"
    },
    "left": true,
    "items": [
     {
      "assetId": "as131",
      "code": "TE-LAP-039",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2025-12-27",
      "allocationId": "al131",
      "unclear": false
     },
     {
      "assetId": "as132",
      "code": "TE-MOB-020",
      "type": "Mobile",
      "brandModel": "Honor 8X",
      "since": "2026-04-06",
      "allocationId": "al132",
      "unclear": false
     },
     {
      "assetId": "as133",
      "code": "TE-SIM-020",
      "type": "SIM",
      "brandModel": "Jio Postpaid ₹399",
      "since": "2026-04-06",
      "allocationId": "al133",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Shreya M.",
     "name": "Shreya M.",
     "department": "Corporate Training"
    },
    "left": true,
    "items": [
     {
      "assetId": "as134",
      "code": "TE-LAP-040",
      "type": "Laptop",
      "brandModel": "HP ZBook 17 G4",
      "since": "2026-01-13",
      "allocationId": "al134",
      "unclear": false
     },
     {
      "assetId": "as135",
      "code": "TE-MON-014",
      "type": "Monitor",
      "brandModel": "Dell P2422H 24\"",
      "since": "2026-04-23",
      "allocationId": "al135",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Nitin G.",
     "name": "Nitin G.",
     "department": "Platform"
    },
    "left": true,
    "items": [
     {
      "assetId": "as136",
      "code": "TE-LAP-041",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2026-01-25",
      "allocationId": "al136",
      "unclear": false
     }
    ]
   },
   {
    "person": {
     "id": "Alok P.",
     "name": "Alok P.",
     "department": "Corporate Training"
    },
    "left": true,
    "items": [
     {
      "assetId": "as137",
      "code": "TE-LAP-042",
      "type": "Laptop",
      "brandModel": "Dell Latitude 3410",
      "since": "2025-12-13",
      "allocationId": "al137",
      "unclear": false
     },
     {
      "assetId": "as138",
      "code": "TE-MON-015",
      "type": "Monitor",
      "brandModel": "Dell P2422H 24\"",
      "since": "2026-03-23",
      "allocationId": "al138",
      "unclear": false
     }
    ]
   }
  ],
  "attentionCount": 17,
  "total": 194,
  "can": {
   "register": true,
   "stockActions": true,
   "adminActions": false
  },
  "types": [
   {
    "id": "type-Laptop",
    "label": "Laptop",
    "codePrefix": "LAP"
   },
   {
    "id": "type-Desktop PC",
    "label": "Desktop PC",
    "codePrefix": "PC"
   },
   {
    "id": "type-Monitor",
    "label": "Monitor",
    "codePrefix": "MON"
   },
   {
    "id": "type-Keyboard",
    "label": "Keyboard",
    "codePrefix": "KB"
   },
   {
    "id": "type-Mouse",
    "label": "Mouse",
    "codePrefix": "MS"
   },
   {
    "id": "type-Headset",
    "label": "Headset",
    "codePrefix": "HS"
   },
   {
    "id": "type-Cables",
    "label": "Cables",
    "codePrefix": "CB"
   },
   {
    "id": "type-Charger",
    "label": "Charger",
    "codePrefix": "CH"
   },
   {
    "id": "type-Mobile",
    "label": "Mobile",
    "codePrefix": "MOB"
   },
   {
    "id": "type-SIM",
    "label": "SIM",
    "codePrefix": "SIM"
   }
  ]
 },
 "requests": {
  "requests": [
   {
    "id": "rq0",
    "code": "REQ-1043",
    "kind": "Replacement",
    "person": {
     "id": "Farhan A.",
     "name": "Farhan A.",
     "department": "Corporate Training"
    },
    "items": "Mobile",
    "reason": "Current one not working well",
    "raisedOn": "2026-11-21",
    "waitingDays": 9,
    "status": "Manager approved",
    "decision": null,
    "via": "ticket",
    "open": true
   },
   {
    "id": "rq1",
    "code": "REQ-1041",
    "kind": "Replacement",
    "person": {
     "id": "Rahul T.",
     "name": "Rahul T.",
     "department": "Corporate Training"
    },
    "items": "Laptop",
    "reason": "Current one not working well",
    "raisedOn": "2026-11-24",
    "waitingDays": 6,
    "status": "Manager approved",
    "decision": null,
    "via": "ticket",
    "open": true
   },
   {
    "id": "rq2",
    "code": "REQ-1046",
    "kind": "New",
    "person": {
     "id": "Tanvi H.",
     "name": "Tanvi H.",
     "department": "Leadership"
    },
    "items": "Laptop",
    "reason": "Needed for my work",
    "raisedOn": "2026-11-26",
    "waitingDays": 4,
    "status": "Manager approved",
    "decision": null,
    "via": "ticket",
    "open": true
   },
   {
    "id": "rq3",
    "code": "REQ-1045",
    "kind": "Replacement",
    "person": {
     "id": "Mohit C.",
     "name": "Mohit C.",
     "department": "Sales Delivery"
    },
    "items": "Headset",
    "reason": "Current one not working well",
    "raisedOn": "2026-11-27",
    "waitingDays": 3,
    "status": "Manager approved",
    "decision": null,
    "via": "ticket",
    "open": true
   },
   {
    "id": "rq4",
    "code": "REQ-1042",
    "kind": "New",
    "person": {
     "id": "Neha P.",
     "name": "Neha P.",
     "department": "Sales Delivery"
    },
    "items": "Monitor",
    "reason": "Needed for my work",
    "raisedOn": "2026-11-28",
    "waitingDays": 2,
    "status": "Submitted",
    "decision": null,
    "via": "ticket",
    "open": true
   },
   {
    "id": "rq5",
    "code": "REQ-1040",
    "kind": "New",
    "person": {
     "id": "Kavya N.",
     "name": "Kavya N.",
     "department": "Sales Delivery"
    },
    "items": "Laptop",
    "reason": "Needed for my work",
    "raisedOn": "2026-11-29",
    "waitingDays": 1,
    "status": "Submitted",
    "decision": null,
    "via": "ticket",
    "open": true
   },
   {
    "id": "rq6",
    "code": "REQ-1044",
    "kind": "New",
    "person": {
     "id": "Isha V.",
     "name": "Isha V.",
     "department": "Sales Delivery"
    },
    "items": "SIM",
    "reason": "Needed for my work",
    "raisedOn": "2026-11-30",
    "waitingDays": 0,
    "status": "Submitted",
    "decision": null,
    "via": "ticket",
    "open": true
   }
  ],
  "forms": [
   {
    "id": "af0",
    "code": "AF-261128-034",
    "purpose": "Repair",
    "status": "SENT",
    "recipient": "Rahul T.",
    "sentOn": "2026-11-28",
    "items": 1
   },
   {
    "id": "af1",
    "code": "AF-261125-120",
    "purpose": "Return",
    "status": "SENT",
    "recipient": "Rohan D.",
    "sentOn": "2026-11-25",
    "items": 3
   },
   {
    "id": "af2",
    "code": "AF-261118-018",
    "purpose": "Issue",
    "status": "SIGNED",
    "recipient": "Kavya N.",
    "sentOn": "2026-11-18",
    "items": 4
   },
   {
    "id": "af3",
    "code": "AF-261112-046",
    "purpose": "Issue",
    "status": "SIGNED",
    "recipient": "Isha V.",
    "sentOn": "2026-11-12",
    "items": 2
   }
  ],
  "movements": [
   {
    "allocationId": "mv0",
    "assetId": "as9",
    "code": "TE-MON-002",
    "type": "Monitor",
    "person": "Akash P.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv1",
    "assetId": "as21",
    "code": "TE-MOB-004",
    "type": "Mobile",
    "person": "Bhavna J.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv2",
    "assetId": "as25",
    "code": "TE-CH-003",
    "type": "Charger",
    "person": "Chirag D.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv3",
    "assetId": "as27",
    "code": "TE-MON-003",
    "type": "Monitor",
    "person": "Deepa S.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv4",
    "assetId": "as57",
    "code": "TE-HS-005",
    "type": "Headset",
    "person": "Kiran V.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv5",
    "assetId": "as60",
    "code": "TE-MS-007",
    "type": "Mouse",
    "person": "Komal P.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv6",
    "assetId": "as69",
    "code": "TE-HS-006",
    "type": "Headset",
    "person": "Meera J.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv7",
    "assetId": "as71",
    "code": "TE-MOB-010",
    "type": "Mobile",
    "person": "Mohit C.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv8",
    "assetId": "as76",
    "code": "TE-SIM-011",
    "type": "SIM",
    "person": "Neha P.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv9",
    "assetId": "as83",
    "code": "TE-SIM-013",
    "type": "SIM",
    "person": "Pooja D.",
    "kind": "GIVEN",
    "on": "2026-10-15"
   },
   {
    "allocationId": "mv10",
    "assetId": "as3",
    "code": "TE-SIM-001",
    "type": "SIM",
    "person": "Aarav S.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv11",
    "assetId": "as18",
    "code": "TE-SIM-003",
    "type": "SIM",
    "person": "Asha M.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv12",
    "assetId": "as21",
    "code": "TE-MOB-004",
    "type": "Mobile",
    "person": "Sameer V.",
    "kind": "RETURNED",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv13",
    "assetId": "as23",
    "code": "TE-MS-003",
    "type": "Mouse",
    "person": "Bhavna J.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv14",
    "assetId": "as25",
    "code": "TE-CH-003",
    "type": "Charger",
    "person": "Harsh K.",
    "kind": "RETURNED",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv15",
    "assetId": "as29",
    "code": "TE-MS-004",
    "type": "Mouse",
    "person": "Dev T.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv16",
    "assetId": "as36",
    "code": "TE-LAP-012",
    "type": "Laptop",
    "person": "Farhan A.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv17",
    "assetId": "as48",
    "code": "—",
    "type": "Laptop",
    "person": "Kavya N.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv18",
    "assetId": "as49",
    "code": "TE-MOB-008",
    "type": "Mobile",
    "person": "Kavya N.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv19",
    "assetId": "as59",
    "code": "TE-MON-007",
    "type": "Monitor",
    "person": "Komal P.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv20",
    "assetId": "as60",
    "code": "TE-MS-007",
    "type": "Mouse",
    "person": "Lata P.",
    "kind": "RETURNED",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv21",
    "assetId": "as66",
    "code": "TE-SIM-009",
    "type": "SIM",
    "person": "Meena R.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv22",
    "assetId": "as80",
    "code": "TE-MS-009",
    "type": "Mouse",
    "person": "Nikhil A.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv23",
    "assetId": "as83",
    "code": "TE-SIM-013",
    "type": "SIM",
    "person": "Kunal D.",
    "kind": "RETURNED",
    "on": "2026-09-15"
   },
   {
    "allocationId": "mv24",
    "assetId": "as116",
    "code": "TE-MOB-018",
    "type": "Mobile",
    "person": "Tanvi H.",
    "kind": "GIVEN",
    "on": "2026-09-15"
   }
  ],
  "can": {
   "register": true,
   "stockActions": true,
   "adminActions": false
  },
  "alertDays": 3
 }
} as unknown as AssetsFixture;
