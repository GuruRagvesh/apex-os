/**
 * Customer-facing CRM templates use the person's CRM display name (SalesCrmMember.displayName), falling back to the canonical
 * Apex name. Nothing else about the person's CRM membership (role label, functions, actions) is ever loaded or exposed, a name
 * with no mapped user id stays exactly as given, and global Apex names are never changed.
 */
import { CommunicationRenderContextService, RenderLead } from '../../src/modules/business/sales-crm/communications/communication-render-context.service';

const lead = (over: Partial<RenderLead> = {}): RenderLead => ({ id: 'l1', ownerId: 'u-owner', company: 'Acme', poc: 'Asha', email: 'asha@acme.test', phone: '+91 90000 00001', leadStage: 'Created', ...over });

function build(users: Record<string, any>) {
  const findUnique = jest.fn(async ({ where }: any) => users[where.id] ?? null);
  const prisma: any = { user: { findUnique } };
  const policy: any = { canViewContact: jest.fn(() => true) };
  const service = new CommunicationRenderContextService(prisma, {} as any, policy);
  return { service, findUnique };
}
const render = (service: CommunicationRenderContextService, keys: string[], over: { lead?: Partial<RenderLead>; viewer?: any } = {}) =>
  service.build({ lead: lead(over.lead), viewer: over.viewer ?? { id: 'u-sender', name: 'Typed Viewer Name' }, channel: 'email' as any, keys });

describe('outbound template names', () => {
  it('uses the CRM display name for the lead owner and the sender, not the Apex name', async () => {
    const { service } = build({
      'u-owner': { name: 'Smita M', email: 'smita.p@integration.invalid', salesCrmMember: { displayName: 'Smita Mockwell' } },
      'u-sender': { name: 'Sudhir SuperAdmin', email: 'sudhir@integration.invalid', salesCrmMember: { displayName: 'Sudhir Admin' } },
    });
    const ctx = await render(service, ['lead_owner', 'owner_name', 'sender_name']);
    expect(ctx.values).toMatchObject({ lead_owner: 'Smita Mockwell', owner_name: 'Smita Mockwell', sender_name: 'Sudhir Admin' });
  });

  it('falls back to the canonical Apex name when there is no display name, a blank one, or no membership row', async () => {
    const { service } = build({
      'u-owner': { name: 'Hemant Exemplar', email: 'h@x.test', salesCrmMember: { displayName: '   ' } },
      'u-sender': { name: 'Varsha', email: 'v@x.test', salesCrmMember: null },
    });
    const ctx = await render(service, ['lead_owner', 'owner_name', 'sender_name']);
    expect(ctx.values).toMatchObject({ lead_owner: 'Hemant Exemplar', owner_name: 'Hemant Exemplar', sender_name: 'Varsha' });
  });

  it('a name with no mapped user id is left exactly as given: an unowned lead renders empty, and a viewer with no id keeps the typed name', async () => {
    const { service, findUnique } = build({});
    const ctx = await render(service, ['lead_owner', 'sender_name'], { lead: { ownerId: null }, viewer: { id: null, name: 'Free Text Sender' } });
    expect(ctx.values).toMatchObject({ lead_owner: '', sender_name: 'Free Text Sender' });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('never loads or exposes the role label, functions, actions or any authorization detail', async () => {
    const { service, findUnique } = build({
      'u-owner': { name: 'Smita M', email: 'smita.p@integration.invalid', salesCrmMember: { displayName: 'Smita Mockwell' } },
    });
    const ctx = await render(service, ['lead_owner', 'owner_email']);
    const selects = findUnique.mock.calls.map((call: any[]) => JSON.stringify(call[0].select));
    expect(selects.join('|')).toMatch(/displayName/);
    expect(selects.join('|')).not.toMatch(/roleLabel|function|action|role|state|department/i);
    expect(JSON.stringify(ctx)).not.toMatch(/roleLabel|SUPER|functions|crm\./i);
    expect(ctx.values.owner_email).toBe('smita.p@integration.invalid'); // unchanged behaviour
  });

  it('only loads people when a placeholder actually needs them', async () => {
    const { service, findUnique } = build({});
    await render(service, ['lead_name', 'company_name']);
    expect(findUnique).not.toHaveBeenCalled();
  });
});
