/**
 * Unit tests — Bulk ticket creation (POST /tickets/bulk) + Excel import preview.
 *
 * Covers:
 *  - createBulk(): all-or-nothing transaction, row-level validation, sequential
 *    ticket IDs, max-row limit, empty input, department-access enforcement.
 *  - previewImport(): name/email → id resolution, IST wall-clock → UTC conversion
 *    (the +5:30 scheduling bug regression), per-row valid/error reporting.
 *
 * TicketsService is constructed directly with mocks (no TestingModule) so the
 * Prisma transaction and the TicketImportService parser can be precisely faked.
 */

import { BadRequestException } from '@nestjs/common';
import { TicketsService } from '../../src/modules/operations/tickets/tickets.service';
import { TicketImportService } from '../../src/modules/operations/tickets/ticket-import.service';

function makePrisma() {
  // tx.ticket.create pushes here; tx.$queryRaw derives the high-water mark from its
  // length so generated ids come out sequential (TKT-001, TKT-002, ...).
  const created: any[] = [];

  const tx: any = {
    $queryRaw: jest.fn(async () => [{ max: created.length }]),
    ticket: {
      create: jest.fn(async ({ data }: any) => {
        const t = { id: `db-${created.length + 1}`, ...data, assignedTo: data.assignedToId ? { id: data.assignedToId } : null };
        created.push(t);
        return t;
      }),
    },
    ticketAssignee: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    activityLog: { create: jest.fn().mockResolvedValue({}) },
  };

  const prisma: any = {
    _created: created,
    department: { findFirst: jest.fn(async () => ({ id: 'dept-1', name: 'Marketing' })) },
    user: {
      findFirst: jest.fn(async () => ({ id: 'user-1', name: 'Jane', email: 'jane@company.com', legalName: null })),
      findMany: jest.fn(async () => [{ id: 'user-1', name: 'Jane', email: 'jane@company.com' }]),
    },
    taskType: { findFirst: jest.fn(async () => ({ id: 'tt-1', name: 'Design' })) },
    taskSubtype: { findFirst: jest.fn(async () => null) },
    project: { findFirst: jest.fn(async () => null) },
    ticket: { create: jest.fn() },
    ticketAssignee: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    activityLog: { create: jest.fn().mockResolvedValue({}) },
    appSetting: { findUnique: jest.fn().mockResolvedValue(null) },
    $queryRaw: jest.fn().mockResolvedValue([{ max: 0 }]),
    $transaction: jest.fn(async (cb: any) => cb(tx)),
  };

  return { prisma, tx };
}

function makeService(prisma: any, ticketImport: any = {}, ticketAccess: any = {}) {
  return new TicketsService(
    prisma,
    { emitTicketCreated: jest.fn(), emitTicketStatusChanged: jest.fn() } as any, // gateway
    { sendNotification: jest.fn().mockResolvedValue(null) } as any, // notificationEventService
    { get: jest.fn() } as any, // configService
    { emit: jest.fn() } as any, // eventEmitter
    { log: jest.fn().mockReturnValue({ catch: jest.fn() }) } as any, // eventLogger
    { assertCanCreateInDepartment: jest.fn().mockResolvedValue(undefined), ...ticketAccess } as any, // ticketAccess
    { resolveTaskCreationApprover: jest.fn() } as any, // hierarchyApprovalService
    { decorateTicket: jest.fn((t: any) => Promise.resolve(t)) } as any, // ticketTiming
    { startReviewCycle: jest.fn(), endReviewCycle: jest.fn() } as any, // ticketLedger
    ticketImport, // ticketImport
    { assertActiveWorkdayLocked: jest.fn().mockResolvedValue({ sessionId: 'ws-1', status: 'WORKING' }) } as any, // activeWorkdayPolicy
    { now: () => new Date() } as any, // tva
  );
}

const manager = { id: 'creator-1', role: { name: 'MANAGER' } };

describe('TicketsService.createBulk — all-or-nothing bulk creation', () => {
  const validRow = (over: any = {}) => ({
    type: 'TASK',
    title: 'Bulk ticket',
    departmentId: 'dept-1',
    taskTypeId: 'tt-1',
    assignedToId: 'user-1',
    assigneeIds: ['user-1'],
    priority: 'HIGH',
    dueDate: '2026-06-26T12:30:00.000Z',
    ...over,
  });

  it('creates one ticket per row with sequential TKT ids', async () => {
    const { prisma, tx } = makePrisma();
    const service = makeService(prisma);

    const result = await service.createBulk([validRow(), validRow({ title: 'Second' })], 'creator-1', manager);

    expect(result).toHaveLength(2);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.ticket.create).toHaveBeenCalledTimes(2);
    const ids = tx.ticket.create.mock.calls.map((c: any) => c[0].data.ticketId);
    expect(ids).toEqual(['TKT-001', 'TKT-002']);
    // category defaulted to a valid enum even though rows never supplied one
    expect(tx.ticket.create.mock.calls[0][0].data.category).toBe('OPERATIONS');
  });

  it('creates ZERO tickets if any row is invalid (all-or-nothing) and returns row errors', async () => {
    const { prisma, tx } = makePrisma();
    const service = makeService(prisma);

    let err: any;
    try {
      await service.createBulk([validRow(), validRow({ title: '' })], 'creator-1', manager);
    } catch (e) {
      err = e;
    }

    expect(err).toBeInstanceOf(BadRequestException);
    const body = err.getResponse();
    expect(body.errors).toEqual([{ row: 2, error: expect.stringContaining('Title is required') }]);
    // The transaction must never start when validation fails.
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.ticket.create).not.toHaveBeenCalled();
  });

  it('rejects a row whose scheduled start is after the due date (no tickets created)', async () => {
    const { prisma, tx } = makePrisma();
    const service = makeService(prisma);

    let err: any;
    try {
      // due is 2026-06-26; start is the next day → invalid
      await service.createBulk([validRow({ scheduledStartAt: '2026-06-27T10:00:00.000Z' })], 'creator-1', manager);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse().errors[0].error).toMatch(/Start Date\/Time cannot be after Due Date\/Time/);
    expect(tx.ticket.create).not.toHaveBeenCalled();
  });

  it('accepts a row whose scheduled start is before the due date', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma);
    const result = await service.createBulk([validRow({ scheduledStartAt: '2026-06-25T09:00:00.000Z' })], 'creator-1', manager);
    expect(result).toHaveLength(1);
  });

  it('accepts Minutes of output per day only for Content Task tickets', async () => {
    const { prisma, tx } = makePrisma();
    prisma.department.findFirst.mockResolvedValue({ id: 'dept-1', name: 'Content Sales' });
    const service = makeService(prisma);
    await service.createBulk([validRow({ outputTargetMinutes: 75 })], 'creator-1', manager);
    expect(tx.ticket.create.mock.calls[0][0].data.outputTargetMinutes).toBe(75);
  });

  it('rejects Minutes of output per day for non-Content departments', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma);
    await expect(service.createBulk([validRow({ outputTargetMinutes: 75 })], 'creator-1', manager))
      .rejects.toThrow(/no tickets were created/i);
  });

  it('accepts QC Implement only for Task tickets in Content or Retail Business', async () => {
    const { prisma } = makePrisma();
    prisma.department.findFirst.mockResolvedValue({ id: 'dept-1', name: 'Retail Business' });
    prisma.taskType.findFirst.mockResolvedValue({ id: 'tt-qc', name: 'QC Implement', departmentId: 'dept-1', isGlobal: false });
    const service = makeService(prisma);
    await expect(service.createBulk([validRow({ taskTypeId: 'tt-qc' })], 'creator-1', manager)).resolves.toHaveLength(1);
    await expect(service.createBulk([validRow({ taskTypeId: 'tt-qc', type: 'HELP' })], 'creator-1', manager))
      .rejects.toThrow(/no tickets were created/i);
  });

  it('rejects an empty batch', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma);
    await expect(service.createBulk([], 'creator-1', manager)).rejects.toThrow(BadRequestException);
  });

  it('rejects a batch larger than the 100-row limit', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma);
    const rows = Array.from({ length: 101 }, () => validRow());
    await expect(service.createBulk(rows, 'creator-1', manager)).rejects.toThrow(/maximum|more than 100/i);
  });

  it('blocks creation in a department the creator cannot access (no tickets created)', async () => {
    const { prisma, tx } = makePrisma();
    const service = makeService(prisma, {}, {
      assertCanCreateInDepartment: jest.fn().mockRejectedValue(new Error('You do not have permission to create tickets in this department')),
    });

    let err: any;
    try {
      await service.createBulk([validRow()], 'creator-1', manager);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse().errors[0].error).toMatch(/permission to create tickets/i);
    expect(tx.ticket.create).not.toHaveBeenCalled();
  });
});

describe('TicketsService.previewImport — Excel row mapping + validation', () => {
  const baseRaw = (over: any = {}) => ({
    type: 'TASK',
    title: 'Create poster design',
    department: 'Marketing',
    taskType: 'Design',
    assigneeEmail: 'jane@company.com',
    priority: 'HIGH',
    dueDate: '2026-06-26',
    dueTime: '18:00',
    ...over,
  });

  const importWith = (rawRows: any[]) => ({
    parseUpload: jest.fn().mockResolvedValue({ rows: rawRows.map((raw, i) => ({ row: i + 1, raw })), issues: [] }),
  });

  it('resolves names + email to ids and marks a complete row valid', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma, importWith([baseRaw()]));

    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager);

    expect(out.totalRows).toBe(1);
    expect(out.validCount).toBe(1);
    expect(out.errorCount).toBe(0);
    const row = out.rows[0];
    expect(row.valid).toBe(true);
    expect(row.payload.departmentId).toBe('dept-1');
    expect(row.payload.taskTypeId).toBe('tt-1');
    expect(row.payload.assignedToId).toBe('user-1');
    expect(row.display.assignee).toBe('Jane (jane@company.com)');
  });

  it('combines Due Date + Due Time as IST wall-clock and converts to UTC (no +5:30 drift)', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma, importWith([baseRaw()]));

    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager);
    // 18:00 IST on 2026-06-26 == 12:30 UTC. Must NOT be stored as 18:00Z.
    expect(out.rows[0].payload.dueDate).toBe('2026-06-26T12:30:00.000Z');
  });

  it('converts Schedule Start wall-clock 14:15 IST to 08:45 UTC (scheduling bug regression)', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma, importWith([baseRaw({ scheduleStart: '2026-06-25T14:15', scheduleEnd: '2026-06-25T16:15' })]));

    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager);
    expect(out.rows[0].payload.scheduledStartAt).toBe('2026-06-25T08:45:00.000Z');
    expect(out.rows[0].payload.scheduledEndAt).toBe('2026-06-25T10:45:00.000Z');
  });

  it('sums Est Hours + Est Minutes into total minutes', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma, importWith([baseRaw({ estHours: '2', estMinutes: '30' })]));

    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager);
    expect(out.rows[0].payload.estimatedMinutes).toBe(150);
  });

  it('flags a row whose assignee email matches no active user', async () => {
    const { prisma } = makePrisma();
    prisma.user.findFirst.mockResolvedValue(null); // email resolves to nobody
    const service = makeService(prisma, importWith([baseRaw({ assigneeEmail: 'ghost@company.com' })]));

    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager);
    expect(out.rows[0].valid).toBe(false);
    expect(out.rows[0].error).toMatch(/No active user with email "ghost@company.com"/);
  });

  it('flags a row whose department name does not exist (single, precise message)', async () => {
    const { prisma } = makePrisma();
    prisma.department.findFirst.mockResolvedValue(null);
    const service = makeService(prisma, importWith([baseRaw({ department: 'Nope' })]));

    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager);
    expect(out.rows[0].valid).toBe(false);
    expect(out.rows[0].error).toContain('Department "Nope" not found');
    // generic "Department is required" should be suppressed in favor of the precise one
    expect(out.rows[0].error).not.toMatch(/Department is required/);
  });

  it('flags Schedule End that is not after Schedule Start', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma, importWith([baseRaw({ scheduleStart: '2026-06-25T16:00', scheduleEnd: '2026-06-25T15:00' })]));

    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager);
    expect(out.rows[0].valid).toBe(false);
    expect(out.rows[0].error).toMatch(/Scheduled End must be after Scheduled Start/);
  });

  it('the name double-checks the email: a different name is flagged, the same name passes', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma, importWith([baseRaw({ assigneeName: 'Ravi' }), baseRaw({ assigneeName: 'jane' })]));
    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager);
    expect(out.rows[0].error).toMatch(/belongs to Jane, not "Ravi"/);
    expect(out.rows[1].valid).toBe(true);
  });

  it('with no email, a name finds the person only when one active account has it', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma, importWith([baseRaw({ assigneeEmail: '', assigneeName: 'Jane' })]));
    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager);
    expect(out.rows[0].valid).toBe(true);
    expect(out.rows[0].payload.assignedToId).toBe('user-1');

    prisma.user.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    const twice = await makeService(prisma, importWith([baseRaw({ assigneeEmail: '', assigneeName: 'Jane' })])).previewImport(Buffer.from(''), 'creator-1', manager);
    expect(twice.rows[0].error).toMatch(/More than one person is called "Jane". Add their email./);
  });

  it('returns the doubts an AI listed, apart from the rows', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma, { parseUpload: jest.fn().mockResolvedValue({ rows: [{ row: 1, raw: baseRaw() }], issues: [{ sheet: 'Tasks', row: '9', problem: 'Total row' }] }) });
    const out = await service.previewImport(Buffer.from(''), 'creator-1', manager, 'ai.json');
    expect(out.issueCount).toBe(1);
    expect(out.issues[0]).toEqual({ sheet: 'Tasks', row: '9', problem: 'Total row' });
  });

  it('rejects a file with no data rows', async () => {
    const { prisma } = makePrisma();
    const service = makeService(prisma, importWith([]));
    await expect(service.previewImport(Buffer.from(''), 'creator-1', manager)).rejects.toThrow(/No ticket rows/i);
  });
});

describe('TicketImportService — templates in three formats and parsing', () => {
  const svc = new TicketImportService();

  it('generates the Excel template: headings only, plus an ISSUES sheet', async () => {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await svc.generateTemplate());
    expect(wb.worksheets.map((w: any) => w.name)).toEqual(['TICKETS', 'ISSUES']);
    expect(wb.worksheets[0].rowCount).toBe(1);
    await expect(svc.parseRows(await svc.generateTemplate())).resolves.toEqual([]);
  });

  it('a filled Excel template round-trips: dates stay the same day, blank rows are skipped, ISSUES are apart', async () => {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await svc.generateTemplate());
    const ws = wb.getWorksheet('TICKETS');
    ws.addRow(['TASK', 'Create poster design', '', 'Marketing', 'Design', '', 'Jane', 'jane@company.com', 'HIGH', new Date(Date.UTC(2026, 5, 26)), '18:00', 2, 30]);
    ws.addRow([]);
    wb.getWorksheet('ISSUES').addRow(['Tasks', '9', 'Total row']);
    const { rows, issues } = await svc.parseUpload(Buffer.from(await wb.xlsx.writeBuffer()), 'filled.xlsx');
    expect(rows).toHaveLength(1);
    expect(rows[0].raw).toMatchObject({ type: 'TASK', title: 'Create poster design', assigneeName: 'Jane', assigneeEmail: 'jane@company.com', priority: 'HIGH', dueTime: '18:00', estHours: '2' });
    expect(rows[0].raw.dueDate).toMatch(/^2026-06-26/);
    expect(issues).toEqual([{ sheet: 'Tasks', row: '9', problem: 'Total row' }]);
  });

  it('reads a JSON file from the template, with the source of each row', async () => {
    const body = { format: 'apex-ticket-import', version: 1, rows: [{ Type: 'TASK', Title: 'Fix login', 'Assigned To Email': 'jane@company.com', 'Due Date': '2026-06-26', 'Est Hours': 1, 'Source sheet': 'Tasks', 'Source row': '4' }], issues: [] };
    const { rows } = await svc.parseUpload(Buffer.from(JSON.stringify(body)), 'ai.json');
    expect(rows).toEqual([{ row: 1, raw: expect.objectContaining({ title: 'Fix login', estHours: '1', sourceSheet: 'Tasks', sourceRow: '4' }) }]);
  });

  it('reads a CSV file from the template; its ISSUES rows are not tickets', async () => {
    const csv = ['Sheet,Type,Title,Assigned To Email,Due Date,Source sheet,Source row,Problem', 'TICKETS,TASK,"Call, then email",jane@company.com,2026-06-26,Tasks,4,', 'ISSUES,,,,,Tasks,9,Total row'].join('\r\n');
    const { rows, issues } = await svc.parseUpload(Buffer.from(csv), 'ai.csv');
    expect(rows.map((r) => r.raw.title)).toEqual(['Call, then email']);
    expect(issues).toHaveLength(1);
  });

  it('refuses other file types', async () => {
    await expect(svc.parseUpload(Buffer.from('x'), 'a.pdf')).rejects.toThrow('Upload an Excel (.xlsx), CSV (.csv) or JSON (.json) file.');
  });
});
