import { CelebrationsService } from './celebrations.service';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** A tiny in-memory stand-in for the celebration_wishes table. */
function cardStore() {
  const rows: any[] = [];
  const match = (row: any, where: any = {}) => Object.entries(where).every(([key, value]: [string, any]) => {
    if (key === 'kind_businessDate_celebrantId_senderId') return match(row, value);
    if (value && typeof value === 'object' && 'in' in value) return value.in.includes(row[key]);
    if (value instanceof Date) return row[key]?.getTime() === value.getTime();
    return row[key] === value;
  });
  return {
    rows,
    findMany: jest.fn(async ({ where }: any) => rows.filter((row) => match(row, where))),
    findUnique: jest.fn(async ({ where }: any) => rows.find((row) => match(row, where)) ?? null),
    findFirst: jest.fn(async ({ where }: any) => rows.find((row) => match(row, where)) ?? null),
    create: jest.fn(async ({ data }: any) => { const row = { id: `card-${rows.length + 1}`, seenAt: null, createdAt: new Date(), ...data }; rows.push(row); return row; }),
    update: jest.fn(async ({ where, data }: any) => Object.assign(rows.find((row) => row.id === where.id), data)),
    deleteMany: jest.fn(async ({ where }: any) => {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i].businessDate < where.businessDate.lt) rows.splice(i, 1);
      return { count: before - rows.length };
    }),
    updateMany: jest.fn(async ({ where, data }: any) => { const hit = rows.filter((row) => match(row, where)); hit.forEach((row) => Object.assign(row, data)); return { count: hit.length }; }),
  };
}

function setup(people: Array<{ id: string; name: string; dateOfBirth?: string; joiningDate?: string }>) {
  const sent: Array<{ userId: string; eventKey: string; data: any }> = [];
  const prisma = {
    user: {
      findMany: jest.fn().mockResolvedValue(people.map((person) => ({
        id: person.id, name: person.name, avatar: null, photoUrl: null, department: null,
        dateOfBirth: person.dateOfBirth ? day(person.dateOfBirth) : null,
        joiningDate: person.joiningDate ? day(person.joiningDate) : null,
      }))),
      findFirst: jest.fn().mockResolvedValue({ name: 'Viewer Person' }),
      findUnique: jest.fn().mockResolvedValue({ name: 'Joiner Person' }),
    },
    notification: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    celebrationWish: cardStore(),
  };
  const tva = { companyBusinessDate: () => '2026-12-11' };
  const notifications = { sendNotification: jest.fn(async (userId: string, eventKey: string, data: any) => { sent.push({ userId, eventKey, data }); }) };
  const service = new CelebrationsService(prisma as any, tva as any, notifications as any);
  return { service, sent, prisma };
}

describe('CelebrationsService', () => {
  it('lists the work anniversaries in a month, from the first full year, without the joining year', async () => {
    const { service } = setup([
      { id: 'three', name: 'Three Years', joiningDate: '2023-12-11' },
      { id: 'one', name: 'One Year', joiningDate: '2025-12-31' },
      { id: 'new', name: 'Joined This Month', joiningDate: '2026-12-02' },
      { id: 'other', name: 'Other Month', joiningDate: '2020-01-11' },
      { id: 'birthday-only', name: 'Birthday Only', dateOfBirth: '1990-12-05' },
    ]);
    const rows = await service.anniversaryMonth('2026-12');
    expect(rows).toEqual([
      { date: '2026-12-11', years: 3, person: expect.objectContaining({ id: 'three', name: 'Three Years' }) },
      { date: '2026-12-31', years: 1, person: expect.objectContaining({ id: 'one' }) },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/joiningDate|dateOfBirth/);
    await expect(service.anniversaryMonth('2026-13')).rejects.toThrow('YYYY-MM');
  });

  it('returns birthdays and work anniversaries for today, with the right cards', async () => {
    const { service, sent } = setup([
      { id: 'young', name: 'Young Person', dateOfBirth: '1999-12-11' },
      { id: 'older', name: 'Older Person', dateOfBirth: '1980-12-11' },
      { id: 'joiner', name: 'Joiner Person', joiningDate: '2023-12-11' },
      { id: 'new-joiner', name: 'New Joiner', joiningDate: '2026-12-11' },
      { id: 'other-day', name: 'Other Day', dateOfBirth: '1990-12-12', joiningDate: '2020-01-11' },
    ]);

    const asYoung = await service.today('young');
    const young = asYoung.people.find((entry) => entry.id === 'young')!;
    expect(['beige-blue', 'watercolour-floral']).toContain(young.card);
    expect(asYoung.people.find((entry) => entry.id === 'older')!.card).toBe('reminder');
    const anniversary = asYoung.people.find((entry) => entry.kind === 'WORK_ANNIVERSARY')!;
    expect(anniversary).toMatchObject({ id: 'joiner', years: 3, card: 'reminder' });
    // Joined today (0 years) and other days are not celebrated.
    expect(asYoung.people.map((entry) => entry.id).sort()).toEqual(['joiner', 'older', 'young']);
    // Ages never leave the server.
    expect(JSON.stringify(asYoung)).not.toMatch(/dateOfBirth|age|1999|1980/);

    const asOlder = await service.today('older');
    expect(['sage-gold', 'brown-typographic']).toContain(asOlder.people.find((entry) => entry.id === 'older')!.card);
    const asJoiner = await service.today('joiner');
    expect(['brown-watercolour', 'purple-floral']).toContain(asJoiner.people.find((entry) => entry.id === 'joiner')!.card);

    expect(sent.some((entry) => entry.eventKey === 'workAnniversary' && /3 years/.test(entry.data.message))).toBe(true);
  });

  it('sends a work anniversary wish only on the day', async () => {
    const { service, sent } = setup([{ id: 'joiner', name: 'Joiner Person', joiningDate: '2023-12-11' }]);
    await expect(service.sendWish('viewer', 'joiner', 'WORK_ANNIVERSARY')).resolves.toMatchObject({ sent: true });
    expect(sent.at(-1)).toMatchObject({ userId: 'joiner', data: { title: 'Viewer Person sent you a work anniversary card' } });
    await expect(service.sendWish('viewer', 'joiner', 'BIRTHDAY')).rejects.toThrow('does not have a birthday today');
    await expect(service.sendWish('joiner', 'joiner', 'WORK_ANNIVERSARY')).rejects.toThrow('does not need a wish');
  });

  it('keeps personal cards private, one per sender, with the exact message written', async () => {
    const { service, sent, prisma } = setup([{ id: 'bday', name: 'Birthday Person', dateOfBirth: '1999-12-11' }]);
    await service.sendWish('viewer', 'bday', 'BIRTHDAY', { cardStyle: 'mint', message: '  Cake is   on you today!  ' });
    expect(prisma.celebrationWish.rows[0]).toMatchObject({ senderId: 'viewer', celebrantId: 'bday', cardStyle: 'mint', message: 'Cake is on you today!' });
    expect(sent.at(-1)!.data.message).not.toContain('Cake'); // the message only shows on the card itself
    await expect(service.sendWish('viewer', 'bday', 'BIRTHDAY', { message: 'again' })).rejects.toThrow('already sent');
    await expect(service.sendWish('other', 'bday', 'BIRTHDAY', { message: 'x'.repeat(201) })).rejects.toThrow('200 characters');
    await service.sendWish('other', 'bday', 'BIRTHDAY', { cardStyle: 'neon' });
    expect(prisma.celebrationWish.rows[1]).toMatchObject({ cardStyle: 'beige', message: 'Wishing you a wonderful day and a brilliant year ahead!' });

    expect((await service.myCards('bday')).cards).toHaveLength(2);
    expect((await service.myCards('viewer')).cards).toHaveLength(0); // senders cannot read them
    expect((await service.today('viewer')).people[0]).toMatchObject({ wishSent: true });

    // The birthday person reads exactly what each sender wrote, signed by them.
    const mine = await service.myCards('bday');
    expect(mine.cards[0]).toMatchObject({ cardStyle: 'mint', message: 'Cake is on you today!', seen: false });
    await service.markCardsSeen('bday', [mine.cards[0].id]);
    await service.markCardsSeen('viewer', [mine.cards[1].id]); // not theirs: ignored
    expect((await service.myCards('bday')).cards.map((card) => card.seen)).toEqual([true, false]);
  });

  it('keeps wish cards for their day only and deletes them the next day', async () => {
    const { service, prisma } = setup([{ id: 'bday', name: 'Birthday Person', dateOfBirth: '1999-12-11' }]);
    await service.sendWish('viewer', 'bday', 'BIRTHDAY', { message: 'Today only' });
    prisma.celebrationWish.rows.push({ id: 'old', kind: 'BIRTHDAY', businessDate: day('2026-12-10'), celebrantId: 'bday', senderId: 'x', cardStyle: 'beige', message: 'Yesterday', seenAt: null, createdAt: new Date() });

    await expect(service.deleteOldCards()).resolves.toEqual({ deleted: 1 });
    expect(prisma.celebrationWish.rows.map((row: any) => row.message)).toEqual(['Today only']);
    expect((await service.myCards('bday')).cards.map((card) => card.message)).toEqual(['Today only']);
  });

  it('work anniversary cards follow the same rules: exact words, private, one per sender, deleted next day', async () => {
    const { service, sent, prisma } = setup([{ id: 'joiner', name: 'Joiner Person', joiningDate: '2023-12-11' }]);
    await service.sendWish('viewer', 'joiner', 'WORK_ANNIVERSARY', { cardStyle: 'lilac', message: 'Three years of brilliance!' });
    expect(sent.at(-1)).toMatchObject({ userId: 'joiner', data: { title: 'Viewer Person sent you a work anniversary card', link: '/dashboard?celebration-cards=open' } });
    await expect(service.sendWish('viewer', 'joiner', 'WORK_ANNIVERSARY', {})).rejects.toThrow('already sent');
    await service.sendWish('other', 'joiner', 'WORK_ANNIVERSARY', {});

    const cards = (await service.myCards('joiner')).cards;
    expect(cards.map((card) => [card.kind, card.cardStyle, card.message])).toEqual([
      ['WORK_ANNIVERSARY', 'lilac', 'Three years of brilliance!'],
      ['WORK_ANNIVERSARY', 'beige', 'Thank you for everything you bring to the team!'],
    ]);
    expect((await service.myCards('viewer')).cards).toHaveLength(0);

    prisma.celebrationWish.rows.forEach((row: any) => { row.businessDate = day('2026-12-10'); });
    await expect(service.deleteOldCards()).resolves.toEqual({ deleted: 2 });
  });

  it('still shows the birthday pop-up when the wish cards table is missing', async () => {
    const { service, prisma } = setup([{ id: 'bday', name: 'Birthday Person', dateOfBirth: '1999-12-11' }]);
    prisma.celebrationWish.findMany.mockRejectedValueOnce(new Error('The table celebration_wishes does not exist'));
    const result = await service.today('viewer');
    expect(result.people).toHaveLength(1);
    expect(result.people[0]).toMatchObject({ id: 'bday', wishSent: false });
  });
});
