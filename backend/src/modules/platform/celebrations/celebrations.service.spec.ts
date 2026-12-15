import { CelebrationsService } from './celebrations.service';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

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
    },
    notification: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const tva = { companyBusinessDate: () => '2026-12-11' };
  const notifications = { sendNotification: jest.fn(async (userId: string, eventKey: string, data: any) => { sent.push({ userId, eventKey, data }); }) };
  const service = new CelebrationsService(prisma as any, tva as any, notifications as any);
  return { service, sent, prisma };
}

describe('CelebrationsService', () => {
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
    await expect(service.sendWish('viewer', 'joiner', 'WORK_ANNIVERSARY')).resolves.toEqual({ sent: true });
    expect(sent.at(-1)).toMatchObject({ userId: 'joiner', data: { title: 'A work anniversary wish from Viewer Person' } });
    await expect(service.sendWish('viewer', 'joiner', 'BIRTHDAY')).rejects.toThrow('does not have a birthday today');
    await expect(service.sendWish('joiner', 'joiner', 'WORK_ANNIVERSARY')).rejects.toThrow('does not need a wish');
  });
});
