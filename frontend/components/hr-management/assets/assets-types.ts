// Copy of backend/src/modules/platform/hr-analytics/assets/hr-assets.types.ts (the response shapes).
/**
 * HR Management -> Assets: what the page receives. Every number is worked out
 * on the server from the existing Inventory tables; nothing here needs a new
 * field. Figures that would need the schema proposal are null ("—").
 */

/** Where an item is today. LEFT = returned to the vendor, scrapped, sold or lost (retired; not counted as stock). */
export type AssetState = 'IN_USE' | 'SPARE' | 'RESERVED' | 'IN_REPAIR' | 'WITH_LEAVER' | 'LEFT';

export interface AssetsRange {
  /** The month the oldest item in stock was added ("All time" starts here). */
  earliestMonth?: string | null;
  /** True when dates were picked; false = All time. */
  datesPicked?: boolean;
  fromMonth: string;
  toMonth: string;
  /** First and last day counted, yyyy-MM-dd (the last is today while the range runs). */
  from: string;
  until: string;
  today: string;
  fyStartMonth: number;
}

export interface FilterOption {
  id: string;
  label: string;
}

/** The header filters' choices. The newer lists are optional so an older response (or the design fixture) still renders; a missing list offers only "All". */
export interface AssetsFilterOptions {
  departments: FilterOption[];
  types: FilterOption[];
  /** The asset type's category; "none" = a type with no category. */
  categories?: FilterOption[];
  /** The company (entity) that owns or rents the item; "none" = not recorded. */
  entities?: FilterOption[];
  /** Brand and model as written; "none" = not recorded. */
  models?: FilterOption[];
  statuses?: FilterOption[];
  ownerships?: FilterOption[];
  /** Financial year of the date bought or rented, else of the day it was registered ("fy2025"). */
  years?: FilterOption[];
  warranties?: FilterOption[];
  ages?: FilterOption[];
}

/**
 * What the viewer may do. Actions call the existing Inventory endpoints, which
 * keep their own checks; these flags only grey out what would be refused.
 */
export interface AssetsCan {
  /** Add one asset, edit an asset, resolve an unclear record (HR flag or admin). */
  register: boolean;
  /** Issue, return, repair, back from repair: HR flag or admin (question 7). */
  stockActions: boolean;
  /** New type, deciding old-style requests and deciding a manager step on the manager's behalf (with a reason): admins only. */
  adminActions: boolean;
}

export interface MonthAmount {
  month: string;
  label: string;
  amount: number;
}

export interface AssetsKpis {
  total: number;
  byOwnership: { owned: number; rented: number };
  inUse: number;
  spare: number;
  /** Joiners starting in the next 30 days, shown next to Spare. */
  joinersNext30: number;
  needsAttention: {
    count: number;
    inRepair: number;
    withLeavers: number;
    unclear: number;
    /** Repairs out more than 14 days. */
    longRepairs: number;
    /** Condition recorded as Damaged (may also be in repair or with a leaver). */
    damaged: number;
    /** Marked missing (missingSince set). */
    missing: number;
    alert: boolean;
  };
  /** Items needing nothing ÷ all items: in repair, with a leaver, unclear, damaged and missing are not healthy. */
  healthRate: { pct: number | null; healthy: number; total: number };
  /** Distinct current holders of the items in use (by person, else by the holder's name). Absent in an older response. */
  inUseHolders?: number;
  unassigned90: number;
  /** Purchase price of the unassigned 90+ days items (owned ones); null when none has a price. */
  unassignedValue?: ItemsWorth;
  spareValue?: ItemsWorth;
  /** Sum of the rented items' monthly rent (null when none has one); missing = rented items with no rent. Bars = rent payments. */
  monthlyRent: { amount: number | null; items?: number; missing?: number; bars: MonthAmount[] };
  /** Repairs reported in the dates: final cost, else the estimate (null when none has a cost; 0 when there are none). */
  repairCost: { amount: number | null; bars: MonthAmount[]; count?: number; missingCost?: number; avgDaysOut?: number | null; completed?: number; open?: number };
}

export interface ItemsWorth {
  amount: number | null;
  /** Owned items with no purchase price. */
  missing: number;
  /** Rented items (no purchase price to add). */
  rented: number;
}

export interface PersonRef {
  id: string | null;
  name: string;
  department: string | null;
  /** Job title from the profile; null when not recorded (absent from older servers). */
  designation?: string | null;
}

export interface TypeLine {
  id: string;
  label: string;
  total: number;
  inUse: number;
  spare: number;
  reserved: number;
  inRepair: number;
  withLeavers: number;
  /** Condition Damaged; may overlap the states above. */
  damaged?: number;
  /** Marked missing; may overlap the states above. */
  missing?: number;
}

export interface DepartmentLine {
  id: string;
  label: string;
  items: number;
  people: number;
  perPerson: number | null;
  inRepair: number;
  withLeavers: number;
}

export interface AttentionRow {
  assetId: string;
  code: string;
  type: string;
  /** The first that applies: missing, in repair, with a leaver, unclear, damaged. */
  reason: 'MISSING' | 'IN_REPAIR' | 'WITH_LEAVER' | 'UNCLEAR' | 'DAMAGED';
  holder: PersonRef | null;
  since: string | null;
  days: number | null;
}

export interface AssetsTabData {
  scope: 'COMPANY';
  generatedAt: string;
  range: AssetsRange;
  filters: AssetsFilterOptions;
  can: AssetsCan;
  kpis: AssetsKpis;
  next30: {
    joiners: Array<{ id: string; name: string; department: string | null; joinsOn: string; items: number }>;
    leavers: Array<{ id: string; name: string; department: string | null; leavesOn: string; items: number }>;
    /** Absent in an older response (or the design fixture): the legend then reads "—". */
    returns?: Array<{ assetId: string; code: string; type: string; person: PersonRef; dueOn: string; why: 'RETURN_DATE' | 'LEAVING' }>;
    warranties?: Array<{ assetId: string; code: string; type: string; endsOn: string }>;
    renewals?: Array<{ assetId: string; code: string; type: string; renewsOn: string }>;
    backFromRepair?: Array<{ assetId: string; code: string; type: string; expectedOn: string }>;
    /** One point per day from today to today + 30. joiners = joiners holding nothing. */
    days?: Array<{ day: string; returns: number; joiners: number; warranties: number; renewals: number; repairs: number }>;
  };
  byType: TypeLine[];
  byDepartment: DepartmentLine[];
  topHolders: Array<{ person: PersonRef; items: number; types: string[] }>;
  available: Array<{ type: string; ready: number; checkFirst: number }>;
  attention: AttentionRow[];
  repairsByMonth: Array<{ month: string; label: string; count: number; cost: number }>;
  /** Age from the acquisition date: under 1 y, 1–2, 2–3, 3–4, 4+, unknown. */
  ageByType: Array<{ type: string; buckets: [number, number, number, number, number, number] }>;
  repairsPer10ByAge: Array<{ bucket: string; items: number; repairs: number; per10: number | null }>;
  configurations: Array<{ type: string; config: string; count: number }>;
  lifecycle: {
    byYear: Array<{ year: string; bought: number; rented: number; left: number }>;
    whyLeft: Array<{ reason: string; count: number }>;
    movesByMonth: Array<{ month: string; label: string; given: number; returned: number }>;
  };
  money: {
    valueByType: Array<{ type: string; bought: number | null; rentYear: number | null }>;
    rentByMonth: MonthAmount[];
    rentVsBuy: { rented: { items: number; rentYear: number | null }; owned: { items: number; value: number | null } };
    byVendor: Array<{ vendor: string; bought: number; rented: number }>;
  };
  handledByAdmin: Array<{ actor: string; given: number; taken: number; repairs: number }>;
  completeness: Array<{ field: string; label: string; filled: number; total: number }>;
  /** Design parts shown as "Needs the approved schema change". */
  needsSchema: string[];
  /** Health by company, repairs by problem, configuration explorer, holder figures. Absent in an older response (the cards then read "—"). */
  health?: AssetsHealth;
  assumptions: { waitingAlertDays: number; unassignedDays: number; longRepairDays: number };
}

/** brand / problem null = "Not recorded" (counted in its own row, never dropped). Same shape as the backend's AssetsHealth. */
export interface AssetsHealth {
  byCompany: Array<{
    typeId: string; type: string; brand: string | null; items: number;
    healthy: number; inRepair: number; damaged: number; missing: number; withLeavers: number;
    repairs: number; per10: number | null;
  }>;
  byProblem: { types: string[]; rows: Array<{ problem: string | null; repairs: number; byType: number[]; cost: number | null }> };
  configurations: Array<{
    typeId: string; type: string; items: number; specsRecorded: number;
    dims: Array<{ key: 'ramGb' | 'storageGb' | 'cpu'; label: string; values: Array<{ value: string; items: number; attention: number }> }>;
  }>;
  holders: {
    activePeople: number;
    noComputer: number | null;
    noComputerWhy: string | null;
    inUseItems: number;
    holders: number;
    itemsPerHolder: number | null;
    itemsPerHolderWhy: string | null;
  };
}

/** Structured specs (types with hasSpecs only). Text values; anything not recorded is absent. */
export interface AssetSpecs {
  cpu?: string;
  ramGb?: string;
  storageGb?: string;
  other?: string;
}

/** The item's condition as last recorded. */
export type AssetCondition = 'NEW' | 'GOOD' | 'FAIR' | 'DAMAGED';

export interface RegisterAssetRow {
  id: string;
  code: string;
  typeId: string | null;
  type: string;
  /** The type asks for structured specs (laptops, desktops). */
  hasSpecs: boolean;
  /** "Brand model" (older rows: as typed, brand and model may be null). */
  brandModel: string;
  brand: string | null;
  model: string | null;
  specification: string | null;
  specs: AssetSpecs | null;
  /** The serial number; older rows kept it in modelNumber. */
  serial: string | null;
  warrantyEndsOn: string | null;
  condition: AssetCondition | null;
  /** The company / entity that owns or rents it: Company, VRN, Dot & Dash or a rental company typed by hand. */
  entityName: string | null;
  ownership: string;
  vendor: string | null;
  acquiredOn: string | null;
  cost: number | null;
  rent: number | null;
  status: string;
  state: AssetState;
  holder: PersonRef | null;
  since: string | null;
  /** The open allocation (for Return and Resolve). */
  allocationId: string | null;
  /** How sure the holder is (null when nobody holds it). NAME_SUGGESTED: HR may Confirm. NOT_CONFIRMED: HR sets the holder. */
  holderState?: 'CONFIRMED' | 'ID_MATCH' | 'NAME_SUGGESTED' | 'NOT_CONFIRMED' | null;
  /** The open repair (for Back from repair). */
  openRepairId: string | null;
  unclear: boolean;
  attention: boolean;
  chargerIncluded: boolean;
  notes: string | null;
  /** Missing since (yyyy-MM-dd); null when not missing. */
  missingSince?: string | null;
  lastSeenNote?: string | null;
  /** Retired (sold, lost, scrapped or returned to the vendor through Retire): the day, who and why; null when not recorded. */
  retiredOn?: string | null;
  retiredBy?: string | null;
  retiredReason?: string | null;
}

export interface RegisterPersonRow {
  person: PersonRef;
  left: boolean;
  items: Array<{ assetId: string; code: string; type: string; brandModel: string; since: string | null; allocationId: string; unclear: boolean }>;
}

export interface AssetsRegisterData {
  view: 'asset' | 'person';
  assets: RegisterAssetRow[];
  people: RegisterPersonRow[];
  attentionCount: number;
  total: number;
  can: AssetsCan;
  types: Array<{ id: string; label: string; codePrefix: string | null; hasSpecs: boolean }>;
}

export interface AssetRequestRow {
  id: string;
  code: string;
  kind: string;
  person: PersonRef;
  items: string;
  reason: string;
  raisedOn: string;
  waitingDays: number;
  status: string;
  decision: string | null;
  /** 'ticket' = decide through /asset-tickets/:id/decide; 'legacy' = PATCH /assets/requests/:id (admins). */
  via: 'ticket' | 'legacy';
  /** The ticket behind the request: a click on the row opens it. */
  ticketId?: string | null;
  /** Waiting for a decision. */
  open: boolean;
  // Block 7 item 3a (optional: the dev fixture predates them).
  /** The kind in words ("Give to a colleague"); show this, not the raw request type. */
  kindLabel?: string;
  /** HR's next button: decide (Approve / Reject), ready (Ready to collect), handover (Handed over); null when nothing is left. */
  next?: 'decide' | 'ready' | 'handover' | null;
  /** Give to a colleague: who it goes to; null when not recorded. */
  transferTo?: string | null;
  /** Lost or stolen: when last seen (yyyy-MM-dd) and where. */
  lostOn?: string | null;
  lostPlace?: string | null;
  readyOn?: string | null;
  handedOverOn?: string | null;
  cancelledOn?: string | null;
  cancelReason?: string | null;
  /** Its asset is on an earlier open ticket: why it waits, in words. */
  onHold?: string | null;
  /** How many photos the request has; a "Photo" tag shows when any. */
  photos?: number;
  /** Block 7 item 8: waiting for this manager before HR ("Not recorded" when unnamed); null otherwise. */
  waitingForManager?: string | null;
  /** The Form button: open the form sent for it, send one (these purposes), or why not. Absent in the dev fixture. */
  form?: RequestForm;
}

export type FormPurpose = 'ASSIGN' | 'HANDOVER';
export type RequestForm =
  | { kind: 'open'; id: string; code: string; status: string }
  /** together: Give to a colleague, sent at once (one form to each person). */
  | { kind: 'send'; purposes: FormPurpose[]; together?: boolean }
  | { kind: 'none'; why: string };

export interface AssetsRequestsData {
  requests: AssetRequestRow[];
  /** Header: "N waiting for a decision · N to hand over". */
  counts?: { waiting: number; toHandOver: number };
  /** department: the recipient's department recorded on the form (absent from older servers). */
  forms: Array<{ id: string; code: string; purpose: string; status: string; recipient: string; department?: string | null; sentOn: string; items: number }>;
  /** department: the holder's current department (absent from older servers). */
  movements: Array<{ allocationId: string; assetId: string; code: string; type: string; person: string; department?: string | null; kind: 'GIVEN' | 'RETURNED'; on: string }>;
  can: AssetsCan;
  alertDays: number;
}

export interface AssetStory {
  asset: RegisterAssetRow;
  events: Array<{ on: string; kind: 'REGISTERED' | 'GIVEN' | 'RETURNED' | 'REPAIR' | 'BACK_FROM_REPAIR' | 'CHANGE' | 'MISSING' | 'FOUND' | 'RETIRED'; text: string; by: string | null }>;
}
