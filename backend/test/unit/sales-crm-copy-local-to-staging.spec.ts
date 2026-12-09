import {
  assertCopyTargets, COPY_MODELS, COPY_REMOTE_WRITE_APPROVAL_VARIABLE, mapRow, parseCopyArgs, planModel,
} from '../../scripts/sales-crm-copy-local-to-staging';

const LOCAL = 'postgresql://u:p@127.0.0.1:5433/apex_os_render_clone_20260928';
const STAGING = 'postgresql://u:p@dpg-db2v0som7kps73ceebd0-a.oregon-postgres.render.com/apex_db_dugl_ngz6';
const PRODUCTION = 'postgresql://u:p@dpg-d8259omk1jcs73e37fbg-a.oregon-postgres.render.com/apex_db_dugl';
const approve = (url: string) => ({ [COPY_REMOTE_WRITE_APPROVAL_VARIABLE]: `approved-write:${new URL(url).hostname}` });

describe('Sales CRM local-to-staging copy (2026-12-02)', () => {
  it('is a dry run unless --apply, and never applies and rolls back together', () => {
    expect(parseCopyArgs([])).toEqual({ apply: false, rollback: false });
    expect(parseCopyArgs(['--apply', '--reassign-unmapped-to', 'Guru@Example.com'])).toEqual({ apply: true, rollback: false, reassignUnmappedTo: 'guru@example.com' });
    expect(() => parseCopyArgs(['--apply', '--rollback'])).toThrow('cannot be combined');
    expect(() => parseCopyArgs(['--force'])).toThrow('Unknown argument');
  });

  it('reads only a local source and writes only to a named non-production target', () => {
    expect(() => assertCopyTargets(LOCAL, PRODUCTION, approve(PRODUCTION))).toThrow('production');
    expect(() => assertCopyTargets(LOCAL, STAGING, {})).toThrow(COPY_REMOTE_WRITE_APPROVAL_VARIABLE);
    expect(() => assertCopyTargets(LOCAL, STAGING, { [COPY_REMOTE_WRITE_APPROVAL_VARIABLE]: 'approved-write:another-host' })).toThrow();
    expect(() => assertCopyTargets(STAGING, LOCAL, {})).toThrow('source must be the local database');
    expect(() => assertCopyTargets(LOCAL, LOCAL, {})).toThrow('same database');
    expect(assertCopyTargets(LOCAL, STAGING, approve(STAGING))).toEqual({ target: new URL(STAGING).hostname, local: false });
    expect(assertCopyTargets(LOCAL, 'postgresql://r@127.0.0.1:55433/apex_copy_rehearsal', {})).toMatchObject({ local: true });
  });

  it('works out every copied model from the schema, remapping people, departments and teams', () => {
    for (const model of COPY_MODELS) expect(() => planModel(model)).not.toThrow();
    const lead = Object.fromEntries(planModel('Lead').map((field) => [field.name, field.kind]));
    expect(lead).toMatchObject({ ownerId: 'user', createdById: 'user', departmentId: 'department', companyId: 'copied', migrationBatchId: 'copied', legacyOwnerId: 'plain' });
    const activity = Object.fromEntries(planModel('LeadActivity').map((field) => [field.name, field.kind]));
    expect(activity).toMatchObject({ actorDepartmentId: 'department', actorTeamId: 'team', createdById: 'user' });
    const followUp = Object.fromEntries(planModel('FollowUp').map((field) => [field.name, field.kind]));
    expect(followUp.voiceNoteFileId).toBe('clear');
  });

  it('maps ids by the given maps, clears links to records it does not copy, and refuses a required person with no match', () => {
    const plan = [
      { name: 'id', kind: 'plain' as const, required: true }, { name: 'ownerId', kind: 'user' as const, required: false },
      { name: 'departmentId', kind: 'department' as const, required: false }, { name: 'fileId', kind: 'clear' as const, required: false },
    ];
    const maps = { users: new Map([['local-u', 'staging-u']]), departments: new Map([['local-d', 'staging-d']]), teams: new Map() };
    expect(mapRow({ id: 'x', ownerId: 'local-u', departmentId: 'local-d', fileId: 'f' }, plan, maps)).toEqual({ id: 'x', ownerId: 'staging-u', departmentId: 'staging-d', fileId: null });
    expect(mapRow({ id: 'x', ownerId: 'nobody', departmentId: null, fileId: null }, plan, maps)).toMatchObject({ ownerId: null });
    expect(() => mapRow({ id: 'x', ownerId: 'nobody' }, [{ name: 'ownerId', kind: 'user', required: true }], maps)).toThrow('no match');
  });
});
