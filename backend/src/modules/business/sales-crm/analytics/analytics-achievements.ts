import type { ActivityEvent, PersonRef } from './analytics-activity';
import { rate } from './analytics-activity';

/**
 * The eight Overview achievement cards (2026-12-02). Pure: the service loads the rows, this module ranks them, so every rule is
 * unit-tested with fixed data.
 *
 * Shared rules:
 *   - actor credit: the person who performed the action (lead creator, call logger, follow-up completer, stage-change actor), never the
 *     lead's current owner;
 *   - only recorded action timestamps inside the selected period; history is never inferred from a lead's current stage;
 *   - a stage transition counts only when its previous and new stages differ;
 *   - lead cards count each distinct lead once per person per card (a lead moved into Level 4 twice is one); the same lead may count
 *     under several cards, and two people who each moved it are each credited;
 *   - the leader is decided by the count, never the percentage; joint leaders are all shown, each with their own percentage;
 *   - a zero denominator gives a null percentage (shown "—"); a card whose inputs could not be read is `unavailable`, never guessed.
 */
export const ACHIEVEMENT_KEYS = [
  'leadGeneration', 'topCalling', 'meetingMaker', 'meetingCompletion', 'topRequirement', 'trainingCompletion', 'leadClosure', 'repeatBusiness',
] as const;
export type AchievementKey = (typeof ACHIEVEMENT_KEYS)[number];

export const ACHIEVEMENT_TITLES: Record<AchievementKey, string> = {
  leadGeneration: 'Lead Generation Champion',
  topCalling: 'Top Calling Champion',
  meetingMaker: 'Meeting Maker',
  meetingCompletion: 'Meeting Completion Champion',
  topRequirement: 'Top Requirement Champion',
  trainingCompletion: 'Training Completion Leader',
  leadClosure: 'Lead Closure',
  repeatBusiness: 'Repeat Business Leader',
};

/** The stage a lead must move into for each transition card (from any other stage). Repeat Business is Level 6 → Level 4(A) only. */
export const TRANSITION_TARGETS = {
  meetingMaker: 'Level 3',
  meetingCompletion: 'Level 4',
  topRequirement: 'Level 4(A)',
  trainingCompletion: 'Level 4(B)',
  leadClosure: 'Closed',
} as const;
export const REPEAT_FROM = 'Level 6';
export const REPEAT_TO = 'Level 4(A)';

export interface CallBreakdown {
  /** Completed calls: logged call activities + call-type follow-ups marked Done. */
  total: number;
  /** Call-type follow-ups the person completed in the period. */
  completedFollowups: number;
  /** Call-type follow-ups due in the period that the person scheduled. */
  scheduledDue: number;
  /** Of those, the ones now completed. */
  scheduledCompleted: number;
  /** Calls logged as activities, outside any scheduled follow-up. */
  unscheduled: number;
}

export interface AchievementLeader {
  personId: string;
  personName: string;
  count: number;
  numerator: number;
  denominator: number;
  /** One decimal, or null when the denominator is zero. */
  percent: number | null;
  calls?: CallBreakdown;
}

export interface AchievementCard {
  key: AchievementKey;
  title: string;
  unit: 'lead' | 'call';
  /** ok: a leader; none: nobody achieved it in the period; unavailable: the inputs could not be read reliably. */
  status: 'ok' | 'none' | 'unavailable';
  leaders: AchievementLeader[];
  /**
   * The lagging side ("vs", 2026-12-02), on Lead Generation, Top Calling, Meeting Maker, Meeting Completion and Top Requirement only:
   * the lowest count among people with at least one item, all ties kept (A–Z). Empty when nobody qualifies or the lowest is also the top.
   */
  laggards: AchievementLeader[];
  definition: string;
  formula: string;
  denominatorLabel: string;
  transition: string | null;
  /** Data limits for this card in this period (attribution gaps, excluded records). */
  notes: string[];
  /** Why the card is unavailable. */
  reason?: string;
}

export interface AchievementsPayload {
  cards: AchievementCard[];
}

export interface StageTransitionRow { id: string; leadId: string; actorId: string; previousStage: string | null; newStage: string | null; occurredAt: Date }
export interface CreatedLeadRow { leadId: string; creatorId: string | null }
export interface CallFollowupDone { id: string; leadId: string; completerId: string }
export interface CallFollowupDue { id: string; creatorId: string; completed: boolean }
/** Every stage change of a lead (any actor, any time), oldest first, and its current stage. */
export interface LeadStageHistory { leadId: string; currentStage: string; changes: Array<{ id: string; previousStage: string | null; newStage: string | null; occurredAt: Date }> }

export interface AchievementInputs {
  people: PersonRef[];
  /** Canonical events by the people in view, in the period (`activityEvents`). */
  events: readonly ActivityEvent[];
  /** null = could not be read (the card is unavailable). */
  createdLeads: readonly CreatedLeadRow[] | null;
  transitions: readonly StageTransitionRow[] | null;
  callsDone: readonly CallFollowupDone[] | null;
  callsDue: readonly CallFollowupDue[] | null;
  /** Stage history of every in-view lead that was ever at Level 6. */
  level6History: readonly LeadStageHistory[] | null;
}

export const ACHIEVEMENTS_UNREADABLE = 'The records behind this card could not be read for this period, so no leader is shown.';

const DEFINITIONS: Record<AchievementKey, { definition: string; formula: string; denominatorLabel: string; transition: string | null }> = {
  leadGeneration: {
    definition: 'Leads the person created in the period.',
    formula: 'Leads created by the person ÷ all leads created in the selected scope and period × 100',
    denominatorLabel: 'leads created in scope', transition: null,
  },
  topCalling: {
    definition: 'Completed calls: calls logged as activities plus call-type follow-ups marked Done. Scheduled calls not yet done are excluded.',
    formula: 'Completed scheduled calls due in the period ÷ scheduled calls due in the period × 100. The leader is decided by completed calls, not this percentage.',
    denominatorLabel: 'scheduled calls due', transition: null,
  },
  meetingMaker: {
    definition: 'Distinct leads the person moved into Level 3.',
    formula: 'Leads moved into Level 3 ÷ leads the person worked on × 100',
    denominatorLabel: 'leads worked', transition: 'Any stage → Level 3',
  },
  meetingCompletion: {
    definition: 'Distinct leads the person moved into Level 4.',
    formula: 'Leads moved into Level 4 ÷ leads the person worked on × 100',
    denominatorLabel: 'leads worked', transition: 'Any stage → Level 4',
  },
  topRequirement: {
    definition: 'Distinct leads the person moved into Level 4(A), including moves from Level 6.',
    formula: 'Leads moved into Level 4(A) ÷ leads the person worked on × 100',
    denominatorLabel: 'leads worked', transition: 'Any stage → Level 4(A)',
  },
  trainingCompletion: {
    definition: 'Based on leads moved into Level 4(B), indicating training confirmation.',
    formula: 'Leads moved into Level 4(B) ÷ leads the person worked on × 100',
    denominatorLabel: 'leads worked', transition: 'Any stage → Level 4(B)',
  },
  leadClosure: {
    definition: 'Distinct leads the person moved to Closed, from any stage.',
    formula: 'Leads moved to Closed ÷ leads the person worked on × 100',
    denominatorLabel: 'leads worked', transition: 'Any stage → Closed',
  },
  repeatBusiness: {
    definition: 'Distinct leads the person moved from Level 6 to Level 4(A).',
    formula: 'Leads moved Level 6 → Level 4(A) ÷ leads the person worked on while the lead was at Level 6 × 100',
    denominatorLabel: 'Level 6 leads worked', transition: 'Level 6 → Level 4(A)',
  },
};

const add = (map: Map<string, Set<string>>, personId: string, id: string) => {
  const set = map.get(personId) ?? new Set<string>();
  set.add(id);
  map.set(personId, set);
};
const size = (map: Map<string, Set<string>>, personId: string) => map.get(personId)?.size ?? 0;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A real move: both stages recorded and different. */
export function isRealTransition(row: { previousStage: string | null; newStage: string | null }): boolean {
  return Boolean(row.previousStage?.trim() && row.newStage?.trim() && row.previousStage.trim() !== row.newStage.trim());
}

/**
 * The leaders of one card: everyone with the highest count (above zero), each with their own percentage, in name order. Nobody is
 * dropped from a tie, and the percentage never decides the leader.
 */
export function rankLeaders(rows: Array<Omit<AchievementLeader, 'percent'>>): AchievementLeader[] {
  const best = rows.reduce((max, row) => Math.max(max, row.count), 0);
  if (best <= 0) return [];
  return withPercent(rows.filter((row) => row.count === best));
}

/**
 * The lagging side of a card (2026-12-02): the same rule mirrored. Only people with at least one item take part; everyone on the lowest
 * count is kept (name order); the percentage never decides. Empty when nobody qualifies or the lowest count is also the top count
 * (one person, or everyone level), so a person is never shown against themselves.
 */
export function rankLaggards(rows: Array<Omit<AchievementLeader, 'percent'>>): AchievementLeader[] {
  const active = rows.filter((row) => row.count > 0);
  if (!active.length) return [];
  const best = Math.max(...active.map((row) => row.count));
  const worst = Math.min(...active.map((row) => row.count));
  if (worst === best) return [];
  return withPercent(active.filter((row) => row.count === worst));
}

function withPercent(rows: Array<Omit<AchievementLeader, 'percent'>>): AchievementLeader[] {
  return rows
    .map((row) => ({ ...row, percent: row.denominator > 0 ? rate(row.numerator, row.denominator) : null }))
    .sort((a, b) => a.personName.localeCompare(b.personName, 'en', { sensitivity: 'base' }) || (a.personId < b.personId ? -1 : 1));
}

/** The cards that show a lagging side next to the leader. */
export const VERSUS_KEYS: ReadonlySet<AchievementKey> = new Set(['leadGeneration', 'topCalling', 'meetingMaker', 'meetingCompletion', 'topRequirement']);

function card(key: AchievementKey, rows: Array<Omit<AchievementLeader, 'percent'>> | null, notes: string[] = [], reason = ACHIEVEMENTS_UNREADABLE): AchievementCard {
  const base = { key, title: ACHIEVEMENT_TITLES[key], unit: key === 'topCalling' ? ('call' as const) : ('lead' as const), ...DEFINITIONS[key] };
  if (!rows) return { ...base, status: 'unavailable', leaders: [], laggards: [], notes, reason };
  const leaders = rankLeaders(rows);
  const laggards = VERSUS_KEYS.has(key) ? rankLaggards(rows) : [];
  return { ...base, status: leaders.length ? 'ok' : 'none', leaders, laggards, notes };
}

/**
 * The stage a lead was at just before an action at `at`. For the lead's own stage-change row it is that row's previous stage. Otherwise:
 * the new stage of the last change at or before `at`, else the previous stage of the first later change, else (never changed) the
 * current stage. When the recorded chain is broken around `at` (one change's new stage is not the next one's previous stage) the
 * answer is `undefined`: unknown, never guessed.
 */
export function stageAt(history: LeadStageHistory, at: Date, ownRowId?: string): string | undefined {
  const changes = history.changes;
  if (ownRowId) {
    const own = changes.find((change) => change.id === ownRowId);
    if (own) return own.previousStage?.trim() || undefined;
  }
  const time = at.getTime();
  let before = -1;
  for (let i = 0; i < changes.length; i++) if (changes[i].occurredAt.getTime() <= time) before = i;
  const prior = before >= 0 ? changes[before] : undefined;
  const next = before + 1 < changes.length ? changes[before + 1] : undefined;
  if (prior && next && (prior.newStage ?? '').trim() !== (next.previousStage ?? '').trim()) return undefined;
  if (prior) return prior.newStage?.trim() || undefined;
  if (next) return next.previousStage?.trim() || undefined;
  return history.currentStage.trim() || undefined;
}

export function computeAchievements(input: AchievementInputs): AchievementsPayload {
  const people = input.people;
  const tracked = new Set(people.map((person) => person.id));
  const rows = (count: (id: string) => number, denominator: (id: string) => number) =>
    people.map((person) => ({ personId: person.id, personName: person.name, count: count(person.id), numerator: count(person.id), denominator: denominator(person.id) }));

  // Leads worked: every deliberate, lead-linked canonical event (calls, meetings, follow-ups created or completed, information added,
  // requirement actions, stage changes, other lead actions) plus the leads the person created in the period.
  const worked = new Map<string, Set<string>>();
  for (const event of input.events) if (event.leadId && tracked.has(event.actorId)) add(worked, event.actorId, event.leadId);
  for (const row of input.createdLeads ?? []) if (row.creatorId && tracked.has(row.creatorId)) add(worked, row.creatorId, row.leadId);
  const leadsWorked = (id: string) => size(worked, id);

  const cards: AchievementCard[] = [];

  // 1. Lead Generation Champion: leads created ÷ every lead created by the people in view.
  if (!input.createdLeads) cards.push(card('leadGeneration', null));
  else {
    const created = new Map<string, Set<string>>();
    let uncredited = 0;
    for (const row of input.createdLeads) {
      if (row.creatorId && tracked.has(row.creatorId)) add(created, row.creatorId, row.leadId);
      else if (!row.creatorId) uncredited++;
    }
    const total = new Set([...created.values()].flatMap((set) => [...set])).size;
    const notes = uncredited ? [`${plural(uncredited, 'lead', 'leads')} created in the period had no recorded creator and could not be credited.`] : [];
    cards.push(card('leadGeneration', rows((id) => size(created, id), () => total), notes));
  }

  // 2. Top Calling Champion.
  if (!input.callsDone || !input.callsDue) cards.push(card('topCalling', null));
  else {
    const logged = new Map<string, Set<string>>();
    for (const event of input.events) if (event.category === 'call' && tracked.has(event.actorId)) add(logged, event.actorId, event.key);
    const done = new Map<string, Set<string>>();
    for (const row of input.callsDone) if (tracked.has(row.completerId)) add(done, row.completerId, row.id);
    const due = new Map<string, Set<string>>();
    const dueDone = new Map<string, Set<string>>();
    for (const row of input.callsDue) {
      if (!tracked.has(row.creatorId)) continue;
      add(due, row.creatorId, row.id);
      if (row.completed) add(dueDone, row.creatorId, row.id);
    }
    const notes = [
      'A logged call and a call follow-up marked Done are separate records; the CRM stores no link between them, so they are not merged.',
      'A call follow-up completed without a recorded completer is credited to the person who scheduled it.',
    ];
    cards.push(card('topCalling', people.map((person) => {
      const unscheduled = size(logged, person.id);
      const completedFollowups = size(done, person.id);
      const calls: CallBreakdown = { total: unscheduled + completedFollowups, completedFollowups, scheduledDue: size(due, person.id), scheduledCompleted: size(dueDone, person.id), unscheduled };
      return { personId: person.id, personName: person.name, count: calls.total, numerator: calls.scheduledCompleted, denominator: calls.scheduledDue, calls };
    }), notes));
  }

  // 3–7. Distinct leads moved into a stage, from any other stage, ÷ leads worked.
  const transitionCard = (key: keyof typeof TRANSITION_TARGETS) => {
    if (!input.transitions) return card(key, null);
    const moved = new Map<string, Set<string>>();
    for (const row of input.transitions) {
      if (tracked.has(row.actorId) && isRealTransition(row) && row.newStage!.trim() === TRANSITION_TARGETS[key]) add(moved, row.actorId, row.leadId);
    }
    return card(key, rows((id) => size(moved, id), leadsWorked));
  };
  cards.push(transitionCard('meetingMaker'), transitionCard('meetingCompletion'), transitionCard('topRequirement'), transitionCard('trainingCompletion'), transitionCard('leadClosure'));

  // 8. Repeat Business Leader: Level 6 → Level 4(A) ÷ leads worked while at Level 6 (historical stage, never the current one).
  if (!input.transitions || !input.level6History) cards.push(card('repeatBusiness', null));
  else {
    const repeat = new Map<string, Set<string>>();
    for (const row of input.transitions) {
      if (tracked.has(row.actorId) && isRealTransition(row) && row.previousStage!.trim() === REPEAT_FROM && row.newStage!.trim() === REPEAT_TO) add(repeat, row.actorId, row.leadId);
    }
    const histories = new Map(input.level6History.map((history) => [history.leadId, history]));
    const atLevel6 = new Map<string, Set<string>>();
    let unclear = 0;
    for (const event of input.events) {
      if (!event.leadId || !tracked.has(event.actorId)) continue;
      const history = histories.get(event.leadId);
      if (!history) continue; // never at Level 6
      const stage = stageAt(history, event.occurredAt, event.source === 'lead' ? event.recordId : undefined);
      if (stage === undefined) { unclear++; continue; }
      if (stage === REPEAT_FROM) add(atLevel6, event.actorId, event.leadId);
    }
    // The qualifying move is itself work on a Level 6 lead.
    for (const [personId, leads] of repeat) for (const leadId of leads) add(atLevel6, personId, leadId);
    const notes = unclear ? [`${plural(unclear, 'action', 'actions')} on leads with a broken stage history could not be placed at a stage and ${unclear === 1 ? 'was' : 'were'} left out of the denominator.`] : [];
    cards.push(card('repeatBusiness', rows((id) => size(repeat, id), (id) => size(atLevel6, id)), notes));
  }

  return { cards };
}

/** Every card unavailable (the achievement reads failed as a whole); the rest of the section is unaffected. */
export function unavailableAchievements(reason = ACHIEVEMENTS_UNREADABLE): AchievementsPayload {
  return { cards: ACHIEVEMENT_KEYS.map((key) => card(key, null, [], reason)) };
}
