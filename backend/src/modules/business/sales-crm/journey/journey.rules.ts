import { differenceInCalendarDays, parseISO } from 'date-fns';
import { companyDay } from '../../../../common/tickets/ticket-due';

/**
 * Client journey: the stages of one row, from lead to payment. Pure rules, no database.
 *
 * A stage is reached when its record exists. The current stage is the furthest one reached. A date the system never
 * recorded is null (shown as "—"), never a guess and never 0.
 */
export const JOURNEY_STAGES = ['LEAD', 'FOLLOW_UP', 'REQUIREMENT', 'PROPOSAL', 'OUTCOME', 'DELIVERY', 'PAID'] as const;
export type JourneyStage = (typeof JOURNEY_STAGES)[number];

/** Days a row may stay in a stage before it is stuck (CRM configuration, `journey_stuck_days`). */
export interface StuckLimits { follow_up: number; proposal: number }

export interface JourneyFacts {
  lead: { createdAt: Date; leadStage: string } | null;
  firstFollowUpAt: Date | null;
  requirement: { createdAt: Date; status: string } | null;
  deal: { createdAt: Date; stage: string; wonAt: Date | null; lostAt: Date | null; paymentStatus: string | null } | null;
  /** The day the linked project was created. */
  projectAt: Date | null;
  paidAt: Date | null;
  /** False for a person who may not know whether a deal was paid: the PAID stage is then left out altogether. */
  showsPayment: boolean;
}

export interface StageCell { stage: JourneyStage; reached: boolean; enteredAt: Date | null; days: number | null; label: string | null }
export interface Journey { stages: StageCell[]; current: JourneyStage; stuck: boolean; ended: boolean }

/** Deals that ended without a win. */
export const ENDED_DEAL_STAGES: readonly string[] = ['Lost', 'Closed', 'Cancelled'];
export const ENDED_LEAD_STAGES: readonly string[] = ['Closed', 'Invalid'];

const daysBetween = (from: Date, to: Date) => differenceInCalendarDays(parseISO(companyDay(to)), parseISO(companyDay(from)));

function hasEnded({ lead, requirement, deal }: JourneyFacts): boolean {
  if (deal) return ENDED_DEAL_STAGES.includes(deal.stage);
  return requirement?.status === 'Cancelled' || ENDED_LEAD_STAGES.includes(lead?.leadStage ?? '');
}

export function journeyOf(facts: JourneyFacts, limits: StuckLimits, now: Date): Journey {
  const { lead, requirement, deal } = facts;
  const outcome = deal && (deal.stage === 'Won' || ENDED_DEAL_STAGES.includes(deal.stage)) ? deal : null;
  const outcomeAt = outcome?.stage === 'Won' ? outcome.wonAt : outcome?.stage === 'Lost' ? outcome.lostAt : null;
  const cell = (stage: JourneyStage, reached: boolean, enteredAt: Date | null | undefined, label: string | null = null): StageCell => ({ stage, reached, enteredAt: enteredAt ?? null, days: null, label });
  const stages = [
    cell('LEAD', !!lead, lead?.createdAt),
    cell('FOLLOW_UP', !!facts.firstFollowUpAt, facts.firstFollowUpAt),
    cell('REQUIREMENT', !!requirement, requirement?.createdAt),
    cell('PROPOSAL', !!deal, deal?.createdAt),
    cell('OUTCOME', !!outcome, outcomeAt, outcome?.stage ?? null),
    cell('DELIVERY', !!facts.projectAt, facts.projectAt),
    ...(facts.showsPayment ? [cell('PAID', deal?.paymentStatus === 'Paid', facts.paidAt)] : []),
  ];
  const reached = stages.filter((s) => s.reached);
  const current = reached[reached.length - 1] ?? stages[0];
  const ended = hasEnded(facts);
  reached.forEach((s, i) => {
    // The last stage runs until today, unless the journey is over there.
    const until = s !== current ? reached[i + 1].enteredAt : ended || s.stage === 'PAID' ? null : now;
    const days = s.enteredAt && until ? daysBetween(s.enteredAt, until) : -1;
    if (days >= 0) s.days = days;
  });
  const limit = current.stage === 'FOLLOW_UP' ? limits.follow_up : current.stage === 'PROPOSAL' ? limits.proposal : null;
  return { stages, current: current.stage, ended, stuck: !ended && limit !== null && current.days !== null && current.days > limit };
}

export const PAYMENT_LOG_PREFIX = 'Payment status: ';

/**
 * The day a deal was paid. Deals keep no payment date, so it is the first "Paid" entry after the last unpaid one in the
 * lead's log. The log does not name the deal: ask only for a lead with one deal.
 */
export function paidSince(log: Array<{ occurredAt: Date; message: string | null }>): Date | null {
  let since: Date | null = null;
  for (const entry of [...log].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) {
    since = entry.message === `${PAYMENT_LOG_PREFIX}Paid` ? since ?? entry.occurredAt : null;
  }
  return since;
}
