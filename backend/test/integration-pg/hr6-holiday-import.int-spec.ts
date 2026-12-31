/**
 * Import holidays, on real PostgreSQL: reading writes nothing, the calendar that
 * attendance resolves gets the holidays, a difference waits for a choice, and an
 * import can be undone. Invented dates and names.
 */
import { buildHarness, Harness, Seed, seedCompany } from './harness';
import { TVAService } from '../../src/common/services/tva.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { BusinessCalendarService } from '../../src/modules/platform/attendance/calendar/business-calendar.service';
import { BusinessCalendarController } from '../../src/modules/platform/attendance/calendar/business-calendar.controller';
import { HolidayImportService } from '../../src/modules/platform/attendance/calendar/holidays/holiday-import.service';

const csv = (...rows: string[]) => ({ buffer: Buffer.from(`Sr. No.,Date,Day,Occasion,Status\n${rows.join('\n')}\n`), fileName: 'holidays.csv' });
const at = (d: string) => new Date(`${d}T00:00:00.000Z`);

describe('Import holidays (PostgreSQL)', () => {
  let h: Harness;
  let seed: Seed;
  let admin: any;
  let service: HolidayImportService;
  let days: BusinessCalendarService;
  let list: BusinessCalendarController;
  let year: number;

  beforeAll(async () => {
    h = await buildHarness();
    const tva = h.moduleRef.get(TVAService, { strict: false });
    service = new HolidayImportService(h.prisma, tva, h.moduleRef.get(AccessPolicyService, { strict: false }));
    days = new BusinessCalendarService(h.prisma, tva);
    list = new BusinessCalendarController(h.prisma, tva);
    year = Number(tva.companyToday().slice(0, 4)) + 1;
  });
  afterAll(async () => h?.close());

  beforeEach(async () => {
    seed = await seedCompany(h.prisma);
    admin = seed.actors.admin;
    await h.prisma.operationalEvent.deleteMany({ where: { entityType: 'HolidayImport' } });
    await h.prisma.holiday.deleteMany();
  });

  const stored = async () => (await h.prisma.holiday.findMany({ orderBy: { date: 'asc' } })).map((x) => [x.date.toISOString().slice(0, 10), x.name, x.isOptional]);
  const add = (date: string, name: string) => h.prisma.holiday.create({ data: { calendarId: seed.holidayCalendarId, date: at(date), name } });
  const states = (r: any) => r.lines.map((l: any) => l.state);

  it('reads without saving; import saves the good rows, and attendance knows them', async () => {
    const sheet = csv(`1,${year}-02-10,,Test Day,Holiday`, `2,${year}-02-11,,Choice Day,Optional Holiday`, `3,,,No Date Day,Holiday`, `4,${year}-02-12,,Half Test,Half day`, `5,${year}-02-10,,Another,Holiday`);
    const r = await service.read(admin, sheet);
    expect(states(r)).toEqual(['NEW', 'NEW', 'PROBLEM', 'PROBLEM', 'PROBLEM']);
    expect(r).not.toHaveProperty('versionOn');
    expect(await stored()).toEqual([]);
    expect((await service.apply(admin, sheet)).saved).toBe(2);
    expect(await stored()).toEqual([[`${year}-02-10`, 'Test Day', false], [`${year}-02-11`, 'Choice Day', true]]);
    const sources = { holidayCalendarId: seed.holidayCalendarId };
    expect(await days.resolveBusinessDay(`${year}-02-10`, sources)).toMatchObject({ expectedCompanyWorkingDay: false, holiday: { name: 'Test Day' } });
    expect((await days.resolveBusinessDay(`${year}-02-11`, sources)).holiday).toMatchObject({ isHoliday: true, optional: true });
    // The same file again has nothing to do.
    expect(await service.apply(admin, sheet)).toMatchObject({ importId: null, saved: 0, counts: { same: 2 } });
  });

  it('another name or a moved date waits for a choice, and undo puts everything back', async () => {
    await add(`${year}-02-10`, 'Test Day');
    await add(`${year}-10-03`, 'Garden Day');
    await add(`${year}-12-01`, 'Only In Apex');
    const sheet = csv(`1,${year}-02-10,,Test Day (New Name),Holiday`, `2,${year}-10-02,,Garden Day,Holiday`, `3,${year}-11-05,,Extra Day,Holiday`);
    const before = await stored();
    const r = await service.read(admin, sheet);
    expect(states(r)).toEqual(['DIFFERENT', 'DIFFERENT', 'NEW']);
    expect(r.onlyInApex.map((x) => x.name)).toEqual(['Only In Apex']);
    await expect(service.apply(admin, sheet)).rejects.toThrow(/Choose the correct holiday/);
    const setup = JSON.stringify({ sides: { [r.lines[0].id]: 'SYSTEM', [r.lines[1].id]: 'SHEET' } });
    const done = await service.apply(admin, { ...sheet, setup });
    expect(await stored()).toEqual([[`${year}-02-10`, 'Test Day', false], [`${year}-10-02`, 'Garden Day', false], [`${year}-11-05`, 'Extra Day', false], [`${year}-12-01`, 'Only In Apex', false]]);

    expect((await service.imports(admin)).imports[0]).toMatchObject({ id: done.importId, added: 1, changed: 1, undone: null });
    expect(await service.undo(admin, done.importId!)).toEqual({ restored: 2, kept: 0 });
    expect(await stored()).toEqual(before);
    await expect(service.undo(admin, done.importId!)).rejects.toThrow(/already undone/);
    expect((await service.imports(admin)).imports[0].undone).not.toBeNull();
  });

  it('undo leaves a holiday that was changed again', async () => {
    const done = await service.apply(admin, csv(`1,${year}-02-10,,Test Day,Holiday`, `2,${year}-02-11,,Other Day,Holiday`));
    await h.prisma.holiday.updateMany({ where: { name: 'Other Day' }, data: { name: 'Renamed' } });
    expect(await service.undo(admin, done.importId!)).toEqual({ restored: 1, kept: 1 });
    expect((await stored()).map((x) => x[1])).toEqual(['Renamed']);
  });

  it('a weekday that does not match the date is imported only when Admin says the date is right', async () => {
    const real = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' }).format(at(`${year}-02-10`));
    const sheet = csv(`1,${year}-02-10,${real === 'Monday' ? 'Tuesday' : 'Monday'},Test Day,Holiday`);
    const r = await service.read(admin, sheet);
    expect(r.lines[0]).toMatchObject({ state: 'PROBLEM', canConfirmDate: true });
    expect(r.lines[0].problem).toContain(real);
    expect((await service.apply(admin, { ...sheet, setup: { dateIsRight: [r.lines[0].id] } })).saved).toBe(1);
  });

  it('a later year without a calendar of its own shows its imported holidays, and this year does not', async () => {
    const start = year + 1;
    await service.apply(admin, csv(`1,${start}-06-15,,Later Day,Holiday`));
    expect(await list.holidays(admin, `${start}-${start + 1}`)).toMatchObject({ total: 1, holidays: [{ name: 'Later Day' }] });
    expect((await list.holidays(admin, `${start + 1}-${start + 2}`)).calendarName).toBeNull();
    expect((await list.holidays(admin)).holidays).toEqual([]);
  });

  it('only an Admin or Super Admin', async () => {
    for (const who of [seed.actors.hr, { id: seed.employees.A.id, role: 'EMPLOYEE' }]) {
      await expect(service.read(who, csv(`1,${year}-02-10,,Test Day,Holiday`))).rejects.toThrow(/Admin or Super Admin/);
      await expect(service.imports(who)).rejects.toThrow(/Admin or Super Admin/);
    }
  });
});
