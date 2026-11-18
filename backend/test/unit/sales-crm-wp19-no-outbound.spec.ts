import * as http from 'http';
import * as https from 'https';
import * as net from 'net';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { composer, communicationsKit, emailBody, futureIso } from '../helpers/sales-crm-wp19-fixtures';
import { admin } from '../helpers/sales-crm-wp09-fixtures';

/**
 * WP-19 zero-outbound proof, part 1 (plan 13.2 items 1 and 3). Part 2 runs the real service on PostgreSQL with a
 * socket guard (test/integration-pg/s19b-sales-crm-communications-no-outbound.int-spec.ts).
 */
const ROOT = join(__dirname, '../../src/modules/business/sales-crm/communications');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
  });
}

describe('WP-19 no outbound: static', () => {
  const sources = files(ROOT).map((path) => ({ path: relative(ROOT, path), text: readFileSync(path, 'utf8') }));
  const importsOf = (text: string) => [...text.matchAll(/from\s+['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

  it('covers every communications file (constants, resolver, destination, mapper, service, controllers, DTOs, port)', () => {
    expect(sources.map((s) => s.path.replace(/\\/g, '/')).sort()).toEqual([
      'communication-destination.ts', 'communication-mode.resolver.ts', 'communication-render-context.service.ts', 'communication-response.mapper.ts', 'communication-status.controller.ts', 'communication-templates.reader.ts',
      'communication.constants.ts', 'communications.controller.ts', 'communications.providers.ts', 'communications.service.ts',
      'dto/communication-context-query.dto.ts', 'dto/communication-history-query.dto.ts', 'dto/communication-templates-query.dto.ts', 'dto/dispatch-communication.dto.ts',
      'providers/communication-provider.port.ts',
    ]);
  });

  it('imports no email, HTTP, WhatsApp, Teams, webhook, push, notification or queue module', () => {
    const forbidden = /(platform\/email|email\.service|mailer|nodemailer|resend|smtp|axios|node-fetch|undici|got$|^http$|^https$|^node:http|^node:https|^net$|^node:net|whatsapp|teams|webhook|web-push|push-notification|notification-event|notifications\.service|bull|bullmq|amqp|kafka|sqs|graph|twilio|@microsoft|socket\.io|gateway|realtime)/i;
    for (const { path, text } of sources) {
      for (const spec of importsOf(text)) expect({ path, spec, forbidden: forbidden.test(spec) }).toEqual({ path, spec, forbidden: false });
    }
  });

  it('contains no outbound call shape, provider host or deep link', () => {
    const banned = /\bfetch\(|\.request\(|sendMail|emails\.send|sendEmail|sendNotification|graph\.microsoft\.com|graph\.facebook\.com|api\.whatsapp\.com|wa\.me|msteams:|teams\.microsoft\.com|mailto:|window\.open|new WebSocket|XMLHttpRequest/;
    for (const { path, text } of sources) expect({ path, hit: banned.exec(text)?.[0] ?? null }).toEqual({ path, hit: null });
  });

  it('the provider port is types only: no class, no function body, nothing to call', () => {
    const port = sources.find((s) => s.path.replace(/\\/g, '/') === 'providers/communication-provider.port.ts')!.text;
    expect(port).not.toMatch(/\bclass\b|\bfunction\b|=>|\bnew\b|\bimport\b/);
  });

  it('reads no configuration other than the mode setting, and never echoes it', () => {
    const envReads = sources.flatMap(({ path, text }) => [...text.matchAll(/process\.env(?:\.(\w+)|\[\s*(\w+)\s*\])/g)].map((m) => ({ path, name: m[1] ?? m[2] })));
    expect(envReads).toEqual([{ path: 'communication-mode.resolver.ts', name: 'MODE_SETTING' }]);
    const resolver = sources.find((s) => s.path === 'communication-mode.resolver.ts')!.text;
    expect(resolver).not.toMatch(/console\.|Logger|logger\./);
  });
});

describe('WP-19 no outbound: runtime spies', () => {
  const calls: string[] = [];
  const spies: jest.SpyInstance[] = [];
  const originalFetch = (globalThis as any).fetch;

  beforeAll(() => {
    const trap = (name: string) => (..._args: any[]) => { calls.push(name); throw new Error(`outbound attempt: ${name}`); };
    spies.push(jest.spyOn(http, 'request').mockImplementation(trap('http.request') as any));
    spies.push(jest.spyOn(http, 'get').mockImplementation(trap('http.get') as any));
    spies.push(jest.spyOn(https, 'request').mockImplementation(trap('https.request') as any));
    spies.push(jest.spyOn(https, 'get').mockImplementation(trap('https.get') as any));
    spies.push(jest.spyOn(net, 'connect').mockImplementation(trap('net.connect') as any));
    spies.push(jest.spyOn(net.Socket.prototype, 'connect').mockImplementation(trap('socket.connect') as any));
    (globalThis as any).fetch = jest.fn(trap('fetch'));
  });
  afterAll(() => {
    spies.forEach((spy) => spy.mockRestore());
    (globalThis as any).fetch = originalFetch;
  });

  it('context, every channel, follow-up, replay, conflict, disabled and refusals make zero outbound calls', async () => {
    const k = communicationsKit();
    await k.service.context('l1', composer());
    await k.service.dispatch('l1', emailBody({ followup: { dueAt: futureIso(), nextAction: 'Call back' } }), composer(), 'spy-key-0001');
    await k.service.dispatch('l1', emailBody({ followup: { dueAt: futureIso(), nextAction: 'Call back' } }), composer(), 'spy-key-0001').catch(() => undefined);
    await k.service.dispatch('l1', emailBody({ body: 'conflict' }), composer(), 'spy-key-0001').catch(() => undefined);
    await k.service.dispatch('l1', { channel: 'whatsapp', destinationRef: 'lead.phones:ph1', body: 'Reminder', confirm: true }, admin('a1'), 'spy-key-0002');
    await k.service.dispatch('l1', { channel: 'teams', recipients: [{ type: 'user', id: 'active-u2' }], body: 'Handoff', confirm: true }, composer(), 'spy-key-0003');
    await k.service.history('l1', composer(), {});
    k.service.status();
    await communicationsKit({ mode: 'DISABLED' }).service.dispatch('l1', emailBody(), composer(), 'spy-key-0004').catch(() => undefined);
    await k.service.dispatch('l1', emailBody({ body: '<b>x</b>' }), composer(), 'spy-key-0005').catch(() => undefined);
    expect(k.activities).toHaveLength(3);
    expect(calls).toEqual([]);
    expect((globalThis as any).fetch).not.toHaveBeenCalled();
  });
});
