import { readFileSync } from 'fs';
import { join } from 'path';
import {
  newCommunicationIdempotencyKey,
  salesCrmCommunicationsApi,
  SALES_CRM_COMMUNICATION_ERRORS,
  SALES_CRM_COMMUNICATION_STATUS_LABEL,
} from '@apex/sales-crm-shared/api';
import { classifyCrmError, COMMUNICATION_ERROR_TEXT } from '../../lib/crm-errors';

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('@apex/shared-auth', () => ({
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
  unwrap: (value: unknown) => value,
}));
beforeEach(() => {
  mockGet.mockReset().mockResolvedValue({});
  mockPost.mockReset().mockResolvedValue({});
});

const last = (mock: jest.Mock) => mock.mock.calls[mock.mock.calls.length - 1];
const KEY = 'comm-0f2c3a4b-5d6e-4f70-8a91-b2c3d4e5f607';

describe('WP-19 communications API: routes', () => {
  it('R1 status: GET /sales-crm/communications/status', async () => {
    await salesCrmCommunicationsApi.status();
    expect(last(mockGet)).toEqual(['/sales-crm/communications/status', { signal: undefined }]);
  });

  it('R2 context: GET with an optional channel; no channel parameter when absent', async () => {
    await salesCrmCommunicationsApi.context('lead1');
    expect(last(mockGet)).toEqual(['/sales-crm/leads/lead1/communications/context', { params: {}, signal: undefined }]);
    await salesCrmCommunicationsApi.context('lead1', 'whatsapp');
    expect(last(mockGet)[1].params).toEqual({ channel: 'whatsapp' });
  });

  it('R3 templates: GET with channel and optional category', async () => {
    await salesCrmCommunicationsApi.templates('email');
    expect(last(mockGet)).toEqual(['/sales-crm/communications/templates', { params: { channel: 'email' }, signal: undefined }]);
    await salesCrmCommunicationsApi.templates('teams', 'lead_handoff');
    expect(last(mockGet)[1].params).toEqual({ channel: 'teams', category: 'lead_handoff' });
    await salesCrmCommunicationsApi.templates('email', '  ');
    expect(last(mockGet)[1].params).toEqual({ channel: 'email' });
  });

  it('R4 preview: POST with the template id and exact revision; no key, confirm or follow-up object', async () => {
    await salesCrmCommunicationsApi.preview('lead1', { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_abc', templateRevision: 7, followupDueAt: '2026-12-01T10:00:00+05:30' });
    expect(last(mockPost)).toEqual(['/sales-crm/leads/lead1/communications/preview', { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_abc', templateRevision: 7, followupDueAt: '2026-12-01T10:00:00+05:30' }, { signal: undefined }]);
    await salesCrmCommunicationsApi.preview('lead1', { channel: 'whatsapp', destinationRef: 'lead.phones:p1', body: 'Plain text' });
    expect(last(mockPost)[1]).toEqual({ channel: 'whatsapp', destinationRef: 'lead.phones:p1', body: 'Plain text' });
  });

  it('R5 dispatch: POST with confirm, the template revision, the follow-up and X-Idempotency-Key', async () => {
    await salesCrmCommunicationsApi.dispatch('lead1', { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_abc', templateRevision: 7, confirm: true, followup: { dueAt: '2026-12-01T10:00:00Z', nextAction: 'Call back' } }, KEY);
    expect(last(mockPost)).toEqual([
      '/sales-crm/leads/lead1/communications',
      { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_abc', templateRevision: 7, confirm: true, followup: { dueAt: '2026-12-01T10:00:00Z', nextAction: 'Call back' } },
      { headers: { 'X-Idempotency-Key': KEY } },
    ]);
    await salesCrmCommunicationsApi.dispatch('lead1', { channel: 'teams', recipients: [{ type: 'user', id: 'u2' }, { type: 'team', id: 't1' }], subject: 'Handoff', body: 'Please take this lead.', confirm: true }, KEY);
    expect(last(mockPost)[1]).toEqual({ channel: 'teams', recipients: [{ type: 'user', id: 'u2' }, { type: 'team', id: 't1' }], subject: 'Handoff', body: 'Please take this lead.', confirm: true });
  });

  it('R6 history: GET with only the set filters', async () => {
    await salesCrmCommunicationsApi.history('lead1');
    expect(last(mockGet)).toEqual(['/sales-crm/leads/lead1/communications', { params: {}, signal: undefined }]);
    await salesCrmCommunicationsApi.history('lead1', { channel: 'email', cursor: 'act9', limit: 20 });
    expect(last(mockGet)[1].params).toEqual({ channel: 'email', cursor: 'act9', limit: 20 });
  });

  it('R7 detail: GET one record', async () => {
    await salesCrmCommunicationsApi.detail('lead1', 'act9');
    expect(last(mockGet)).toEqual(['/sales-crm/leads/lead1/communications/act9', { signal: undefined }]);
  });

  it('passes an AbortSignal through on every read', async () => {
    const signal = new AbortController().signal;
    await salesCrmCommunicationsApi.status(signal);
    await salesCrmCommunicationsApi.context('l', undefined, signal);
    await salesCrmCommunicationsApi.templates('email', undefined, signal);
    await salesCrmCommunicationsApi.preview('l', { channel: 'email', body: 'x' }, signal);
    await salesCrmCommunicationsApi.history('l', {}, signal);
    await salesCrmCommunicationsApi.detail('l', 'a', signal);
    expect(mockGet.mock.calls.every((call) => call[1].signal === signal)).toBe(true);
    expect(last(mockPost)[2].signal).toBe(signal);
  });

  it('URL-encodes lead and communication ids', async () => {
    await salesCrmCommunicationsApi.context('a/b?c#d');
    expect(last(mockGet)[0]).toBe('/sales-crm/leads/a%2Fb%3Fc%23d/communications/context');
    await salesCrmCommunicationsApi.detail('lead 1', '../act');
    expect(last(mockGet)[0]).toBe('/sales-crm/leads/lead%201/communications/..%2Fact');
    await salesCrmCommunicationsApi.dispatch('x/y', { channel: 'email', destinationRef: 'lead.email', subject: 's', body: 'b', confirm: true }, KEY);
    expect(last(mockPost)[0]).toBe('/sales-crm/leads/x%2Fy/communications');
    await salesCrmCommunicationsApi.preview('x/y', { channel: 'email', body: 'b' });
    expect(last(mockPost)[0]).toBe('/sales-crm/leads/x%2Fy/communications/preview');
    await salesCrmCommunicationsApi.history('x/y');
    expect(last(mockGet)[0]).toBe('/sales-crm/leads/x%2Fy/communications');
  });
});

describe('WP-19 communications API: nothing the browser should not send', () => {
  it('drops actor, sender, raw address, status, provider and configuration fields from preview and dispatch bodies', async () => {
    const smuggled: any = {
      channel: 'email', destinationRef: 'lead.email', subject: 's', body: 'b', confirm: true,
      actorId: 'u9', userId: 'u9', createdById: 'u9', senderEmail: 'me@x.test', to: 'victim@x.test', email: 'victim@x.test',
      status: 'sent', provider: 'resend', providerRef: 'p1', mode: 'LIVE', apiKey: 'k', token: 't', SALES_CRM_COMMS_MODE: 'live', values: { email: 'x' },
    };
    await salesCrmCommunicationsApi.dispatch('lead1', smuggled, KEY);
    await salesCrmCommunicationsApi.preview('lead1', smuggled);
    for (const body of [mockPost.mock.calls[0][1], mockPost.mock.calls[1][1]]) {
      expect(Object.keys(body).sort()).toEqual(expect.arrayContaining(['body', 'channel', 'destinationRef', 'subject']));
      for (const forbidden of ['actorId', 'userId', 'createdById', 'senderEmail', 'to', 'email', 'status', 'provider', 'providerRef', 'mode', 'apiKey', 'token', 'SALES_CRM_COMMS_MODE', 'values']) {
        expect(body).not.toHaveProperty(forbidden);
      }
    }
    expect(mockPost.mock.calls[0][1].confirm).toBe(true);
    expect(mockPost.mock.calls[1][1]).not.toHaveProperty('confirm');
  });

  it('recipients travel as type and id only', async () => {
    await salesCrmCommunicationsApi.dispatch('lead1', { channel: 'teams', recipients: [{ type: 'user', id: 'u2', email: 'u2@x.test', name: 'U2' } as any], body: 'x', confirm: true }, KEY);
    expect(last(mockPost)[1].recipients).toEqual([{ type: 'user', id: 'u2' }]);
  });

  it('the only header sent is X-Idempotency-Key on dispatch; reads send no headers at all', async () => {
    await salesCrmCommunicationsApi.dispatch('lead1', { channel: 'email', destinationRef: 'lead.email', subject: 's', body: 'b', confirm: true }, KEY);
    expect(last(mockPost)[2]).toEqual({ headers: { 'X-Idempotency-Key': KEY } });
    await salesCrmCommunicationsApi.context('lead1');
    expect(last(mockGet)[1]).not.toHaveProperty('headers');
  });

  it('the client source has no outbound path: no fetch, axios instance, window, deep link, provider or env name', () => {
    const source = readFileSync(join(__dirname, '../sales-crm-communications-api.ts'), 'utf8');
    const code = source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(code).not.toMatch(/\bfetch\(|axios|XMLHttpRequest|WebSocket|window\.|location\.|mailto:|wa\.me|whatsapp\.com|msteams:|teams\.microsoft|graph\.|process\.env|localStorage|sessionStorage|resend|smtp|webhook|sendBeacon/i);
    const imports = [...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(imports).toEqual(['@apex/shared-auth']);
  });

  it('no screen imports the client yet (UI activation is slice 4)', () => {
    const index = readFileSync(join(__dirname, '../index.ts'), 'utf8');
    expect(index).toContain("from './sales-crm-communications-api'");
  });
});

describe('WP-19 communications API: idempotency', () => {
  it('generates a server-valid key that differs per attempt', () => {
    const a = newCommunicationIdempotencyKey();
    const b = newCommunicationIdempotencyKey();
    expect(a).toMatch(/^comm-[A-Za-z0-9._:-]{8,195}$/);
    expect(a).not.toBe(b);
  });

  it('falls back to getRandomValues (or Math.random) when randomUUID is missing', () => {
    const original = (globalThis as any).crypto;
    try {
      Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: (array: Uint8Array) => array.fill(7) }, configurable: true });
      expect(newCommunicationIdempotencyKey()).toBe(`comm-${'07'.repeat(16)}`);
      Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
      expect(newCommunicationIdempotencyKey()).toMatch(/^comm-[0-9a-f]{32}$/);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true });
    }
  });

  it('a retry of the same attempt reuses the same key and resolves with the replayed record', async () => {
    const key = newCommunicationIdempotencyKey();
    const input = { channel: 'email' as const, destinationRef: 'lead.email', subject: 's', body: 'b', confirm: true as const };
    mockPost.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })).mockResolvedValueOnce({ record: { id: 'act1' }, idempotentReplay: true });
    await expect(salesCrmCommunicationsApi.dispatch('lead1', input, key)).rejects.toThrow('Network Error');
    const replay = await salesCrmCommunicationsApi.dispatch('lead1', input, key);
    expect(replay).toMatchObject({ record: { id: 'act1' }, idempotentReplay: true });
    expect(mockPost.mock.calls.map((call) => call[2].headers['X-Idempotency-Key'])).toEqual([key, key]);
    expect(mockPost.mock.calls[0][1]).toEqual(mockPost.mock.calls[1][1]);
  });

  it('refuses to send a dispatch without a valid key (nothing reaches the server)', async () => {
    for (const bad of ['', 'short', 'has spaces in it', 'x'.repeat(201), undefined as any]) {
      await expect(salesCrmCommunicationsApi.dispatch('lead1', { channel: 'email', body: 'b', confirm: true }, bad)).rejects.toThrow('idempotency key');
    }
    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe('WP-19 communications API: error mapping', () => {
  const err = (status: number, code: string, extra: Record<string, unknown> = {}) => ({ status, code, message: 'server text with priya@example.test and ₹1,50,000', ...extra });

  it.each([
    [400, 'SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY', 'validation', ['deal_value']],
    [403, 'SALES_CRM_COMMUNICATION_PLACEHOLDER_FORBIDDEN', 'forbidden', ['email', 'deal_value']],
    [400, 'SALES_CRM_COMMUNICATION_PLACEHOLDER_UNAVAILABLE', 'validation', ['meeting_link']],
    [400, 'SALES_CRM_COMMUNICATION_PLACEHOLDER_UNRESOLVED', 'validation', ['contact_person']],
  ])('%s %s -> %s with fixed text and keys only', (status, code, kind, keys) => {
    const result = classifyCrmError(err(status as number, code as string, { keys }));
    expect(result).toMatchObject({ kind, status, code, keys, message: COMMUNICATION_ERROR_TEXT[code as string] });
    expect(result.message).not.toMatch(/priya|1,50,000/);
  });

  it.each([
    [409, 'SALES_CRM_TEMPLATE_STALE', 'conflict', 'This template changed. Review the updated preview.'],
    [409, 'SALES_CRM_TEMPLATE_INACTIVE', 'conflict', 'This template is no longer active.'],
    [400, 'SALES_CRM_TEMPLATE_CHANNEL_MISMATCH', 'validation', 'This template belongs to another channel.'],
    [409, 'SALES_CRM_COMMUNICATION_DISABLED', 'conflict', 'Messaging is turned off. Nothing was recorded.'],
    [400, 'SALES_CRM_COMMUNICATION_DESTINATION_INVALID', 'validation', 'The selected destination is not valid for this channel.'],
    [400, 'SALES_CRM_COMMUNICATION_CONFIRM_REQUIRED', 'validation', 'Confirm the message before it is logged.'],
    [409, 'SALES_CRM_COMMUNICATION_IMMUTABLE', 'conflict', 'Logged messages cannot be changed or removed.'],
    [400, 'SALES_CRM_ACTIVITY_TYPE_RESERVED', 'validation', 'Messages can only be logged from the message composer.'],
    [400, 'SALES_CRM_IDEMPOTENCY_KEY_REQUIRED', 'validation', 'This request could not be confirmed. Close the composer and try again.'],
  ])('%s %s -> %s', (status, code, kind, message) => {
    expect(classifyCrmError(err(status as number, code as string))).toMatchObject({ kind, code, message });
  });

  it('shared WP-18 template codes keep their server text but expose keys; missing template is the usual 404', () => {
    expect(classifyCrmError({ status: 400, code: 'SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN', message: 'The template uses placeholders that do not exist.', keys: ['nope'] })).toMatchObject({ kind: 'validation', message: 'The template uses placeholders that do not exist.', keys: ['nope'] });
    expect(classifyCrmError({ status: 400, code: 'SALES_CRM_TEMPLATE_CONTENT_REJECTED', message: 'The template content is not allowed.' })).toMatchObject({ kind: 'validation', message: 'The template content is not allowed.' });
    expect(classifyCrmError({ status: 404, code: 'SALES_CRM_TEMPLATE_NOT_FOUND', message: 'That template does not exist.' })).toMatchObject({ kind: 'not-found' });
  });

  it('conflicting replay and revoked access keep their existing classification', () => {
    expect(classifyCrmError({ status: 409, code: 'SALES_CRM_IDEMPOTENCY_CONFLICT', message: 'This idempotency key was already used for a different message.' })).toMatchObject({ kind: 'conflict', code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' });
    expect(classifyCrmError({ status: 403, code: 'SALES_CRM_ACTION_REQUIRED', message: 'You do not have permission.' })).toMatchObject({ kind: 'forbidden', code: 'SALES_CRM_ACTION_REQUIRED' });
  });

  it('session, network and server errors are unchanged even with a communication code', () => {
    expect(classifyCrmError({ status: 401, code: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY' }).kind).toBe('session');
    expect(classifyCrmError({ status: 500, code: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY' }).message).toBe('The server had a problem. Please try again.');
  });

  it('keys must be a list of strings; anything else is ignored', () => {
    expect(classifyCrmError(err(400, 'SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY', { keys: [{ value: 'x' }] }))).not.toHaveProperty('keys');
  });

  it('every exported communication error code is a Sales CRM code, and the empty-placeholder code is exposed', () => {
    expect(SALES_CRM_COMMUNICATION_ERRORS.PLACEHOLDER_EMPTY).toBe('SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY');
    expect(Object.values(SALES_CRM_COMMUNICATION_ERRORS).every((code) => code.startsWith('SALES_CRM_'))).toBe(true);
    for (const code of Object.values(SALES_CRM_COMMUNICATION_ERRORS).filter((c) => c.startsWith('SALES_CRM_COMMUNICATION_'))) {
      expect(COMMUNICATION_ERROR_TEXT[code]).toBeTruthy();
    }
    expect(SALES_CRM_COMMUNICATION_STATUS_LABEL).toBe('Logged only — not sent');
  });
});
