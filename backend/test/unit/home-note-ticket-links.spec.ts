import { HomeExperienceService } from '../../src/modules/platform/dashboard/home-experience.service';

/** Note-to-ticket (9 Dec 2026): which note lines became which tickets, kept in the notes bundle. */
function setup(initialNotes: string | null, tickets: Array<{ id: string; ticketId: string; createdById: string }>) {
  const store: { notes: string | null } = { notes: initialNotes };
  const prisma = {
    dashboardWorkspace: {
      findUnique: jest.fn(async () => (store.notes === null ? null : { notes: store.notes, checklist: [], shortcuts: [], updatedAt: new Date() })),
      upsert: jest.fn(async ({ create, update }: any) => { store.notes = (update?.notes ?? create?.notes) ?? store.notes; }),
      update: jest.fn(async ({ data }: any) => { store.notes = data.notes; }),
    },
    ticket: {
      findMany: jest.fn(async ({ where }: any) => tickets
        .filter((t) => where.id.in.includes(t.id) && t.createdById === where.createdById)
        .map(({ id, ticketId }) => ({ id, ticketId }))),
    },
  };
  const service = new HomeExperienceService(prisma as any, {} as any, {} as any, {} as any, {} as any, { companyToday: () => '2026-12-09' } as any, {} as any);
  return { service, store };
}

const savedNotes = JSON.stringify({ version: 2, items: [{ id: 'note-1', title: 'Sprint check-in', content: 'Fix login\nInfo only', createdAt: null, updatedAt: null }] });

describe('Note ticket links', () => {
  it('links note lines to tickets the person created and returns the ticket numbers', async () => {
    const { service } = setup(savedNotes, [{ id: 't1', ticketId: 'TKT-1110', createdById: 'u1' }]);
    const result: any = await service.addNoteTicketLinks('u1', { source: 'note:note-1', links: [{ line: 'Fix login', ticketId: 't1' }] });
    expect(result.ticketLinks).toEqual([{ source: 'note:note-1', line: 'Fix login', ticketId: 't1', code: 'TKT-1110' }]);
    expect(result.notes[0].content).toBe('Fix login\nInfo only');
  });

  it('refuses tickets someone else created', async () => {
    const { service } = setup(savedNotes, [{ id: 't1', ticketId: 'TKT-1110', createdById: 'other' }]);
    await expect(service.addNoteTicketLinks('u1', { source: 'note:note-1', links: [{ line: 'Fix login', ticketId: 't1' }] }))
      .rejects.toThrow('Only tickets you created can be linked');
  });

  it('refuses an unknown source', async () => {
    const { service } = setup(savedNotes, []);
    await expect(service.addNoteTicketLinks('u1', { source: 'chat:x', links: [{ line: 'a', ticketId: 't1' }] })).rejects.toThrow('Unknown note');
  });

  it('keeps the links when the notes are saved again, and does not add the same link twice', async () => {
    const { service, store } = setup(savedNotes, [{ id: 't1', ticketId: 'TKT-1110', createdById: 'u1' }]);
    await service.addNoteTicketLinks('u1', { source: 'meeting:m1', links: [{ line: 'Fix login', ticketId: 't1' }] });
    await service.addNoteTicketLinks('u1', { source: 'meeting:m1', links: [{ line: 'Fix login', ticketId: 't1' }] });
    await service.updateWorkspace('u1', { notes: [{ id: 'note-1', title: 'Sprint check-in', content: 'Changed', createdAt: null, updatedAt: null }] });
    const links = JSON.parse(store.notes!).ticketLinks;
    expect(links).toHaveLength(1);
    expect(JSON.parse(store.notes!).items[0].content).toBe('Changed');
  });

  it('an edited line keeps its ticket (10 Dec 2026); other notes and tickets are untouched', async () => {
    const { service, store } = setup(savedNotes, [{ id: 't1', ticketId: 'TKT-1110', createdById: 'u1' }, { id: 't2', ticketId: 'TKT-1111', createdById: 'u1' }]);
    await service.addNoteTicketLinks('u1', { source: 'note:note-1', links: [{ line: 'Fix login', ticketId: 't1' }] });
    await service.addNoteTicketLinks('u1', { source: 'meeting:m1', links: [{ line: 'Fix login', ticketId: 't2' }] });
    const result: any = await service.relinkNoteTicketLinks('u1', { source: 'note:note-1', changes: [{ from: 'Fix login', to: 'Fix the login page' }] });
    expect(result.ticketLinks).toEqual([
      { source: 'note:note-1', line: 'Fix the login page', ticketId: 't1', code: 'TKT-1110' },
      { source: 'meeting:m1', line: 'Fix login', ticketId: 't2', code: 'TKT-1111' },
    ]);
    expect(JSON.parse(store.notes!).items[0].content).toBe('Fix login\nInfo only');
  });

  it('relink refuses an unknown note and does nothing when no linked line changed', async () => {
    const { service } = setup(savedNotes, []);
    await expect(service.relinkNoteTicketLinks('u1', { source: 'chat:x', changes: [{ from: 'a', to: 'b' }] })).rejects.toThrow('Unknown note');
    const result: any = await service.relinkNoteTicketLinks('u1', { source: 'note:note-1', changes: [{ from: 'a', to: 'b' }] });
    expect(result.ticketLinks).toEqual([]);
  });

  it('works for someone who never saved a note', async () => {
    const { service } = setup(null, [{ id: 't1', ticketId: 'TKT-1', createdById: 'u1' }]);
    const result: any = await service.addNoteTicketLinks('u1', { source: 'meeting:m1', links: [{ line: 'Book room', ticketId: 't1' }] });
    expect(result.ticketLinks).toHaveLength(1);
  });
});
