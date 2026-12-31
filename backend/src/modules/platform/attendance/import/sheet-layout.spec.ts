import {
  dayDoubt,
  dayOfHeading,
  daysToDecide,
  guessCode,
  guessField,
  parseSetup,
  peopleIn,
  readShape,
  sheetRows,
  toIsoDate,
  toTimeCell,
  type SheetSetup,
} from './sheet-layout';
import { normalizeRow } from './import-normalize';

describe('sheet-layout: reading HR attendance sheets', () => {
  it('guesses columns from many heading spellings', () => {
    expect(guessField('Emp Code')).toBe('employeeId');
    expect(guessField('Employee Name')).toBe('employeeName');
    expect(guessField('In Time')).toBe('punchIn');
    expect(guessField('Out-Time (HH:MM)')).toBe('punchOut');
    expect(guessField('Remarks')).toBe('reason');
    expect(guessField('Department')).toBeNull();
  });

  it('guesses code meanings, and keeps anything unknown', () => {
    expect(guessCode('P')).toBe('PRESENT');
    expect(guessCode('a')).toBe('ABSENT');
    expect(guessCode('HD')).toBe('HALF_DAY');
    expect(guessCode('CL')).toBe('LEAVE');
    expect(guessCode('LOP')).toBe('LWP');
    expect(guessCode('WO')).toBe('DAY_OFF');
    expect(guessCode('H')).toBe('DAY_OFF');
    expect(guessCode('TRNG')).toBe('KEEP');
  });

  it('reads dates day-first, and times with AM/PM or dots', () => {
    expect(toIsoDate('03/11/2026', 'DMY')).toBe('2026-11-03');
    expect(toIsoDate('03/11/2026', 'MDY')).toBe('2026-03-11');
    expect(toIsoDate('3-Nov-2026', 'DMY')).toBe('2026-11-03');
    expect(toIsoDate('31/02/2026', 'DMY')).toBeNull();
    expect(toTimeCell('9:30 AM')).toBe('09:30');
    expect(toTimeCell('6:05 pm')).toBe('18:05');
    expect(toTimeCell('09.30')).toBe('09:30');
    expect(dayOfHeading('01')).toBe(1);
    expect(dayOfHeading('Mon 3')).toBe(3);
    expect(dayOfHeading('Total days present')).toBeNull();
  });

  it('reads real Excel times by their clock, so punch out is not lost', () => {
    expect(toTimeCell(new Date('1899-12-30T18:40:00.000Z'))).toBe('18:40');
    expect(toTimeCell(new Date('1899-12-30T09:29:59.999Z'))).toBe('09:30');
    expect(toTimeCell(9.5 / 24)).toBe('09:30');
    const grid = [
      ['Employee ID', 'Date', 'Status', 'Punch In', 'Punch Out'],
      ['E001', '2026-04-01', 'Present', new Date('1899-12-30T09:30:00.000Z'), new Date('1899-12-30T18:40:00.000Z')],
      ['E001', '2026-04-02', 'Present', 9.5 / 24, 18.5 / 24],
    ];
    const setup: SheetSetup = {
      sheet: 'S', headerRow: 0, layout: 'DAILY', dateOrder: 'DMY', codes: {},
      columns: { 0: 'employeeId', 1: 'date', 2: 'status', 3: 'punchIn', 4: 'punchOut' },
    };
    const rows = sheetRows(grid as any, setup, 'april.xlsx', () => 'u1');
    expect(rows.map((r) => [r.rawPunchIn, r.rawPunchOut, r.punchInCell, r.punchOutCell])).toEqual([
      ['09:30', '18:40', '09:30', '18:40'],
      ['09:30', '18:30', '09:30', '18:30'],
    ]);
  });

  describe('a month grid', () => {
    const grid = [
      ['Attendance November 2026'],
      [],
      ['Emp Code', 'Name', 'Department', ...Array.from({ length: 30 }, (_, i) => String(i + 1)), 'Total'],
      ['E001', 'Asha Rao', 'Sales', 'P', 'P', 'WO', 'CL', 'HD', 'TRNG', ...Array(24).fill(''), '4'],
      ['E002', 'Ravi K', 'Ops', 'A', ...Array(29).fill(''), '0'],
      ['', '', 'Grand total', ...Array(30).fill(''), '4'],
    ];

    it('finds the heading row, the layout, the month and every code', () => {
      const shape = readShape(grid as any, 'att.xlsx', '2026-12-09');
      expect(shape.headerRow).toBe(2);
      expect(shape.layout).toBe('GRID');
      expect(shape.month).toBe('2026-11');
      const field = (h: string) => shape.columns.find((c) => c.header === h)?.field;
      expect(field('Emp Code')).toBe('employeeId');
      expect(field('Name')).toBe('employeeName');
      expect(field('Department')).toBe('extra');
      expect(field('Total')).toBe('extra');
      expect(shape.codes.map((c) => c.code).sort()).toEqual(['A', 'CL', 'HD', 'P', 'TRNG', 'WO']);
    });

    it('turns every marked day into a row, and keeps what cannot be applied', () => {
      const setup: SheetSetup = {
        sheet: 'Sheet1', headerRow: 2, layout: 'GRID', month: '2026-11', dateOrder: 'DMY',
        columns: { '0': 'employeeId', '1': 'employeeName', '2': 'extra', '33': 'extra' },
        codes: {},
      };
      const rows = sheetRows(grid as any, setup, 'att.xlsx', (p) => (p?.sheetId === 'E001' ? 'u1' : p?.sheetId === 'E002' ? 'u2' : null));
      const applied = rows.filter((r) => !r.kept);
      const kept = rows.filter((r) => r.kept);
      expect(applied.map((r) => [r.rawDate, r.rawStatus])).toEqual([
        ['2026-11-01', 'PRESENT'], ['2026-11-02', 'PRESENT'], ['2026-11-04', 'LEAVE'], ['2026-11-05', 'HALF_DAY'], ['2026-11-01', 'ABSENT'],
      ]);
      expect(applied.find((r) => r.rawStatus === 'LEAVE')?.rawLeaveType).toBe('CASUAL');
      expect(kept.map((r) => r.kept).sort()).toEqual(['KEPT_CODE_NOT_IN_APEX', 'KEPT_DAY_OFF', 'KEPT_NOT_A_DAY']);
      // Extra columns travel with every row.
      expect(applied[0].source.cells.Department).toBe('Sales');
      expect(applied[0].source.cells.Total).toBe('4');
      // Unique row numbers.
      expect(new Set(rows.map((r) => r.rowNumber)).size).toBe(rows.length);
    });
  });

  describe('one row per day', () => {
    const grid = [
      ['Employee Name', 'Date', 'In', 'Out', 'Status', 'Shift'],
      ['Asha Rao', '03/11/2026', '9:30 AM', '6:15 PM', '', 'General'],
      ['Asha Rao', '04/11/2026', '', '', 'WFH', 'General'],
      ['Asha Rao', '05/11/2026', '', '', 'Comp work', 'General'],
      ['Asha Rao', '06/11/2026', '', '', '', 'General'],
      ['Note: biometric down on 7th'],
    ];

    it('reads it, matches by name, and keeps notes and unknown codes', () => {
      const shape = readShape(grid as any, 'nov.xlsx', '2026-12-09');
      expect(shape.layout).toBe('DAILY');
      const columns = Object.fromEntries(shape.columns.map((c) => [String(c.index), c.field]));
      const setup: SheetSetup = { sheet: 'S', headerRow: 0, layout: 'DAILY', dateOrder: 'DMY', columns, codes: {} };
      expect(peopleIn(grid as any, setup).map((p) => p.key)).toEqual(['name:asha rao']);
      const rows = sheetRows(grid as any, setup, 'nov.xlsx', (p) => (p?.sheetName === 'Asha Rao' ? 'u1' : null));
      expect(rows[0]).toMatchObject({ rawDate: '2026-11-03', rawStatus: 'PRESENT', rawPunchIn: '09:30', rawPunchOut: '18:15', resolvedUserId: 'u1' });
      expect(rows[1]).toMatchObject({ rawStatus: 'PRESENT' });
      expect(rows[2].kept).toBe('KEPT_CODE_NOT_IN_APEX');
      expect(rows[2].keptValue).toBe('Comp work');
      expect(rows[3].kept).toBe('KEPT_NO_STATUS');
      // The note row has a "name" but no date and no status: kept, not lost.
      expect(rows[4].kept).toBeDefined();
      expect(rows).toHaveLength(5);
    });

    it('joins a day split over two lines, and never refuses a short note or a single punch', () => {
      const split = [
        ['Employee Name', 'Date', 'Status', 'Notes', 'Punch in time', 'Punch out time'],
        ['Asha Rao', '05-Jun-2026', 'Present', '9.39', '09:41 AM', null],
        ['Asha Rao', '05-Jun-2026', 'Present', '9.39', '09:41 AM', '06:29 PM'],
        ['Asha Rao', '06-Jun-2026', 'Present', null, '09:47 AM', '09:47 AM'],
        ['Asha Rao', '06-Jun-2026', 'Present', null, '09:47 AM', '06:59 PM'],
        ['Asha Rao', '08-Jun-2026', 'Present', null, '06:33 PM', '06:33 PM'],
        ['Asha Rao', '09-Jun-2026', 'Present', null, '09:30 AM', '06:30 PM'],
        ['Ravi Jain', '09-Jun-2026', 'Present', null, '09:35 AM', '06:40 PM'],
        ['Asha Rao', '09-Jun-2026', 'Present', null, '09:50 AM', '06:30 PM'],
      ];
      const shape = readShape(split as any, 'june.xlsx', '2026-12-09');
      const columns = Object.fromEntries(shape.columns.map((c) => [String(c.index), c.field]));
      const rows = sheetRows(split as any, { sheet: 'S', headerRow: 0, layout: 'DAILY', dateOrder: 'DMY', columns, codes: {} }, 'june.xlsx', () => 'u1');
      expect(rows.filter((r) => !r.kept).map((r) => [r.rawEmployeeName, r.rawDate, r.rawPunchIn, r.rawPunchOut, r.rawReason])).toEqual([
        ['Asha Rao', '2026-06-05', '09:41', '18:29', '9.39 (note in june.xlsx)'],
        ['Asha Rao', '2026-06-06', '09:47', '18:59', 'Imported from june.xlsx'],
        ['Asha Rao', '2026-06-08', '18:33', '', 'Imported from june.xlsx'],
        ['Asha Rao', '2026-06-09', '09:30', '18:30', 'Imported from june.xlsx'],
        ['Ravi Jain', '2026-06-09', '09:35', '18:40', 'Imported from june.xlsx'],
        // Not directly below its own day: still two rows for one day, for HR to settle.
        ['Asha Rao', '2026-06-09', '09:50', '18:30', 'Imported from june.xlsx'],
      ]);
      expect(rows.filter((r) => r.kept).map((r) => r.kept)).toEqual(['KEPT_SECOND_PUNCH', 'KEPT_SECOND_PUNCH']);
    });

    it('identifies the person by HR’s pick, and lets a half day skip the session', () => {
      const employee = { id: 'u1', employeeId: 'E001', name: 'Asha Rao', joiningDate: null, lastWorkingDate: null };
      const row: any = {
        rowNumber: 2, rawEmployeeId: '', rawEmployeeName: 'Asha Rao', rawDate: '2026-11-03', rawStatus: 'HALF_DAY',
        rawPunchIn: '', rawPunchOut: '', rawHalfDay: '', rawLeaveType: '', rawReason: 'Imported from nov.xlsx',
        dateCell: '2026-11-03', resolvedUserId: 'u1',
      };
      const context: any = {
        mode: 'HISTORICAL_MIGRATION',
        employeesByEmployeeId: new Map(),
        employeesByUserId: new Map([['u1', employee]]),
        halfDaySessionOptional: true,
        companyToday: '2026-12-09',
        toCompanyInstant: (d: string, t: string) => new Date(`${d}T${t}:00+05:30`),
      };
      const ok = normalizeRow(row, context);
      expect(ok.problems).toEqual([]);
      expect(ok.proposal?.userId).toBe('u1');

      const unmatched = normalizeRow({ ...row, resolvedUserId: null }, context);
      expect(unmatched.problems.map((p) => p.code)).toContain('EMPLOYEE_UNKNOWN');
    });
  });

  it('checks the setup the window sends', () => {
    expect(() => parseSetup('{"columns":{"0":"employeeId","1":"employeeId"}}', true)).toThrow(/same thing/);
    expect(() => parseSetup({ sheet: 'S', headerRow: 0, layout: 'GRID', dateOrder: 'DMY', columns: { '0': 'employeeId' }, codes: {} }, false)).toThrow(/month/);
    expect(parseSetup({ codes: { ' cl ': 'LEAVE' } }, true).codes).toEqual({ CL: 'LEAVE' });
  });
});

describe('sheet-layout: days HR is asked about', () => {
  // Synthetic people and notes only.
  const grid = [
    ['Employee Name', 'Date', 'Status', 'Punch In', 'Punch Out', 'Reason/Note'],
    ['Test One', '2026-07-06', 'Absent', '', '', 'Work from home'],
    ['Test One', '2026-07-07', 'Absent', '', '', ''],
    ['Test One', '2026-07-08', 'Absent', '', '', 'Informed, sick'],
    ['Test One', '2026-07-11', 'Holiday', '10:00 AM', '06:00 PM', ''],
    ['Test One', '2026-07-12', 'Holiday', '', '', ''],
    ['Test One', '2026-07-13', 'Leave', '', '', 'Family function'],
    ['Test One', '2026-07-14', 'Present', '09:30 AM', '06:40 PM', 'Work from home'],
  ];
  const setup: SheetSetup = {
    sheet: 'S', headerRow: 0, layout: 'DAILY', dateOrder: 'DMY', codes: {},
    columns: { 0: 'employeeName', 1: 'date', 2: 'status', 3: 'punchIn', 4: 'punchOut', 5: 'reason' },
  };
  const rowsOf = (days?: SheetSetup['days']) => new Map(sheetRows(grid, { ...setup, days }, 's.xlsx', () => 'u1').map((r) => [r.rowNumber, r]));

  it('lists Absent with a note and a day off with punches, and nothing else', () => {
    expect(daysToDecide(grid, setup, 's.xlsx')).toEqual([
      { row: 2, person: 'Test One', date: '2026-07-06', sheetStatus: 'Absent', note: 'Work from home', punches: '', why: 'NOTE' },
      { row: 4, person: 'Test One', date: '2026-07-08', sheetStatus: 'Absent', note: 'Informed, sick', punches: '', why: 'NOTE' },
      { row: 5, person: 'Test One', date: '2026-07-11', sheetStatus: 'Holiday', note: '', punches: '10:00 to 18:00', why: 'PUNCHES' },
    ]);
    expect(dayDoubt('LEAVE', 'Work from home', false)).toBe('NOTE');
    expect(dayDoubt('LEAVE', 'Family function', false)).toBeNull();
    expect(dayDoubt('ABSENT', 'Absent', false)).toBeNull();
  });

  it('changes nothing by itself', () => {
    const rows = rowsOf();
    expect(rows.get(2)!.rawStatus).toBe('ABSENT');
    expect(rows.get(5)!.kept).toBe('KEPT_DAY_OFF');
  });

  it("uses HR's choice and keeps what the sheet said", () => {
    const rows = rowsOf({ 2: 'PRESENT', 4: 'LEAVE:COMP_OFF', 5: 'PRESENT' });
    expect(rows.get(2)).toMatchObject({ rawStatus: 'PRESENT', rawReason: 'Work from home', source: { decision: { sheetStatus: 'Absent', choice: 'PRESENT' } } });
    expect(rows.get(4)).toMatchObject({ rawStatus: 'LEAVE', rawLeaveType: 'COMP_OFF' });
    expect(rows.get(5)).toMatchObject({ rawStatus: 'PRESENT', rawPunchIn: '10:00', rawPunchOut: '18:00' });
    expect(rows.get(5)!.kept).toBeUndefined();
  });

  it('ignores a choice for a day that is not in doubt, and refuses an unknown one', () => {
    expect(rowsOf({ 3: 'PRESENT' }).get(3)!.rawStatus).toBe('ABSENT');
    expect(rowsOf({ 8: 'ABSENT' }).get(8)!.rawStatus).toBe('PRESENT');
    expect(parseSetup({ days: { 2: 'PRESENT' } }, true).days).toEqual({ 2: 'PRESENT' });
    expect(() => parseSetup({ days: { 2: 'HOLIDAY' } }, true)).toThrow(/not valid/);
  });
});
