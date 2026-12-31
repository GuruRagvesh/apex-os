import { NotificationType } from '@prisma/client';

export const NotificationCategory = {
  IMPORTANT_URGENT: 'IMPORTANT_URGENT',
  IMPORTANT_NOT_URGENT: 'IMPORTANT_NOT_URGENT',
  NOT_IMPORTANT_URGENT: 'NOT_IMPORTANT_URGENT',
  NOT_IMPORTANT_NOT_URGENT: 'NOT_IMPORTANT_NOT_URGENT',
  CELEBRATION: 'CELEBRATION',
  /** Every Sales CRM notification (magenta, owner 18 Dec 2026): one group, never red because its text says "overdue". */
  SALES_CRM: 'SALES_CRM',
} as const;
export type NotificationCategory = typeof NotificationCategory[keyof typeof NotificationCategory];

export type NotificationClassificationInput = {
  eventKey?: string | null;
  title?: string | null;
  message?: string | null;
  entityType?: string | null;
  type?: NotificationType | string | null;
  category?: NotificationCategory | string | null;
};

const IMPORTANT_URGENT_EVENTS = new Set([
  'overdueTicket', 'ticketBlocked', 'profileChangeReview', 'transferReviewRequired',
  'hierarchyMissing', 'fnfHeld', 'fnfOverdue', 'fnfAdjustmentRequested',
  'legalHoldRequested', 'legalHoldReminder',
]);

const IMPORTANT_NOT_URGENT_EVENTS = new Set([
  'assignedTicket', 'reviewPending', 'ticketResolved', 'leaveApproved', 'leaveRejected',
  'teamLeaveApply', 'attendanceCorrection', 'attendanceCorrectionDecided', 'projectCreated',
  'assetForm', 'profileChangeConfirmation', 'profileChangeResult', 'transferConfirmed',
  'transferScheduled', 'workflowRerouted', 'retentionProposalPending', 'retentionProposalDecided',
  'exitSeparated', 'clearanceAssigned', 'fnfReady', 'fnfReleased', 'fnfAdjustmentDecided',
  'legalHoldDecided', 'setupIssues', 'ticketRequest', 'ticketRequestDecided',
]);

const NOT_IMPORTANT_URGENT_EVENTS = new Set(['workdayStart', 'workdayEnd', 'breakOverrun']);
const CELEBRATION_EVENTS = new Set(['birthdayCelebration', 'birthdayWish', 'workAnniversary', 'companyAnniversary']);
const CELEBRATION_ENTITIES = new Set(['BIRTHDAY_CELEBRATION', 'BIRTHDAY_WISH', 'WORK_ANNIVERSARY', 'COMPANY_ANNIVERSARY']);

/** Classifies business priority independently of INFO/SUCCESS/WARNING/ERROR. */
export function classifyNotification(input: NotificationClassificationInput): NotificationCategory {
  const eventKey = String(input.eventKey ?? '');
  const entityType = String(input.entityType ?? '');
  const text = `${input.title ?? ''} ${input.message ?? ''}`.toLowerCase();

  if (entityType === 'sales_crm' || entityType === 'sales_crm_digest' || eventKey.startsWith('salesCrm.')) return NotificationCategory.SALES_CRM;

  if (CELEBRATION_EVENTS.has(eventKey) || CELEBRATION_ENTITIES.has(entityType) ||
      /\b(birthday|work anniversary|company anniversary|celebration)\b/.test(text)) {
    return NotificationCategory.CELEBRATION;
  }

  // Explicit owner rules: these are red even when the technical type is INFO.
  if (IMPORTANT_URGENT_EVENTS.has(eventKey) ||
      /\bworkday (?:was )?automatically closed\b|\bworkday auto-closed\b/.test(text) ||
      /\bprofile change\b.*\b(waiting|awaiting|approval|required|review)\b/.test(text) ||
      /\bdepartment (?:change|move) request\b|\bteam (?:change|addition|lead) request\b/.test(text) ||
      /\btransfer\b.*\b(awaiting review|review required|waiting for approval)\b/.test(text) ||
      /\b(overdue|blocked|legal hold|missing hierarchy|operation failed|needs immediate attention)\b/.test(text)) {
    return NotificationCategory.IMPORTANT_URGENT;
  }

  if (NOT_IMPORTANT_URGENT_EVENTS.has(eventKey) ||
      /\b(in 5 minutes|starts? (?:now|soon)|shift has started|remember to end|break.*(?:ending|overrun|exceeded))\b/.test(text)) {
    return NotificationCategory.NOT_IMPORTANT_URGENT;
  }

  if (IMPORTANT_NOT_URGENT_EVENTS.has(eventKey) ||
      /\b(assigned|waiting for your approval|approval received|approved|rejected|resolved|completed|cancelled automatically|account is active|correction decision|routed to you|settlement released)\b/.test(text) ||
      ['LEAVE', 'ATTENDANCE_CORRECTION', 'DAILY_ATTENDANCE', 'ATTENDANCE_MONTH', 'AssetForm', 'AssetRequest', 'ExitCase', 'ExitClearanceItem', 'FnfAdjustmentRequest'].includes(entityType)) {
    return NotificationCategory.IMPORTANT_NOT_URGENT;
  }

  if (input.type === NotificationType.ERROR || input.type === 'ERROR') {
    return NotificationCategory.IMPORTANT_URGENT;
  }

  if (input.type === NotificationType.WARNING || input.type === 'WARNING') {
    return NotificationCategory.IMPORTANT_NOT_URGENT;
  }

  if (input.category && input.category !== NotificationCategory.NOT_IMPORTANT_NOT_URGENT) {
    return input.category as NotificationCategory;
  }
  return NotificationCategory.NOT_IMPORTANT_NOT_URGENT;
}
