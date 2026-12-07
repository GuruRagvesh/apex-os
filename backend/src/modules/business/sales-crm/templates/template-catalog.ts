/**
 * Communication-template catalogue (WP-18 R13), ported from the source `types/communication.ts`.
 *
 * D9: only the three channels that carry a message body (email, WhatsApp, Teams); `call` and `location` are dropped.
 * The 21 source placeholders are kept; `custom_field` is dropped because it has no bounded meaning. Role-based access
 * (`roleAccess`) is not ported: templates are company-wide (D8) and managed with `crm.settings.manage`.
 *
 * Templates are configuration only. Nothing here sends anything: outbound delivery is WP-19.
 */

export const TEMPLATE_CHANNELS = ['email', 'whatsapp', 'teams'] as const;
export type TemplateChannel = (typeof TEMPLATE_CHANNELS)[number];

export const TEMPLATE_STATUSES = ['active', 'inactive'] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

export const CHANNEL_LABELS: Record<TemplateChannel, string> = { email: 'Email', whatsapp: 'WhatsApp', teams: 'Teams' };

export const CHANNEL_CATEGORY_OPTIONS: Record<TemplateChannel, readonly string[]> = {
  teams: ['lead_handoff', 'escalation', 'internal_note', 'manager_review', 'follow_up_assignment', 'sales_ops_handoff', 'payment_escalation', 'custom'],
  email: ['intro', 'follow_up', 'proposal', 'meeting_confirmation', 'payment_reminder', 'document_sharing', 'thank_you_email', 'custom'],
  whatsapp: ['quick_follow_up', 'meeting_reminder', 'proposal_reminder', 'payment_reminder', 'callback_request', 'document_reminder', 'thank_you_message', 'custom'],
};

/** Every category used by the three kept channels. */
export const TEMPLATE_CATEGORIES = [...new Set(Object.values(CHANNEL_CATEGORY_OPTIONS).flat())];

export const CATEGORY_LABELS: Record<string, string> = {
  intro: 'Introduction',
  follow_up: 'Follow-up',
  proposal: 'Proposal',
  escalation: 'Escalation',
  meeting_confirmation: 'Meeting Confirmation',
  payment_reminder: 'Payment Reminder',
  document_sharing: 'Document Sharing',
  thank_you_email: 'Thank-you Email',
  quick_follow_up: 'Quick Follow-up',
  meeting_reminder: 'Meeting Reminder',
  proposal_reminder: 'Proposal Reminder',
  callback_request: 'Callback Request',
  document_reminder: 'Document Reminder',
  thank_you_message: 'Thank-you Message',
  lead_handoff: 'Lead Handoff',
  internal_note: 'Internal Note',
  manager_review: 'Manager Review',
  follow_up_assignment: 'Follow-up Assignment',
  sales_ops_handoff: 'Sales-to-Operations Handoff',
  payment_escalation: 'Payment Escalation',
  custom: 'Custom',
};

/**
 * Sensitivity tells WP-19 which values it must redact per viewer when it renders real data. The WP-18 preview only
 * ever uses the sample values below.
 */
export type PlaceholderSensitivity = 'contact' | 'money' | 'normal';

export interface TemplatePlaceholder {
  key: string;
  label: string;
  description: string;
  sensitivity: PlaceholderSensitivity;
}

export const TEMPLATE_PLACEHOLDERS: readonly TemplatePlaceholder[] = [
  { key: 'lead_name', label: 'Lead Name', description: 'Company name of the lead', sensitivity: 'normal' },
  { key: 'company_name', label: 'Company Name', description: 'Company / organization name', sensitivity: 'normal' },
  { key: 'contact_person', label: 'Contact Person', description: 'Point of contact name', sensitivity: 'normal' },
  { key: 'lead_owner', label: 'Lead Owner', description: 'Current lead owner', sensitivity: 'normal' },
  { key: 'email', label: 'Email', description: 'Primary recipient email address', sensitivity: 'contact' },
  { key: 'phone', label: 'Phone', description: 'Primary phone number', sensitivity: 'contact' },
  { key: 'alternate_phone', label: 'Alternate Phone', description: 'Alternate phone number', sensitivity: 'contact' },
  { key: 'whatsapp_number', label: 'WhatsApp Number', description: 'WhatsApp-ready phone number', sensitivity: 'contact' },
  { key: 'latest_note', label: 'Latest Note', description: 'Latest note or requirement context', sensitivity: 'normal' },
  { key: 'owner_name', label: 'Owner Name', description: 'Assigned lead owner name', sensitivity: 'normal' },
  { key: 'owner_email', label: 'Owner Email', description: 'Assigned lead owner email', sensitivity: 'contact' },
  { key: 'requirement_title', label: 'Requirement Title', description: 'Title of the requirement', sensitivity: 'normal' },
  { key: 'deal_value', label: 'Deal Value', description: 'Monetary value of the deal', sensitivity: 'money' },
  { key: 'follow_up_date', label: 'Follow-up Date', description: 'Scheduled follow-up date', sensitivity: 'normal' },
  { key: 'meeting_link', label: 'Meeting Link', description: 'Virtual meeting URL', sensitivity: 'normal' },
  { key: 'payment_status', label: 'Payment Status', description: 'Current payment status', sensitivity: 'normal' },
  { key: 'lead_stage', label: 'Lead Stage', description: 'Current stage of the lead', sensitivity: 'normal' },
  { key: 'service_interest', label: 'Service Interest', description: 'Service the client is interested in', sensitivity: 'normal' },
  { key: 'sender_name', label: 'Sender Name', description: 'Name of the person sending', sensitivity: 'normal' },
  { key: 'sender_email', label: 'Sender Email', description: 'Email of the person sending', sensitivity: 'contact' },
  { key: 'current_date', label: 'Current Date', description: "Today's date", sensitivity: 'normal' },
];

export const PLACEHOLDER_BY_KEY: ReadonlyMap<string, TemplatePlaceholder> = new Map(TEMPLATE_PLACEHOLDERS.map((p) => [p.key, p]));

export const TEMPLATE_LIMITS = {
  nameMax: 120,
  subjectMax: 250,
  bodyMax: { email: 5000, teams: 5000, whatsapp: 4096 } as Record<TemplateChannel, number>,
  placeholdersMax: 50,
  templatesMax: 200,
} as const;

/** Fixed, obviously fictitious values for previews. Never real record data. */
export const SAMPLE_VALUES: Readonly<Record<string, string>> = {
  lead_name: 'Sample Lead Pvt Ltd',
  company_name: 'Sample Lead Pvt Ltd',
  contact_person: 'Priya Sample',
  lead_owner: 'Arun Example',
  email: 'priya.sample@example.com',
  phone: '+91 90000 00000',
  alternate_phone: '+91 90000 00001',
  whatsapp_number: '+91 90000 00000',
  latest_note: 'Interested in a two-day workshop.',
  owner_name: 'Arun Example',
  owner_email: 'arun.example@example.com',
  requirement_title: 'Cloud Fundamentals Workshop',
  deal_value: '₹1,50,000',
  follow_up_date: '20 Nov 2026',
  meeting_link: 'https://meet.example.com/sample',
  payment_status: 'Pending',
  lead_stage: 'Level 2',
  service_interest: 'Cloud Services',
  sender_name: 'Arun Example',
  sender_email: 'arun.example@example.com',
  current_date: '17 Nov 2026',
};

/** The GET catalogue route body. */
export function templateCatalogue() {
  return {
    channels: TEMPLATE_CHANNELS.map((channel) => ({
      key: channel,
      label: CHANNEL_LABELS[channel],
      hasSubject: channel !== 'whatsapp',
      bodyMax: TEMPLATE_LIMITS.bodyMax[channel],
      categories: CHANNEL_CATEGORY_OPTIONS[channel].map((key) => ({ key, label: CATEGORY_LABELS[key] ?? key })),
    })),
    placeholders: TEMPLATE_PLACEHOLDERS.map((p) => ({ ...p })),
    limits: { nameMax: TEMPLATE_LIMITS.nameMax, subjectMax: TEMPLATE_LIMITS.subjectMax, placeholdersMax: TEMPLATE_LIMITS.placeholdersMax, templatesMax: TEMPLATE_LIMITS.templatesMax },
  };
}
