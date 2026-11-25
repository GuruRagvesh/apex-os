/**
 * WP-19 slice 1: zero-outbound proof on the real stack (plan 13.2 item 4), modelled on t15.
 *
 * The real communications service, the real events, audit, notification and authorization services, and real
 * PostgreSQL. Every Node outbound path is trapped (sockets, HTTP/HTTPS, fetch, DNS) and every provider credential
 * name is set to a dummy value with the mode set to `live`. Prisma's query engine is native and does not use Node
 * sockets, so the database still works while any JavaScript-level network attempt fails the test.
 */
import * as dns from 'dns';
import * as http from 'http';
import * as https from 'https';
import * as net from 'net';
import * as tls from 'tls';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { SalesCrmAuditService } from '../../src/modules/business/sales-crm/common/sales-crm-audit.service';
import { SalesCrmEventsService } from '../../src/modules/business/sales-crm/common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../../src/modules/business/sales-crm/common/sales-crm-idempotency.service';
import { SalesCrmNotificationService } from '../../src/modules/business/sales-crm/common/sales-crm-notification.service';
import { SalesCrmRecipientResolverService } from '../../src/modules/business/sales-crm/common/sales-crm-recipient-resolver.service';
import { SalesCrmRealtimeService } from '../../src/modules/business/sales-crm/common/sales-crm-realtime.service';
import { CommunicationModeResolver } from '../../src/modules/business/sales-crm/communications/communication-mode.resolver';
import { CommunicationsService } from '../../src/modules/business/sales-crm/communications/communications.service';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';
import { CommunicationRenderContextService } from '../../src/modules/business/sales-crm/communications/communication-render-context.service';
import { CommunicationTemplatesReader } from '../../src/modules/business/sales-crm/communications/communication-templates.reader';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const OWNER = 'u-s19b-owner';
const PEER = 'u-s19b-peer';
const LEAD = 'lead-s19b';
const PROVIDER_NAMES = [
  'MICROSOFT_TENANT_ID', 'MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'SMTP_HOST', 'SMTP_PORT',
  'SMTP_USER', 'SMTP_PASS', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'TEAMS_WEBHOOK_URL', 'MS_TEAMS_WEBHOOK_URL',
  'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT',
];
const SETTING = 'SALES_CRM_COMMS_MODE';

describe('S19B Sales CRM communications: zero outbound on the real stack (PostgreSQL)', () => {
  let prisma: PrismaService;
  let comms: CommunicationsService;
  let owner: any;
  const attempts: string[] = [];
  const spies: jest.SpyInstance[] = [];
  const saved: Record<string, string | undefined> = {};
  const originalFetch = (globalThis as any).fetch;
  const email = { sendEmail: jest.fn() };
  const apexNotifications = { create: jest.fn() };
  const gateway = { emitSalesCrmChanged: jest.fn() };

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    await prisma.$executeRawUnsafe(`TRUNCATE TABLE users, roles, departments, sales_crm_idempotency_keys RESTART IDENTITY CASCADE`);
    await prisma.role.create({ data: { id: 'r-s19b-emp', name: 'EMPLOYEE', level: 4 } as any });
    await prisma.department.create({ data: { id: 'd-s19b', name: 'S19B Sales' } });
    for (const id of [OWNER, PEER]) {
      await prisma.user.create({ data: { id, roleId: 'r-s19b-emp', name: id, email: `${id}@integration.invalid`, password: 'x', currentStatus: 'OFFLINE', departmentId: 'd-s19b' } as any });
      await prisma.salesCrmAccessProfile.create({ data: { userId: id, mode: 'GRANT', createdById: id, updatedById: id, functions: { create: [{ function: 'PRE_SALES' }] } } as any });
    }
    await prisma.salesCrmMember.createMany({
      data: [OWNER, PEER].map((userId) => ({ userId, state: 'ACTIVE' as const, departmentId: 'd-s19b' })),
    });
    await prisma.lead.create({ data: { id: LEAD, ownerId: OWNER, departmentId: 'd-s19b', company: 'S19B Client', poc: 'Ravi', email: 'ravi@s19b-client.invalid', phone: '+91 97777 66655', createdById: OWNER } as any });

    const access = new AccessPolicyService(prisma);
    const authz = new SalesCrmAuthorizationService(prisma, { now: () => new Date(), companyTimezone: () => 'Asia/Kolkata' } as any, apexNotifications as any, email as any);
    const events = new SalesCrmEventsService(new SalesCrmAuditService(prisma), new SalesCrmRecipientResolverService(authz, new SalesAccessService(prisma, access)), new SalesCrmNotificationService(new SalesCrmRealtimeService(gateway as any)));
    const salesAccess = new SalesAccessService(prisma, access);
    const leadPolicy = new LeadAccessPolicy(access);
    comms = new CommunicationsService(prisma, salesAccess, leadPolicy, events, new SalesCrmIdempotencyService(prisma), authz, new CommunicationModeResolver(), new CommunicationTemplatesReader(prisma), new CommunicationRenderContextService(prisma, salesAccess, leadPolicy));
    // Slice 2: an active template in the WP-18 document, written directly (no WP-18 service needed for this proof).
    await prisma.$executeRawUnsafe(`DELETE FROM sales_crm_configurations WHERE key LIKE 'communication-templates%'`);
    await prisma.salesCrmConfiguration.create({ data: { key: 'communication-templates', version: 1, updatedById: OWNER, config: { templates: [
      { id: 'tpl_s19b', name: 'S19B intro', channel: 'email', category: 'intro', subject: 'Hello {{contact_person}}', body: 'Dear {{contact_person}} at {{company_name}}, reach me at {{sender_email}}.', status: 'active', revision: 1, createdAt: new Date().toISOString(), createdById: OWNER, updatedAt: new Date().toISOString(), updatedById: OWNER },
    ] } } });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: OWNER }, select: { id: true, name: true, departmentId: true, role: { select: { name: true } } } });
    owner = { ...row, salesCrmEntitlement: await authz.snapshot(OWNER) };

    // Arm the traps only after setup, so nothing above is mistaken for the code under test.
    for (const name of [SETTING, ...PROVIDER_NAMES]) saved[name] = process.env[name];
    for (const name of PROVIDER_NAMES) process.env[name] = 'dummy-not-a-real-credential';
    process.env[SETTING] = 'live';
    const trap = (name: string) => (..._args: any[]) => { attempts.push(name); throw new Error(`outbound attempt blocked: ${name}`); };
    spies.push(jest.spyOn(net.Socket.prototype, 'connect').mockImplementation(trap('net.Socket.connect') as any));
    spies.push(jest.spyOn(net, 'connect').mockImplementation(trap('net.connect') as any));
    spies.push(jest.spyOn(net, 'createConnection').mockImplementation(trap('net.createConnection') as any));
    spies.push(jest.spyOn(tls, 'connect').mockImplementation(trap('tls.connect') as any));
    spies.push(jest.spyOn(http, 'request').mockImplementation(trap('http.request') as any));
    spies.push(jest.spyOn(http, 'get').mockImplementation(trap('http.get') as any));
    spies.push(jest.spyOn(https, 'request').mockImplementation(trap('https.request') as any));
    spies.push(jest.spyOn(https, 'get').mockImplementation(trap('https.get') as any));
    spies.push(jest.spyOn(dns, 'lookup').mockImplementation(trap('dns.lookup') as any));
    (globalThis as any).fetch = jest.fn(trap('fetch'));
  });

  afterAll(async () => {
    spies.forEach((spy) => spy.mockRestore());
    (globalThis as any).fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    await prisma?.$disconnect();
  });

  it('with every provider name set and mode=live: status says LOG_ONLY and no provider is contacted', () => {
    const status = comms.status();
    expect(status).toMatchObject({ mode: 'LOG_ONLY', reason: 'live_not_available', liveDeliveryAvailable: false });
    expect(JSON.stringify(status)).not.toMatch(/dummy|MICROSOFT|RESEND|SMTP|WHATSAPP_|TEAMS_WEBHOOK|VAPID|SALES_CRM_COMMS_MODE|https?:/);
  });

  it('email, WhatsApp and Teams dispatches (with and without follow-up, plus a replay) log records and make zero outbound attempts', async () => {
    const phones = await prisma.salesCrmLeadPhone.findMany({ where: { leadId: LEAD } });
    const whatsappRef = phones[0] ? `lead.phones:${phones[0].id}` : 'lead.phone';
    const results = [
      await comms.dispatch(LEAD, { channel: 'email', destinationRef: 'lead.email', subject: 'Dates', body: 'Proposed dates attached.', confirm: true }, owner, 's19b-key-email-001'),
      await comms.dispatch(LEAD, { channel: 'whatsapp', destinationRef: whatsappRef, body: 'Reminder for tomorrow.', confirm: true, followup: { dueAt: new Date(Date.now() + 86_400_000).toISOString(), nextAction: 'Call back' } }, owner, 's19b-key-wa-0001'),
      await comms.dispatch(LEAD, { channel: 'teams', recipients: [{ type: 'user', id: PEER }, { type: 'department', id: 'd-s19b' }], body: 'Handing this lead over.', confirm: true }, owner, 's19b-key-teams-01'),
      await comms.dispatch(LEAD, { channel: 'email', destinationRef: 'lead.email', subject: 'Dates', body: 'Proposed dates attached.', confirm: true }, owner, 's19b-key-email-001'),
    ];
    expect(results.map((r) => [r.record.channel, r.status, r.idempotentReplay])).toEqual([['email', 'logged_not_sent', false], ['whatsapp', 'logged_not_sent', false], ['teams', 'logged_not_sent', false], ['email', 'logged_not_sent', true]]);
    await comms.context(LEAD, owner);
    await comms.history(LEAD, owner, {});
    // Slice 2: templates list, preview and a template dispatch (plus its replay) on the same trapped stack.
    expect((await comms.listTemplates('email')).templates.map((t) => t.id)).toEqual(['tpl_s19b']);
    const preview = await comms.preview(LEAD, { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_s19b', templateRevision: 1 }, owner);
    expect(preview).toMatchObject({ subject: 'Hello Ravi', hiddenPlaceholders: [], canDispatch: true });
    const templated = await comms.dispatch(LEAD, { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_s19b', templateRevision: 1, confirm: true }, owner, 's19b-key-tpl-0001');
    const templatedAgain = await comms.dispatch(LEAD, { channel: 'email', destinationRef: 'lead.email', templateId: 'tpl_s19b', templateRevision: 1, confirm: true }, owner, 's19b-key-tpl-0001');
    expect([templated.status, templated.idempotentReplay, templatedAgain.idempotentReplay]).toEqual(['logged_not_sent', false, true]);
    expect(templated.record.template).toMatchObject({ id: 'tpl_s19b', revision: 1 });

    expect(attempts).toEqual([]);
    expect((globalThis as any).fetch).not.toHaveBeenCalled();
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(apexNotifications.create).not.toHaveBeenCalled();
    // The communication event is audit-only: no notification row. The follow-up keeps the existing in-app behaviour.
    expect(await prisma.salesCrmNotification.count({ where: { eventType: 'lead.communication_logged' } })).toBe(0);
    expect(await prisma.leadActivity.count({ where: { leadId: LEAD, stageDetails: { path: ['status'], equals: 'sent' } } })).toBe(0);
    expect(await prisma.leadActivity.count({ where: { leadId: LEAD, stageDetails: { path: ['kind'], equals: 'communication' } } })).toBe(4);
  });
});
