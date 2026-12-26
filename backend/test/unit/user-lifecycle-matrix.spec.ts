import { readFileSync } from 'fs';
import { join } from 'path';
import { createHash } from 'crypto';
import { canonical, dataFingerprint, Inventory } from '../../src/modules/core/users/lifecycle/dependency-inventory';
import { removeTemplateAssignee } from '../../src/modules/core/users/lifecycle/template-assignees';
import {
  FINGERPRINT_OPTIONAL_WHEN_EMPTY,
  HANDLERS,
  JSON_SCRUB_COLUMNS,
  NARRATIVE_TEXT_COLUMNS,
  NOT_USER_REFERENCES,
  handlerWhere,
  scrubJson,
  workbookSheets,
} from '../../src/modules/core/users/lifecycle/dependency-matrix';

// The dependency matrix must classify every place a person can be referenced.
// These tests parse schema.prisma, so a new User relation or user-like column
// fails here until someone decides what archive and deletion do with it.

const SCHEMA = readFileSync(join(__dirname, '../../prisma/schema.prisma'), 'utf8');

interface Column { model: string; field: string; type: string; userFk: boolean }

function columns(): Column[] {
  const out: Column[] = [];
  for (const [, model, body] of SCHEMA.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const fkFields = new Set<string>();
    for (const line of body.split('\n')) {
      const rel = line.match(/^\s+\w+\s+User\??\s+@relation\([^)]*fields:\s*\[([^\]]*)\]/);
      if (rel) rel[1].split(',').forEach((f) => fkFields.add(f.trim()));
    }
    for (const line of body.split('\n')) {
      const m = line.match(/^\s+(\w+)\s+(String\??|String\[\])\s/) ?? line.match(/^\s+(\w+)\s+(String\??|String\[\])$/);
      if (m) out.push({ model, field: m[1], type: m[2], userFk: fkFields.has(m[1]) });
    }
  }
  return out;
}

const USER_LIKE = /(user|actor|By$|ById$|manager|approver|owner|employee|assignee|reviewer|recipient|author|createdBy|updatedBy|teamLeadName|reportingManager|verifiedBy|lead$|LeadId|member)/i;

describe('lifecycle dependency matrix covers the schema', () => {
  const cols = columns();
  const handled = new Set(HANDLERS.map((h) => `${h.model}.${h.field}`));
  const excluded = new Set(Object.keys(NOT_USER_REFERENCES));

  it('classifies every foreign key to User', () => {
    const fks = cols.filter((c) => c.userFk).map((c) => `${c.model}.${c.field}`);
    expect(fks.length).toBeGreaterThanOrEqual(48);
    const missing = fks.filter((k) => !handled.has(k) && !excluded.has(k));
    expect(missing).toEqual([]);
  });

  it('classifies every user-like column without a foreign key', () => {
    const like = cols
      .filter((c) => !c.userFk && c.field !== 'id' && USER_LIKE.test(c.field))
      .map((c) => `${c.model}.${c.field}`);
    const missing = like.filter((k) => !handled.has(k) && !excluded.has(k));
    expect(missing).toEqual([]);
  });

  it('every handler names a real model and column', () => {
    const real = new Set(cols.map((c) => `${c.model}.${c.field}`));
    const bogus = HANDLERS.filter((h) => !real.has(`${h.model}.${h.field}`)).map((h) => h.key);
    expect(bogus).toEqual([]);
    for (const c of [...JSON_SCRUB_COLUMNS.map((j) => ({ model: j.model, field: j.column })), ...NARRATIVE_TEXT_COLUMNS]) {
      expect([c.model, c.field, new RegExp(`^model ${c.model} \\{[\\s\\S]*?^\\s+${c.field}\\s`, 'm').test(SCHEMA)]).toEqual([c.model, c.field, true]);
    }
  });

  it('has unique handler keys and a workbook sheet for every handler', () => {
    const keys = HANDLERS.map((h) => h.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(HANDLERS.every((h) => typeof h.sheet === 'string' && h.sheet.length > 0 && h.sheet.length <= 31)).toBe(true);
    expect(workbookSheets().length).toBeGreaterThan(20);
  });

  it('deletes append-only rows and session children before work sessions', () => {
    const at = (k: string) => HANDLERS.findIndex((h) => h.key === k);
    for (const k of ['AttendancePunchEvidence.userId', 'WorkdayNote.userId', 'BreakLog.userId', 'TicketTimeLog.userId', 'AttendanceEvent.userId', 'CompOffCredit.employeeId']) {
      expect([k, at(k) < at('WorkSession.userId')]).toEqual([k, true]);
    }
    expect(HANDLERS.filter((h) => h.appendOnly).map((h) => h.model).sort()).toEqual(['AttendancePunchEvidence', 'FnfAdjustment', 'FnfAdjustmentRequest', 'LeaveEvidence', 'LeaveEvidence', 'LifecycleRemediationAttempt', 'UnreportedAbsenceDecision', 'WorkdayNote']);
  });

  it('classifies business reporting lines separately from approval assignments', () => {
    const actionFor = (key: string) => HANDLERS.find((handler) => handler.key === key)?.action;

    expect(actionFor('OrganizationReportingLine.subjectUserId')).toBe('DEL');
    expect(actionFor('OrganizationReportingLine.supervisorId')).toBe('DEL');
  });

  describe('lifecycle foundation (Phase 1) handlers', () => {
    const at = (k: string) => {
      const i = HANDLERS.findIndex((h) => h.key === k);
      if (i < 0) throw new Error(`missing handler ${k}`);
      return i;
    };
    const ctx = { systemUserId: 's', operationId: 'op-running', now: new Date() };
    const u = { id: 'u1', email: 'a@x.test', employeeId: null };

    it('deletes F&F adjustments, then exit cases, then employment periods (FK order)', () => {
      expect(at('FnfAdjustment.subjectUserId')).toBeLessThan(at('ExitCase.userId'));
      expect(at('ExitCase.userId')).toBeLessThan(at('EmploymentPeriod.userId'));
    });

    it('keeps the running operation\'s attempts (subject cleared) and deletes the rest after earlier operations cascade', () => {
      const running = HANDLERS[at('LifecycleRemediationAttempt.subjectUserId[running]')];
      const rest = HANDLERS[at('LifecycleRemediationAttempt.subjectUserId')];
      expect(running.action).toBe('NULL');
      expect(rest.action).toBe('DEL');
      expect(at('UserLifecycleOperation.userId')).toBeLessThan(at('LifecycleRemediationAttempt.subjectUserId'));
      expect(at('LifecycleRemediationAttempt.subjectUserId[running]')).toBeLessThan(at('LifecycleRemediationAttempt.subjectUserId'));
      expect(handlerWhere(running, u, ctx)).toEqual({ subjectUserId: 'u1', lifecycleOperationId: 'op-running' });
      expect(handlerWhere(rest, u, ctx)).toEqual({ subjectUserId: 'u1', OR: [{ lifecycleOperationId: null }, { lifecycleOperationId: { not: 'op-running' } }] });
      // Inventory runs without an operation: the running rule selects nothing.
      expect(handlerWhere(running, u, { ...ctx, operationId: null })).toEqual({ id: { in: [] } });
    });

    it('never deletes routing snapshots: every reference is only cleared', () => {
      const routing = HANDLERS.filter((h) => h.model === 'RoutingSnapshot');
      expect(routing.map((h) => h.field).sort()).toEqual(['createdById', 'resolvedApproverId', 'subjectUserId']);
      expect(routing.every((h) => h.action === 'NULL')).toBe(true);
    });

    it('reassigns every legal-hold actor on other people\'s holds (the per-state CHECK forbids NULL actors)', () => {
      for (const field of ['requestedById', 'placedById', 'rejectedById', 'withdrawnById', 'releasedById']) {
        const h = HANDLERS[at(`UserLegalHold.${field}`)];
        expect([field, h.action]).toEqual([field, 'REASSIGN']);
        expect(handlerWhere(h, u, ctx)).toEqual({ [field]: 'u1', userId: { not: 'u1' } });
      }
    });

    it('reassigns required actors on append-only rows instead of clearing them', () => {
      for (const k of ['FnfAdjustment.approvedById', 'FnfAdjustment.recordedById', 'LifecycleRemediationAttempt.actorId', 'DepartmentTransfer.actorId']) {
        expect([k, HANDLERS[at(k)].action]).toEqual([k, 'REASSIGN']);
      }
    });

    it('archives exit and F&F records in full on their own sheet, outside the retention gate', () => {
      const fnf = HANDLERS.filter((h) => h.sheet === 'Exit and F&F');
      expect(fnf.length).toBeGreaterThanOrEqual(8);
      expect(fnf.every((h) => h.retention === undefined)).toBe(true);
    });

    it('keeps verified pre-Phase-1 snapshots valid: empty new handlers do not change the fingerprint', () => {
      const rows: Record<string, any[]> = {};
      for (const h of HANDLERS) rows[h.key] = [];
      rows['Notification.userId'] = [{ id: 'n1' }];
      rows['LeaveRequest.userId'] = [{ id: 'l1', userId: 'u1' }];
      const inv: Inventory = { subject: u, user: { id: 'u1' }, rows, screenshots: [], counts: {} };
      // The fingerprint exactly as it was computed before the Phase 1 handlers existed.
      const legacy = HANDLERS.filter((h) => !FINGERPRINT_OPTIONAL_WHEN_EMPTY.has(h.key)).map((h) => ({
        key: h.key,
        count: h.key === 'Notification.userId' ? 0 : rows[h.key].length,
        rows: h.key === 'Notification.userId' ? [] : rows[h.key],
      }));
      const expected = createHash('sha256').update(canonical({ user: inv.user, handlers: legacy, screenshots: [] })).digest('hex');
      expect(dataFingerprint(inv)).toBe(expected);
      // A row in a new table does count.
      expect(dataFingerprint({ ...inv, rows: { ...rows, 'ExitCase.userId': [{ id: 'x1' }] } })).not.toBe(expected);
    });

    it('remediation attempts appended after archiving do not make the snapshot stale', () => {
      const rows: Record<string, any[]> = {};
      for (const h of HANDLERS) rows[h.key] = [];
      const inv: Inventory = { subject: u, user: { id: 'u1' }, rows, screenshots: [], counts: {} };
      expect(dataFingerprint({ ...inv, rows: { ...rows, 'LifecycleRemediationAttempt.subjectUserId': [{ id: 'a1', code: 'X' }] } })).toBe(dataFingerprint(inv));
    });

    it('a hold requested or released after archiving does not make the snapshot stale', () => {
      const rows: Record<string, any[]> = {};
      for (const h of HANDLERS) rows[h.key] = [];
      const inv: Inventory = { subject: u, user: { id: 'u1' }, rows, screenshots: [], counts: {} };
      const before = dataFingerprint(inv);
      expect(dataFingerprint({ ...inv, rows: { ...rows, 'UserLegalHold.userId': [{ id: 'h1', status: 'REQUESTED' }] } })).toBe(before);
    });

    it('marks only Phase 1 handlers optional in the fingerprint', () => {
      const legacyKeys = ['UserLegalHold.placedById', 'UserLegalHold.releasedById', 'UserLegalHold.userId', 'LeaveRequest.userId'];
      for (const k of legacyKeys) expect([k, FINGERPRINT_OPTIONAL_WHEN_EMPTY.has(k)]).toEqual([k, false]);
      expect(FINGERPRINT_OPTIONAL_WHEN_EMPTY.has('RoutingSnapshot.subjectUserId')).toBe(true);
      expect(FINGERPRINT_OPTIONAL_WHEN_EMPTY.has('UserLegalHold.requestedById')).toBe(true);
    });
  });

  it('preserves organizer and attendee names in shared meeting history after account deletion', () => {
    const actionFor = (key: string) => HANDLERS.find((h) => h.key === key)?.action;

    expect(actionFor('MeetingParticipant.userId')).toBe('NULL');
    expect(actionFor('Meeting.organizerId')).toBe('REASSIGN');
    expect(actionFor('Meeting.counterpartyId')).toBe('REASSIGN');
    expect(NOT_USER_REFERENCES['Meeting.createdByRole']).toBeDefined();
    expect(SCHEMA).toMatch(/organizerNameSnapshot\s+String/);
    expect(SCHEMA).toMatch(/counterpartyNameSnapshot\s+String/);
    expect(SCHEMA).toMatch(/displayNameSnapshot\s+String/);
  });

  it('never reassigns to a real person and never scrubs by name', () => {
    expect(HANDLERS.filter((h) => h.action === 'NAME').every((h) => !!h.where)).toBe(true);
    for (const nameRule of HANDLERS.filter((h) => h.action === 'NAME')) {
      const where = JSON.stringify(nameRule.where!({ id: 'u1', email: 'a@x.test', employeeId: 'E1' }, { systemUserId: 's', operationId: null, now: new Date() }));
      expect(where).not.toMatch(/rawName/);
      expect(where).toMatch(/userId|rawEmployeeId|employeeId|actorId|importedById|closedById|createdById|savedById/);
    }
  });

  it('handler where clauses use the subject, and skip employee-code columns when there is no code', () => {
    const ctx = { systemUserId: 's', operationId: 'op', now: new Date() };
    const scrub = HANDLERS.find((h) => h.key === 'AttendanceImportRow.rawEmployeeId')!;
    expect(handlerWhere(scrub, { id: 'u1', email: 'a@x.test', employeeId: null }, ctx)).toEqual({ id: { in: [] } });
    const ops = HANDLERS.find((h) => h.key === 'UserLifecycleOperation.userId')!;
    expect(handlerWhere(ops, { id: 'u1', email: 'a@x.test', employeeId: null }, ctx)).toEqual({ userId: 'u1', id: { not: 'op' } });
  });
});

describe('quick ticket templates (PR #109, spec §8.2)', () => {
  const find = (key: string) => HANDLERS.find((h) => h.key === key);

  it('deletes the owner\'s templates and preference row, as bookkeeping, on their own workbook sheet', () => {
    for (const key of ['QuickTicketTemplate.ownerUserId', 'QuickTicketTemplatePreference.ownerUserId']) {
      const h = find(key);
      expect([key, h?.action, h?.history, h?.sheet]).toEqual([key, 'DEL', false, 'Ticket Templates']);
    }
  });

  it('classifies the assigneeIds array as service-managed cleanup, with a reason', () => {
    expect(NOT_USER_REFERENCES['QuickTicketTemplate.assigneeIds']).toMatch(/array cleanup/i);
  });

  it('the cleanup is one statement with the subject\'s id only', async () => {
    const calls: { sql: string; values: unknown[] }[] = [];
    const tx = { $executeRaw: async (q: TemplateStringsArray, ...values: unknown[]) => { calls.push({ sql: q.join('?'), values }); return 3; } };
    expect(await removeTemplateAssignee(tx, 'user-to-delete')).toBe(3);
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toBe('UPDATE "quick_ticket_templates" SET "assigneeIds" = array_remove("assigneeIds", ?) WHERE ? = ANY("assigneeIds")');
    expect(calls[0].values).toEqual(['user-to-delete', 'user-to-delete']);
  });

  it('keeps archives verified before templates existed valid: empty template handlers do not change the fingerprint', () => {
    const rows: Record<string, any[]> = {};
    for (const h of HANDLERS) rows[h.key] = [];
    rows['LeaveRequest.userId'] = [{ id: 'l1', userId: 'u1' }];
    const u = { id: 'u1', email: 'a@x.test', employeeId: null };
    const inv: Inventory = { subject: u, user: { id: 'u1' }, rows, screenshots: [], counts: {} };
    const before = HANDLERS.filter((h) => !FINGERPRINT_OPTIONAL_WHEN_EMPTY.has(h.key)).map((h) => ({
      key: h.key,
      count: ['UserLifecycleOperation.userId', 'ActivityLog.entityId[User]', 'Notification.userId', 'PushSubscription.userId'].includes(h.key) ? 0 : rows[h.key].length,
      rows: rows[h.key],
    }));
    expect(dataFingerprint(inv)).toBe(createHash('sha256').update(canonical({ user: inv.user, handlers: before, screenshots: [] })).digest('hex'));
    expect(dataFingerprint({ ...inv, rows: { ...rows, 'QuickTicketTemplate.ownerUserId': [{ id: 't1' }] } })).not.toBe(dataFingerprint(inv));
  });
});

describe('JSON identity scrub', () => {
  const alice = { id: 'cuid-alice-0001', email: 'Alice.Rix@Example.test', employeeId: 'EMP1001' };

  it('replaces exact id, email and employee code, and only counts mentions', () => {
    const r = scrubJson(
      { by: 'cuid-alice-0001', mail: 'alice.rix@example.test', code: 'emp1001', note: 'handed over by alice.rix@example.test', other: 'cuid-bob-0002' },
      alice,
    );
    expect(r.value).toEqual({ by: '[deleted-user]', mail: '[deleted-user]', code: '[deleted-user]', note: 'handed over by alice.rix@example.test', other: 'cuid-bob-0002' });
    expect(r.replaced).toBe(3);
    expect(r.residualMentions).toBe(1);
  });

  it('never touches another person with the same name', () => {
    const r = scrubJson({ targetName: 'Alice Rix', targetEmail: 'alice.rix2@example.test', targetId: 'cuid-alice-0002' }, alice);
    expect(r.value).toEqual({ targetName: 'Alice Rix', targetEmail: 'alice.rix2@example.test', targetId: 'cuid-alice-0002' });
    expect(r.replaced).toBe(0);
  });
});
