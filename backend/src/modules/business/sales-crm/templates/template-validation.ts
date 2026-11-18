import { BadRequestException } from '@nestjs/common';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { CHANNEL_CATEGORY_OPTIONS, TEMPLATE_CHANNELS, TEMPLATE_LIMITS, TemplateChannel } from './template-catalog';
import { scanPlaceholders } from './template-renderer';

/**
 * Template content rules (WP-18 section 9). Templates are plain text: anything that looks like markup or a script URL
 * is refused, not escaped, so nothing stored can later be rendered as HTML by a careless consumer.
 */

export interface TemplateContentInput {
  name?: string;
  channel: string;
  category?: string;
  subject?: string | null;
  body: string;
}

export interface TemplateContent {
  name: string;
  channel: TemplateChannel;
  category: string;
  subject: string;
  body: string;
  placeholders: string[];
}

/** Any HTML-ish tag start: `<a`, `</`, `<!`. A bare `<` followed by a space or digit (e.g. "< 5 days") is fine. */
const HTML_TAG = /<[a-zA-Z/!]/;
const SCRIPT_URL = /(?:javascript|vbscript|data)\s*:/i;
/** NUL and control characters other than tab and newline (carriage returns are normalised away first). */
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F]/;
const LINE_BREAK = /[\n\t]/;

function rejected(field: string, reason: string): BadRequestException {
  return new BadRequestException({ code: SALES_CRM_ERROR.TEMPLATE_CONTENT_REJECTED, message: 'The template content is not allowed.', errors: [{ path: field, message: reason }] });
}

function invalid(field: string, message: string): BadRequestException {
  return new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message: 'The template is not valid.', errors: [{ path: field, message }] });
}

function checkText(field: string, value: string, singleLine: boolean) {
  if (CONTROL_CHARS.test(value)) throw rejected(field, 'must not contain control characters');
  if (singleLine && LINE_BREAK.test(value)) throw rejected(field, 'must be a single line');
  if (HTML_TAG.test(value)) throw rejected(field, 'must be plain text without HTML tags');
  if (SCRIPT_URL.test(value)) throw rejected(field, 'must not contain javascript:, vbscript: or data: URLs');
}

/**
 * The same plain-text rules, for text that has already been rendered (WP-19): rendered values come from user-entered
 * record data, so the result is checked again. Placeholders are not scanned here, because a rendered value may contain
 * literal braces that are data, not placeholders.
 */
export function assertPlainText(field: string, value: string, singleLine: boolean) {
  checkText(field, value, singleLine);
}

export function isTemplateChannel(value: unknown): value is TemplateChannel {
  return typeof value === 'string' && (TEMPLATE_CHANNELS as readonly string[]).includes(value);
}

/**
 * Validates and normalises a template (or, with `forPreview`, a draft that has no name or category). Throws 400 with
 * SALES_CRM_SETTINGS_INVALID (shape), SALES_CRM_TEMPLATE_CONTENT_REJECTED (unsafe or malformed content) or
 * SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN (with the offending keys).
 */
export function validateTemplateContent(input: TemplateContentInput, options: { forPreview?: boolean } = {}): TemplateContent {
  if (!isTemplateChannel(input.channel)) throw invalid('channel', `must be one of: ${TEMPLATE_CHANNELS.join(', ')}`);
  const channel = input.channel;

  const name = (input.name ?? '').trim();
  const category = input.category ?? '';
  if (!options.forPreview) {
    if (!name || name.length > TEMPLATE_LIMITS.nameMax) throw invalid('name', `must be 1-${TEMPLATE_LIMITS.nameMax} characters`);
    checkText('name', name, true);
    if (!CHANNEL_CATEGORY_OPTIONS[channel].includes(category)) throw invalid('category', `must be one of the ${channel} categories: ${CHANNEL_CATEGORY_OPTIONS[channel].join(', ')}`);
  }

  const subject = (input.subject ?? '').trim();
  if (channel === 'whatsapp' && subject) throw invalid('subject', 'must be empty for WhatsApp templates');
  if (subject.length > TEMPLATE_LIMITS.subjectMax) throw invalid('subject', `must be at most ${TEMPLATE_LIMITS.subjectMax} characters`);
  if (subject) checkText('subject', subject, true);

  const body = (input.body ?? '').replace(/\r\n?/g, '\n').trim();
  if (!body) throw invalid('body', 'is required');
  const bodyMax = TEMPLATE_LIMITS.bodyMax[channel];
  if (body.length > bodyMax) throw invalid('body', `must be at most ${bodyMax} characters for ${channel}`);
  checkText('body', body, false);

  const scan = scanPlaceholders(subject, body);
  if (scan.unbalanced) throw rejected('body', 'has an unbalanced {{ or }}');
  if (scan.unknown.length) {
    throw new BadRequestException({ code: SALES_CRM_ERROR.TEMPLATE_PLACEHOLDER_UNKNOWN, message: 'The template uses placeholders that do not exist.', keys: scan.unknown });
  }
  if (scan.occurrences > TEMPLATE_LIMITS.placeholdersMax) throw rejected('body', `must use at most ${TEMPLATE_LIMITS.placeholdersMax} placeholders`);

  return { name, channel, category, subject, body, placeholders: scan.keys };
}
