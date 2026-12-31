/**
 * HR Management -> Assets: what the page receives. Every number is worked out
 * on the server from the existing Inventory tables; nothing here needs a new
 * field. Figures that would need the schema proposal are null ("—").
 */

/** Where an item is today. LEFT = returned to the vendor, scrapped, sold or lost (retired; not counted as stock). */
export type AssetState = 'IN_USE' | 'SPARE' | 'RESERVED' | 'IN_REPAIR' | 'WITH_LEAVER' | 'LEFT';

export interface AssetsRange {
  fromMonth: string;
  toMonth: string;
  /** First and last day counted, yyyy-MM-dd (the last is today while the range runs). */
  from: string;
  until: string;
  today: string;
  fyStartMonth: number;
  /** The month the oldest item in stock was added ("All time" starts here). */
  earliestMonth?: string | null;
  /** True when dates were picked: only items added in them are counted. False = All time. */
  datesPicked?: boolean;
}

export interface FilterOption {
  id: string;
  label: string;
}

/** The header filters' choices. Categories, companies, models and years come from the items in stock; the rest are fixed lists. */
export interface AssetsFilterOptions {
  departments: FilterOption[];
  types: FilterOption[];
  /** The asset type's category; "none" = a type with no category. */
  categories: FilterOption[];
  /** The company (entity) that owns or rents the item; "none" = not recorded. */
  entities: FilterOption[];
  /** Brand and model as written; "none" = not recorded. */
  models: FilterOption[];
  statuses: FilterOption[];
  ownerships: FilterOption[];
  /** Financial year of the date bought or rented, else of the day it was registered ("fy2025"). */
  years: FilterOption[];
  warranties: FilterOption[];
  ages: FilterOption[];
}

/**
 * What the viewer may do. Actions call the existing Inventory endpoints, which
 * keep their own checks; these flags only grey out what would be refused.
 */
export interface AssetsCan {
  /** Add one asset, edit an asset, resolve an unclear record (HR flag or admin). */
  register: boolean;
  /** Issue, return, repair, back from repair: HR flag or admin (owner's decision, question 7). */
  stockActions: boolean;
  /** New type, deciding old-style requests (/assets/*: still admins only), and deciding a manager step on the manager's behalf with a reason. */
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
  /** Distinct current holders of the items in use: by person, else by the holder's name (trimmed, any case) when it matches no one. */
  inUseHolders: number;
  unassigned90: number;
  /** Purchase price of the unassigned 90+ days items (owned ones; rented have no price). null when none has a price. */
  unassignedValue: ItemsWorth;
  /** Purchase price of the spare items, as above. */
  spareValue: ItemsWorth;
  /**
   * Sum of the monthly rent of the rented items in stock (null when none has a rent written down);
   * items = rented items, missing = rented items with no rent. Bars = rent payments of the last 6 months.
   */
  monthlyRent: { amount: number | null; items: number; missing: number; bars: MonthAmount[] };
  /**
   * Repairs reported in the dates picked on the items shown: sum of the final cost, else the estimate
   * (null when repairs exist but none has a cost; 0 when there are none). avgDaysOut: back date
   * (or today while open) minus the reported date, cancelled left out; null when none counts.
   */
  repairCost: { amount: number | null; bars: MonthAmount[]; count: number; missingCost: number; avgDaysOut: number | null; completed: number; open: number };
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
    /** Items due back: an open allocation's return date in the window (RETURN_DATE), or the holder's last working day (LEAVING). Earliest per item. */
    returns: Array<{ assetId: string; code: string; type: string; person: PersonRef; dueOn: string; why: 'RETURN_DATE' | 'LEAVING' }>;
    warranties: Array<{ assetId: string; code: string; type: string; endsOn: string }>;
    /** Rent renewal dates written on items. */
    renewals: Array<{ assetId: string; code: string; type: string; renewsOn: string }>;
    /** Open repairs with an expected completion date in the window. */
    backFromRepair: Array<{ assetId: string; code: string; type: string; expectedOn: string }>;
    /** One point per day from today to today + 30. joiners = joiners holding nothing. */
    days: Array<{ day: string; returns: number; joiners: number; warranties: number; renewals: number; repairs: number }>;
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
  /** Health by company, repair rate by company, repairs by problem, configuration explorer, holder figures. */
  health: AssetsHealth;
  assumptions: { waitingAlertDays: number; unassignedDays: number; longRepairDays: number };
}

/**
 * Asset health by company (brand), repairs by problem, the configuration
 * explorer (structured specs) and two holder figures. brand / problem null =
 * "Not recorded": such items are counted in their own row, never dropped.
 */
export interface AssetsHealth {
  /** One row per type and company, items shown today. Each item in one state: missing, in repair, damaged, with a leaver, else healthy (working or spare). */
  byCompany: Array<{
    typeId: string; type: string; brand: string | null; items: number;
    healthy: number; inRepair: number; damaged: number; missing: number; withLeavers: number;
    /** Repairs reported in the dates picked on these items, and per 10 items. */
    repairs: number; per10: number | null;
  }>;
  /** Repairs reported in the dates picked, by problem; byType follows types. cost null when no repair in the row has a cost. */
  byProblem: { types: string[]; rows: Array<{ problem: string | null; repairs: number; byType: number[]; cost: number | null }> };
  /** Types that ask for specs. value "Not recorded" = specs without this value; "Specs not recorded" = no specs on the item. attention = items needing attention. */
  configurations: Array<{
    typeId: string; type: string; items: number; specsRecorded: number;
    dims: Array<{ key: 'ramGb' | 'storageGb' | 'cpu'; label: string; values: Array<{ value: string; items: number; attention: number }> }>;
  }>;
  holders: {
    /** Current people in the department picked (not left, not joining later). */
    activePeople: number;
    /** Of them, holding no laptop or desktop (any open allocation of a type with specs, or named laptop / desktop / PC). null with a reason when there is nobody to count. */
    noComputer: number | null;
    noComputerWhy: string | null;
    /** Items in use with a holder ÷ distinct holders, 1 decimal; null with a reason when nobody holds one. */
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
  /** The company / entity that owns or rents it: Company, VRN or Dot & Dash. */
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
  /**
   * How sure the holder is, for the open allocation (null when nobody holds it):
   * CONFIRMED, ID_MATCH, NAME_SUGGESTED (HR may Confirm) or NOT_CONFIRMED (HR sets the holder).
   */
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
  /** The ticket behind the request, for opening it; null on old Inventory rows. */
  ticketId: string | null;
  /** Waiting for a decision. */
  open: boolean;
  /** The kind in words ("Give to a colleague"), never the raw request type. */
  kindLabel: string;
  /** HR's next button: decide (Approve / Reject), ready (Mark ready), handover (Handed over); null when nothing is left. */
  next: 'decide' | 'ready' | 'handover' | null;
  /** Give to a colleague: who it goes to; null when not recorded. */
  transferTo: string | null;
  /** Lost or stolen: when last seen (yyyy-MM-dd) and where; null when not recorded. */
  lostOn: string | null;
  lostPlace: string | null;
  /** yyyy-MM-dd (company time); null until it happens. */
  readyOn: string | null;
  handedOverOn: string | null;
  cancelledOn: string | null;
  cancelReason: string | null;
  /** Its asset is on an earlier open ticket: why it waits, in words. */
  onHold: string | null;
  /** How many photos the request has; the table shows a "Photo" tag when any. Never the files. */
  photos: number;
  /** Manager step: waiting for this manager before HR ("Not recorded" when unnamed); null otherwise. */
  waitingForManager: string | null;
  /** The Form button: open the form sent for it, send one (these purposes), or why not. */
  form: RequestForm;
}

export type FormPurpose = 'ASSIGN' | 'HANDOVER';
export type RequestForm =
  | { kind: 'open'; id: string; code: string; status: string }
  /** together: Give to a colleague, where these go out at once (one to each person) instead of from the form page. */
  | { kind: 'send'; purposes: FormPurpose[]; together?: boolean }
  | { kind: 'none'; why: string };

export interface AssetsRequestsData {
  requests: AssetRequestRow[];
  /** Header: "N waiting for a decision · N to hand over". */
  counts: { waiting: number; toHandOver: number };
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
