import { BadRequestException } from '@nestjs/common';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import {
  EDITABLE_CONFIG_KEYS,
  EditableConfig,
  EditableConfigKey,
  READ_ONLY_CONFIG_KEYS,
  RETIRED_CONFIG_KEYS,
  defaultEditableConfig,
} from './crm-configuration.defaults';

/**
 * Per-key validation of the Sales CRM configuration (WP-18 section 8.2, R03). The source accepted any JSON object; here
 * every editable key has a typed shape and bounds, read-only and retired keys are refused, unknown keys are refused, and
 * nothing that looks like a credential can be stored.
 */

export interface SettingsFieldError {
  path: string;
  message: string;
}

/** Serialised size cap for the whole configuration document. */
export const CONFIGURATION_MAX_BYTES = 256 * 1024;

export const CRM_COLLECTIONS = ['leads', 'clients', 'trainers', 'requirements', 'deals'] as const;
export const DUPLICATE_RULE_FIELDS = ['email', 'phone', 'company_name', 'contact_name', 'linkedin_url', 'website'] as const;

/** Same family as the audit writer's SECRET_KEYS, widened for configuration: configuration never stores credentials. */
const SECRET_KEY = /password|passwd|secret|token|authorization|cookie|api[-_]?key|credential|private[-_]?key/i;
/** Control characters other than tab, newline and carriage return. */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const LINE_BREAKS = /[\r\n\t]/;
const RULE_ID = /^[A-Za-z0-9_-]{1,64}$/;

type Validator = (value: unknown, path: string, errors: SettingsFieldError[]) => unknown;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function text(max: number, options: { min?: number; pattern?: RegExp; patternMessage?: string; upper?: boolean } = {}): Validator {
  const min = options.min ?? 0;
  return (value, path, errors) => {
    if (typeof value !== 'string') {
      errors.push({ path, message: 'must be text' });
      return undefined;
    }
    let result = value.trim();
    if (options.upper) result = result.toUpperCase();
    if (CONTROL_CHARS.test(result) || LINE_BREAKS.test(result)) errors.push({ path, message: 'must be a single line without control characters' });
    else if (result.length < min) errors.push({ path, message: min === 1 ? 'is required' : `must be at least ${min} characters` });
    else if (result.length > max) errors.push({ path, message: `must be at most ${max} characters` });
    else if (options.pattern && !options.pattern.test(result)) errors.push({ path, message: options.patternMessage ?? 'has an invalid format' });
    return result;
  };
}

function integer(min: number, max: number): Validator {
  return (value, path, errors) => {
    if (typeof value !== 'number' || !Number.isInteger(value)) errors.push({ path, message: 'must be a whole number' });
    else if (value < min || value > max) errors.push({ path, message: `must be between ${min} and ${max}` });
    return value;
  };
}

function decimal(min: number, max: number): Validator {
  return (value, path, errors) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) errors.push({ path, message: 'must be a number' });
    else if (value < min || value > max) errors.push({ path, message: `must be between ${min} and ${max}` });
    return value;
  };
}

const boolean: Validator = (value, path, errors) => {
  if (typeof value !== 'boolean') errors.push({ path, message: 'must be true or false' });
  return value;
};

function oneOf(values: readonly string[]): Validator {
  return (value, path, errors) => {
    if (typeof value !== 'string' || !values.includes(value)) errors.push({ path, message: `must be one of: ${values.join(', ')}` });
    return value;
  };
}

function list(item: Validator, max: number, options: { min?: number; unique?: boolean } = {}): Validator {
  return (value, path, errors) => {
    if (!Array.isArray(value)) {
      errors.push({ path, message: 'must be a list' });
      return undefined;
    }
    if (value.length > max) {
      errors.push({ path, message: `must have at most ${max} entries` });
      return undefined;
    }
    if (value.length < (options.min ?? 0)) errors.push({ path, message: `must have at least ${options.min} entries` });
    const result = value.map((child, index) => item(child, `${path}[${index}]`, errors));
    if (options.unique && new Set(result.map((entry) => JSON.stringify(entry))).size !== result.length) errors.push({ path, message: 'must not repeat an entry' });
    return result;
  };
}

/** An object with exactly these fields: every field is required and no other field is accepted. */
function record(shape: Record<string, Validator>): Validator {
  return (value, path, errors) => {
    if (!isPlainObject(value)) {
      errors.push({ path, message: 'must be an object' });
      return undefined;
    }
    for (const key of Object.keys(value)) {
      if (!(key in shape)) errors.push({ path: `${path}.${key}`, message: 'is not a known field' });
    }
    const result: Record<string, unknown> = {};
    for (const [key, validate] of Object.entries(shape)) {
      if (value[key] === undefined) {
        errors.push({ path: `${path}.${key}`, message: 'is required' });
        continue;
      }
      result[key] = validate(value[key], `${path}.${key}`, errors);
    }
    return result;
  };
}

/** A list of rules whose ids are unique. */
function ruleList(shape: Record<string, Validator>, max: number): Validator {
  const items = list(record(shape), max);
  return (value, path, errors) => {
    const result = items(value, path, errors) as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(result)) {
      const ids = result.map((rule) => rule?.id).filter((id) => typeof id === 'string');
      if (new Set(ids).size !== ids.length) errors.push({ path, message: 'rule ids must be unique' });
    }
    return result;
  };
}

const ruleId = text(64, { min: 1, pattern: RULE_ID, patternMessage: 'must be 1-64 letters, digits, dash or underscore' });
const shortText = text(200);
const requiredShortText = text(200, { min: 1 });
const slaHours = integer(1, 720);

const VALIDATORS: Record<EditableConfigKey, Validator> = {
  sla_profile_sharing: slaHours,
  sla_req_response: slaHours,
  sla_follow_up: slaHours,
  sla_payment_follow_up: slaHours,
  sla_sourcing: slaHours,
  journey_stuck_days: record({ follow_up: integer(1, 365), proposal: integer(1, 365) }),
  sla_rules: ruleList(
    {
      id: ruleId,
      name: requiredShortText,
      entity: shortText,
      start_condition: shortText,
      stop_condition: shortText,
      priority: oneOf(['High', 'Medium', 'Low']),
      response_time: decimal(0, 100_000),
      resolution_time: decimal(0, 100_000),
      business_hours: boolean,
      calendar_hours: boolean,
      escalation_rules: shortText,
      warning_threshold: decimal(0, 100_000),
      breach_threshold: decimal(0, 100_000),
      notification_rules: shortText,
    },
    100,
  ),
  duplicate_rules: ruleList(
    {
      id: ruleId,
      collection: oneOf(CRM_COLLECTIONS),
      fields: list(oneOf(DUPLICATE_RULE_FIELDS), DUPLICATE_RULE_FIELDS.length, { min: 1, unique: true }),
      action: oneOf(['reject', 'flag']),
    },
    20,
  ),
  follow_up_rules: ruleList(
    { id: ruleId, name: requiredShortText, trigger: shortText, interval_days: integer(0, 365), max_attempts: integer(0, 100) },
    100,
  ),
  notification_rules: ruleList(
    { id: ruleId, event: requiredShortText, channels: list(requiredShortText, 20), recipients: list(requiredShortText, 50) },
    100,
  ),
  import_mappings: ruleList(
    { id: ruleId, source_field: text(100, { min: 1 }), target_field: text(100, { min: 1 }), collection: oneOf(CRM_COLLECTIONS) },
    200,
  ),
  form_templates: list(requiredShortText, 50),
  proposal_templates: list(requiredShortText, 50),
  invoice_settings: record({
    prefix: text(10),
    next_number: integer(1, 999_999_999_999),
    tax_rate: decimal(0, 100),
    currency: text(3, { min: 3, upper: true, pattern: /^[A-Z]{3}$/, patternMessage: 'must be a three-letter ISO 4217 code' }),
    payment_terms: text(100),
  }),
};

function invalid(errors: SettingsFieldError[], message = 'The configuration is not valid.'): BadRequestException {
  return new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message, errors });
}

function findSecretPaths(value: unknown, path: string, found: string[]) {
  if (Array.isArray(value)) value.forEach((child, index) => findSecretPaths(child, `${path}[${index}]`, found));
  else if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      const childPath = path ? `${path}.${key}` : key;
      if (SECRET_KEY.test(key)) found.push(childPath);
      findSecretPaths(child, childPath, found);
    }
  }
}

const isEditable = (key: string): key is EditableConfigKey => (EDITABLE_CONFIG_KEYS as readonly string[]).includes(key);
const isReadOnlyOrRetired = (key: string) => (READ_ONLY_CONFIG_KEYS as readonly string[]).includes(key) || (RETIRED_CONFIG_KEYS as readonly string[]).includes(key);

/**
 * Validates a write. Returns the normalised editable keys that were sent (a partial document). Throws
 * SALES_CRM_SETTINGS_READ_ONLY_KEY when a read-only or retired key is present, otherwise SALES_CRM_SETTINGS_INVALID
 * with every field path that failed.
 */
export function validateConfigurationPatch(input: unknown): Partial<EditableConfig> {
  if (!isPlainObject(input)) throw invalid([{ path: 'config', message: 'must be an object' }]);
  const keys = Object.keys(input);
  if (keys.length === 0) throw invalid([{ path: 'config', message: 'must contain at least one setting' }]);

  const readOnly = keys.filter(isReadOnlyOrRetired);
  if (readOnly.length) {
    throw new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_READ_ONLY_KEY, message: 'These settings are managed by Apex and cannot be changed here.', keys: readOnly });
  }

  const errors: SettingsFieldError[] = [];
  const secrets: string[] = [];
  findSecretPaths(input, '', secrets);
  secrets.forEach((path) => errors.push({ path: `config.${path}`, message: 'configuration must not contain credentials' }));
  if (errors.length) throw invalid(errors);

  const patch: Partial<EditableConfig> = {};
  for (const key of keys) {
    if (!isEditable(key)) {
      errors.push({ path: `config.${key}`, message: 'is not a known setting' });
      continue;
    }
    patch[key] = VALIDATORS[key](input[key], `config.${key}`, errors);
  }
  if (errors.length) throw invalid(errors);
  return patch;
}

/** Throws SALES_CRM_SETTINGS_INVALID when the whole document is larger than the cap. */
export function assertConfigurationSize(config: EditableConfig) {
  const bytes = Buffer.byteLength(JSON.stringify(config), 'utf8');
  if (bytes > CONFIGURATION_MAX_BYTES) {
    throw invalid([{ path: 'config', message: `must be at most ${CONFIGURATION_MAX_BYTES} bytes (is ${bytes})` }], 'The configuration is too large.');
  }
}

/**
 * Reads a stored document (which may be a migrated source row with read-only, retired or unvalidated keys) into the
 * editable shape. A missing key takes its default; a present key that fails validation also takes its default and is
 * listed in `defaultedKeys` so the caller can say so instead of hiding it.
 */
export function readStoredConfiguration(stored: unknown): { config: EditableConfig; defaultedKeys: EditableConfigKey[] } {
  const defaults = defaultEditableConfig();
  const source = isPlainObject(stored) ? stored : {};
  const config = { ...defaults };
  const defaultedKeys: EditableConfigKey[] = [];
  for (const key of EDITABLE_CONFIG_KEYS) {
    if (source[key] === undefined) continue;
    const errors: SettingsFieldError[] = [];
    const secrets: string[] = [];
    findSecretPaths(source[key], key, secrets);
    const value = VALIDATORS[key](source[key], key, errors);
    if (errors.length || secrets.length) defaultedKeys.push(key);
    else config[key] = value;
  }
  return { config, defaultedKeys };
}

/**
 * Turns a stored snapshot into a restorable document: editable keys are kept (and revalidated), keys that are now
 * read-only, retired or unknown are dropped and listed.
 */
export function configurationFromSnapshot(snapshot: unknown): { config: EditableConfig; droppedKeys: string[] } {
  const source = isPlainObject(snapshot) ? snapshot : {};
  const droppedKeys = Object.keys(source).filter((key) => !isEditable(key));
  const kept: Record<string, unknown> = {};
  for (const key of Object.keys(source)) if (isEditable(key)) kept[key] = source[key];
  const config = defaultEditableConfig();
  if (Object.keys(kept).length) Object.assign(config, validateConfigurationPatch(kept));
  return { config, droppedKeys };
}

/** Canonical JSON for equality (key order independent). */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** The editable keys whose values differ between two documents. */
export function changedConfigurationKeys(before: EditableConfig, after: EditableConfig): EditableConfigKey[] {
  return EDITABLE_CONFIG_KEYS.filter((key) => canonicalJson(before[key]) !== canonicalJson(after[key]));
}
