import type { TemplateStatus } from './template-catalog';
import { type TemplateContent, validateTemplateContent } from './template-validation';

/**
 * The six templates committed in the standalone CRM's communication store.
 *
 * This is deliberately a data-only continuity manifest. Importing it performs no database write and creates no audit
 * row. WP-22 owns reconciliation and application. Stable source ids let that work be repeatable without guessing from
 * names, while server validation keeps the bootstrap data on the same contract as a template created through the API.
 * The source's browser-only roleAccess arrays are intentionally absent: current evaluated Sales CRM actions remain the
 * only authority for reading and managing company-wide templates.
 */
export const SOURCE_TEMPLATE_BOOTSTRAP_VERSION = 'pre-sales-crm-committed-v1' as const;

export interface SourceTemplateBootstrapRecord {
  id: string;
  sourceVersion: typeof SOURCE_TEMPLATE_BOOTSTRAP_VERSION;
  name: string;
  channel: string;
  category: string;
  subject: string;
  body: string;
  status: TemplateStatus;
}

export interface ValidatedSourceTemplateBootstrapRecord extends Omit<SourceTemplateBootstrapRecord, 'channel'>, TemplateContent {}

export const SOURCE_TEMPLATE_BOOTSTRAP_RECORDS: readonly SourceTemplateBootstrapRecord[] = [
  {
    id: 'tpl-seed-teams-1',
    sourceVersion: SOURCE_TEMPLATE_BOOTSTRAP_VERSION,
    name: 'Lead Handoff',
    channel: 'teams',
    category: 'lead_handoff',
    subject: 'Lead Handoff: {{company_name}}',
    body: "Hi team,\n\nSharing this lead for action.\n\nCompany: {{company_name}}\nContact: {{contact_person}}\nStage: {{lead_stage}}\nOwner: {{lead_owner}}\nEmail: {{email}}\nPhone: {{phone}}\nLatest note: {{latest_note}}\n\nPlease review and update the CRM after follow-up.\n\n- {{sender_name}}",
    status: 'active',
  },
  {
    id: 'tpl-seed-teams-2',
    sourceVersion: SOURCE_TEMPLATE_BOOTSTRAP_VERSION,
    name: 'Payment Escalation',
    channel: 'teams',
    category: 'payment_escalation',
    subject: 'Escalation: {{company_name}} - {{deal_value}}',
    body: 'Attention Team,\n\nThe following deal requires immediate attention:\n\nCompany: {{company_name}}\nDeal Value: {{deal_value}}\nPayment Status: {{payment_status}}\nContact: {{contact_person}}\n\nPlease review and take necessary action.\n\n- {{sender_name}}',
    status: 'active',
  },
  {
    id: 'tpl-seed-email-1',
    sourceVersion: SOURCE_TEMPLATE_BOOTSTRAP_VERSION,
    name: 'Follow-up Reminder',
    channel: 'email',
    category: 'follow_up',
    subject: 'Follow-up: {{company_name}} - {{service_interest}}',
    body: 'Dear {{contact_person}},\n\nThank you for your time during our recent conversation. I wanted to follow up regarding your interest in {{service_interest}}.\n\nAs discussed, I have attached the relevant details for your review. Please let me know if you have any questions or would like to schedule a meeting.\n\nFollow-up Date: {{follow_up_date}}\n\nBest regards,\n{{sender_name}}\n{{sender_email}}',
    status: 'active',
  },
  {
    id: 'tpl-seed-email-2',
    sourceVersion: SOURCE_TEMPLATE_BOOTSTRAP_VERSION,
    name: 'Proposal Submission',
    channel: 'email',
    category: 'proposal',
    subject: 'Proposal: {{service_interest}} - {{company_name}}',
    body: 'Dear {{contact_person}},\n\nPlease find our proposal for {{service_interest}} attached to this email.\n\nKey Highlights:\n- Customized solution for {{company_name}}\n- Competitive pricing at {{deal_value}}\n- Implementation timeline as discussed\n\nWe look forward to your feedback and are happy to schedule a meeting to discuss further.\n\nMeeting Link: {{meeting_link}}\n\nBest regards,\n{{sender_name}}',
    status: 'active',
  },
  {
    id: 'tpl-seed-wa-1',
    sourceVersion: SOURCE_TEMPLATE_BOOTSTRAP_VERSION,
    name: 'Quick Follow-up',
    channel: 'whatsapp',
    category: 'quick_follow_up',
    subject: '',
    body: "Hi {{contact_person}},\n\nThis is {{sender_name}} from {{owner_name}}'s team. Just following up on our discussion about {{service_interest}}.\n\nWould you be available on {{follow_up_date}} for a quick call?\n\nThank you!",
    status: 'active',
  },
  {
    id: 'tpl-seed-wa-2',
    sourceVersion: SOURCE_TEMPLATE_BOOTSTRAP_VERSION,
    name: 'Payment Reminder',
    channel: 'whatsapp',
    category: 'payment_reminder',
    subject: '',
    body: 'Hello {{contact_person}},\n\nThis is a gentle reminder regarding the pending payment for {{company_name}}.\n\nDeal Value: {{deal_value}}\nPayment Status: {{payment_status}}\n\nPlease let us know if you need any clarification.\n\nThank you,\n{{sender_name}}',
    status: 'active',
  },
] as const;

/** Validate and clone the manifest so callers cannot mutate the source constants. */
export function validatedSourceTemplateBootstrapRecords(): ValidatedSourceTemplateBootstrapRecord[] {
  return SOURCE_TEMPLATE_BOOTSTRAP_RECORDS.map((record) => ({
    id: record.id,
    sourceVersion: record.sourceVersion,
    status: record.status,
    ...validateTemplateContent(record),
  }));
}
