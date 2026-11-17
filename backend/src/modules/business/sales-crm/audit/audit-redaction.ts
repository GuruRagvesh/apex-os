import { REQUIREMENT_BUDGET_FIELDS, REQUIREMENT_TRAINER_BUDGET_FIELDS } from '../requirements/requirement.constants';

/**
 * Read-time redaction of audit payloads (WP-18 R10), for both stores and at any depth of before / after / metadata.
 *
 *  - Secrets are always `[REDACTED]`, admins included (the write-time sanitiser only covers rows written since WP-07).
 *  - Contact, deal-money, requirement-budget and trainer-budget fields become `[HIDDEN]` unless the viewer holds the
 *    matching field-visibility action. They are replaced, never dropped, so the UI can say why a value is missing.
 *  - Legacy actor e-mail is never part of any response (the reader does not select it).
 */

export const REDACTED = '[REDACTED]';
export const HIDDEN = '[HIDDEN]';
const MAX_DEPTH = 32;

const SECRET_KEY = /password|passwd|secret|token|authorization|cookie|api[-_]?key|credential|private[-_]?key|session[-_]?id/i;

const normalise = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Any key that names an e-mail, phone, mobile or WhatsApp value (email, pocEmail, contactPhone, whatsappNumber, ...). */
const CONTACT_KEY = /(email|phone|mobile|whatsapp)/;
const MONEY_KEYS = new Set(['amount', 'value', 'valuenext', 'dealvalue', 'revenue', 'dealamount']);
const BUDGET_KEYS = new Set([...REQUIREMENT_BUDGET_FIELDS.map(normalise), 'budget']);
const TRAINER_BUDGET_KEYS = new Set([...REQUIREMENT_TRAINER_BUDGET_FIELDS.map(normalise), 'trainercost']);

export interface AuditFieldVisibility {
  contact: boolean;
  money: boolean;
  budget: boolean;
  trainerBudget: boolean;
}

/** Visibility from the viewer's evaluated Sales CRM actions. */
export function visibilityFromActions(actions: readonly string[] | undefined): AuditFieldVisibility {
  const has = (action: string) => Boolean(actions?.includes(action));
  return { contact: has('leads.contact.view'), money: has('deals.amount.view'), budget: has('requirements.budget.view'), trainerBudget: has('sourcing.trainer_budget.view') };
}

function hiddenFor(key: string, visibility: AuditFieldVisibility): boolean {
  const k = normalise(key);
  if (!visibility.contact && CONTACT_KEY.test(k)) return true;
  if (!visibility.money && MONEY_KEYS.has(k)) return true;
  if (!visibility.budget && BUDGET_KEYS.has(k)) return true;
  if (!visibility.trainerBudget && TRAINER_BUDGET_KEYS.has(k)) return true;
  return false;
}

export function redactAuditPayload(value: unknown, visibility: AuditFieldVisibility, depth = 0): unknown {
  if (depth > MAX_DEPTH) return HIDDEN;
  if (Array.isArray(value)) return value.map((child) => redactAuditPayload(child, visibility, depth + 1));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, child]) => {
      if (SECRET_KEY.test(key)) return [key, REDACTED];
      if (hiddenFor(key, visibility)) return [key, child === null || child === undefined ? child : HIDDEN];
      return [key, redactAuditPayload(child, visibility, depth + 1)];
    }),
  );
}
