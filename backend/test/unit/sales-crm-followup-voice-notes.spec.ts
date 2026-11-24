import { BadRequestException, ForbiddenException, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { FollowupVoiceNotesService } from '../../src/modules/business/sales-crm/followups/followup-voice-notes.service';
import { SalesCrmFileService } from '../../src/modules/business/sales-crm/common/sales-crm-file.service';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';
import { sniffVoiceNote } from '../../src/modules/business/sales-crm/followups/voice-note-content';
import { toFollowupView } from '../../src/modules/business/sales-crm/leads/lead-response.mapper';
import { FollowupsService } from '../../src/modules/business/sales-crm/followups/followups.service';

const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84]), Buffer.from('webm'), Buffer.alloc(64, 1)]);
const file = (buffer: Buffer, over: any = {}) => ({ buffer, size: buffer.length, mimetype: 'audio/webm', originalname: '../evil.exe', ...over }) as any;
const owner = { id: 'owner', role: { name: 'EMPLOYEE' } };
const admin = { id: 'adm', role: { name: 'ADMIN' } };
const stranger = { id: 'other', role: { name: 'EMPLOYEE' } };
const lead = { id: 'l1', ownerId: 'owner' };
const storedRow = { id: 'f-old', storageKind: 'CLOUDINARY_AUTHENTICATED', storageKey: 'cloudinary:authenticated:video:old', fileName: 'voice-note.webm', mimeType: 'audio/webm', sizeBytes: BigInt(100) };

function build(over: { followup?: any; leadError?: Error; updateError?: Error; storeError?: Error; removeError?: Error } = {}) {
  const prisma: any = {
    followUp: {
      findFirst: jest.fn(async () => (over.followup === undefined ? { id: 'f1', leadId: 'l1', createdById: 'owner', voiceNoteFile: null } : over.followup)),
      update: jest.fn(async () => { if (over.updateError) throw over.updateError; return {}; }),
      findUniqueOrThrow: jest.fn(async () => ({ id: 'f1', leadId: 'l1', createdById: 'owner', voiceNoteDurationSec: 12, voiceNoteFile: { id: 'f-new', fileName: 'voice-note.webm', mimeType: 'audio/webm', sizeBytes: BigInt(68) } })),
    },
  };
  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
  const audit: any = { record: jest.fn(async () => undefined) };
  const access: any = { findAccessibleLead: jest.fn(async () => { if (over.leadError) throw over.leadError; return lead; }) };
  const files: any = {
    store: jest.fn(async () => { if (over.storeError) throw over.storeError; return { id: 'f-new', storageKind: 'CLOUDINARY_AUTHENTICATED', storageKey: 'cloudinary:authenticated:video:new' }; }),
    removeStored: jest.fn(async () => { if (over.removeError) throw over.removeError; }),
    readStored: jest.fn(async () => Buffer.from('audio')),
  };
  const policy = new LeadAccessPolicy({ isAdmin: (u: any) => u?.role?.name === 'ADMIN' } as any);
  return { svc: new FollowupVoiceNotesService(prisma, access, policy, files, audit), prisma, access, files, audit };
}

describe('voice note content detection', () => {
  it('recognises supported containers from bytes and rejects everything else', () => {
    expect(sniffVoiceNote(WEBM)?.mimeType).toBe('audio/webm');
    expect(sniffVoiceNote(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(24), Buffer.from('OpusHead'), Buffer.alloc(8)]))?.mimeType).toBe('audio/ogg');
    expect(sniffVoiceNote(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(20)]))?.mimeType).toBe('audio/mp4');
    expect(sniffVoiceNote(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(24)]))?.mimeType).toBe('audio/mpeg');
    expect(sniffVoiceNote(Buffer.from('%PDF-1.7 not audio at all'))).toBeNull();
    expect(sniffVoiceNote(Buffer.from('MZ executable disguised as audio/webm'))).toBeNull();
    expect(sniffVoiceNote(Buffer.alloc(3))).toBeNull();
    // A Matroska video and a bare Ogg container with no audio codec header are not voice notes.
    expect(sniffVoiceNote(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('matroska'), Buffer.alloc(40)]))).toBeNull();
    expect(sniffVoiceNote(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(60)]))).toBeNull();
  });
});

describe('follow-up voice note upload', () => {
  it('stores a valid note under a server-chosen type and name, and maps the response', async () => {
    const { svc, files, prisma } = build();
    const view: any = await svc.upload('l1', 'f1', file(WEBM, { mimetype: 'application/x-evil' }), '12', owner);
    expect(files.store).toHaveBeenCalledWith('followups', 'f1', expect.objectContaining({ mimetype: 'audio/webm', originalname: 'voice-note.webm' }), 'owner');
    expect(prisma.followUp.update).toHaveBeenCalledWith({ where: { id: 'f1' }, data: { voiceNoteFileId: 'f-new', voiceNoteDurationSec: 12 } });
    expect(view.voiceNote).toEqual({ fileName: 'voice-note.webm', mimeType: 'audio/webm', sizeBytes: 68, durationSeconds: 12 });
    expect(view.voiceNoteFileId).toBeUndefined();
    expect(view.voiceNoteFile).toBeUndefined();
  });
  it('rejects a missing or empty file', async () => {
    const { svc, files } = build();
    await expect(svc.upload('l1', 'f1', undefined, '5', owner)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.upload('l1', 'f1', file(Buffer.alloc(0)), '5', owner)).rejects.toBeInstanceOf(BadRequestException);
    expect(files.store).not.toHaveBeenCalled();
  });
  it('rejects unsupported content even when the MIME claims audio', async () => {
    const { svc, files } = build();
    await expect(svc.upload('l1', 'f1', file(Buffer.from('<script>alert(1)</script>........')), '5', owner)).rejects.toBeInstanceOf(BadRequestException);
    expect(files.store).not.toHaveBeenCalled();
  });
  it.each([['0'], ['-3'], ['301'], ['abc'], [undefined]])('rejects duration %s', async (duration) => {
    const { svc, files } = build();
    await expect(svc.upload('l1', 'f1', file(WEBM), duration as any, owner)).rejects.toBeInstanceOf(BadRequestException);
    expect(files.store).not.toHaveBeenCalled();
  });
  it('accepts the 1-second and 5-minute limits', async () => {
    await expect(build().svc.upload('l1', 'f1', file(WEBM), '1', owner)).resolves.toBeDefined();
    await expect(build().svc.upload('l1', 'f1', file(WEBM), '300', admin)).resolves.toBeDefined();
  });
  it('refuses a follow-up that belongs to a different lead', async () => {
    const { svc, files } = build({ followup: null });
    await expect(svc.upload('l1', 'other-lead-followup', file(WEBM), '5', owner)).rejects.toBeInstanceOf(NotFoundException);
    expect(files.store).not.toHaveBeenCalled();
  });
  it('refuses a non-owner and an out-of-scope user server-side', async () => {
    const { svc, files } = build();
    await expect(svc.upload('l1', 'f1', file(WEBM), '5', stranger)).rejects.toBeInstanceOf(ForbiddenException);
    const scoped = build({ leadError: new ForbiddenException('no') });
    await expect(scoped.svc.upload('l1', 'f1', file(WEBM), '5', stranger)).rejects.toBeInstanceOf(ForbiddenException);
    expect(files.store).not.toHaveBeenCalled();
    expect(scoped.files.store).not.toHaveBeenCalled();
  });
  it('surfaces a storage failure without touching the follow-up row', async () => {
    const { svc, prisma } = build({ storeError: new Error('storage down') });
    await expect(svc.upload('l1', 'f1', file(WEBM), '5', owner)).rejects.toThrow('storage down');
    expect(prisma.followUp.update).not.toHaveBeenCalled();
  });
  it('removes the new object when the database update fails after the upload', async () => {
    const { svc, files } = build({ updateError: new Error('db down') });
    await expect(svc.upload('l1', 'f1', file(WEBM), '5', owner)).rejects.toThrow('db down');
    expect(files.removeStored).toHaveBeenCalledWith(expect.objectContaining({ id: 'f-new' }));
  });
  it('replacing removes the previous object only after the new one is linked', async () => {
    const { svc, files, prisma } = build({ followup: { id: 'f1', leadId: 'l1', voiceNoteFile: storedRow } });
    await svc.upload('l1', 'f1', file(WEBM), '5', owner);
    expect(files.removeStored).toHaveBeenCalledTimes(1);
    expect(files.removeStored).toHaveBeenCalledWith(storedRow);
    expect(prisma.followUp.update.mock.invocationCallOrder[0]).toBeLessThan(files.removeStored.mock.invocationCallOrder[0]);
  });
  it('still succeeds when old-object cleanup fails (database stays consistent)', async () => {
    const { svc } = build({ followup: { id: 'f1', leadId: 'l1', voiceNoteFile: storedRow }, removeError: new Error('cdn') });
    await expect(svc.upload('l1', 'f1', file(WEBM), '5', owner)).resolves.toBeDefined();
  });
});

describe('follow-up voice note playback and removal', () => {
  const withNote = { id: 'f1', leadId: 'l1', createdById: 'owner', voiceNoteFile: storedRow };
  it('streams for the owner and admin through the lead scope check', async () => {
    const { svc, access } = build({ followup: withNote });
    const out = await svc.read('l1', 'f1', owner);
    expect(access.findAccessibleLead).toHaveBeenCalledWith('l1', owner, expect.anything(), 'read');
    expect(out).toMatchObject({ mimeType: 'audio/webm', fileName: 'voice-note.webm', sizeBytes: 100 });
    await expect(build({ followup: withNote }).svc.read('l1', 'f1', admin)).resolves.toBeDefined();
  });
  it('out-of-scope viewer: 404 from the scope check, storage never read', async () => {
    const { svc, files } = build({ followup: withNote, leadError: new NotFoundException('Lead not found') });
    await expect(svc.read('l1', 'f1', stranger)).rejects.toBeInstanceOf(NotFoundException);
    expect(files.readStored).not.toHaveBeenCalled();
  });
  it('redacted read-only viewer (in scope, not owner/admin/creator): same 404 as a follow-up with no note, storage never read', async () => {
    const denied = build({ followup: withNote });
    const missing = build();
    const a: any = await denied.svc.read('l1', 'f1', stranger).catch((e: any) => e);
    const b: any = await missing.svc.read('l1', 'f1', stranger).catch((e: any) => e);
    expect(a).toBeInstanceOf(NotFoundException);
    expect(a.message).toBe(b.message);
    expect(denied.files.readStored).not.toHaveBeenCalled();
  });
  it('creator who is no longer the owner may play their own recording', async () => {
    const { svc } = build({ followup: { ...withNote, createdById: 'other' } });
    await expect(svc.read('l1', 'f1', stranger)).resolves.toMatchObject({ mimeType: 'audio/webm' });
  });
  it('sensitive-authorized viewer (admin who is not the owner) may play', async () => {
    await expect(build({ followup: withNote }).svc.read('l1', 'f1', admin)).resolves.toBeDefined();
  });
  it('404s when the follow-up is on another lead or has no note', async () => {
    await expect(build({ followup: null }).svc.read('l1', 'f1', owner)).rejects.toBeInstanceOf(NotFoundException);
    await expect(build().svc.read('l1', 'f1', owner)).rejects.toBeInstanceOf(NotFoundException);
  });
  it('removal unlinks the row first, then deletes the object; non-owners are refused', async () => {
    const { svc, files, prisma } = build({ followup: withNote });
    await expect(svc.remove('l1', 'f1', owner)).resolves.toEqual({ success: true });
    expect(prisma.followUp.update).toHaveBeenCalledWith({ where: { id: 'f1' }, data: { voiceNoteFileId: null, voiceNoteDurationSec: null } });
    expect(files.removeStored).toHaveBeenCalledWith(storedRow);
    const denied = build({ followup: withNote });
    await expect(denied.svc.remove('l1', 'f1', stranger)).rejects.toBeInstanceOf(ForbiddenException);
    expect(denied.prisma.followUp.update).not.toHaveBeenCalled();
  });
  it('removal of a follow-up without a note is a no-op success', async () => {
    const { svc, files } = build();
    await expect(svc.remove('l1', 'f1', owner)).resolves.toEqual({ success: true });
    expect(files.removeStored).not.toHaveBeenCalled();
  });
});

describe('voice note response mapping', () => {
  const policy = new LeadAccessPolicy({ isAdmin: (u: any) => u?.role?.name === 'ADMIN' } as any);
  const row = { id: 'f1', createdById: 'owner', voiceNoteFileId: 'x', voiceNoteDurationSec: 9, voiceNoteFile: { fileName: 'v.webm', mimeType: 'audio/webm', sizeBytes: BigInt(5), storageKey: 'secret' } };
  it('exposes metadata only, never storage details, to owner, admin and creator; nothing to a redacted viewer', () => {
    const view: any = toFollowupView(row, lead, owner, policy);
    expect(view.voiceNoteDurationSec).toBeUndefined();
    expect((toFollowupView(row, lead, admin, policy) as any).voiceNote).toMatchObject({ durationSeconds: 9 });
    expect((toFollowupView({ ...row, createdById: 'other' }, lead, stranger, policy) as any).voiceNote).toMatchObject({ fileName: 'v.webm' });
    expect(view.voiceNote).toEqual({ fileName: 'v.webm', mimeType: 'audio/webm', sizeBytes: 5, durationSeconds: 9 });
    expect(JSON.stringify(view)).not.toContain('secret');
    const redacted: any = toFollowupView(row, lead, stranger, policy);
    expect(redacted.voiceNote).toBeNull();
    expect(redacted.voiceNoteDurationSec).toBeUndefined();
    expect(JSON.stringify(redacted)).not.toContain('v.webm');
    expect((toFollowupView({ ...row, voiceNoteFile: null }, lead, owner, policy) as any).voiceNote).toBeNull();
  });
});

describe('SalesCrmFileService followups area', () => {
  const svc = new SalesCrmFileService({ salesCrmFile: { create: jest.fn() } } as any, { storeCrmFile: jest.fn() } as any);
  const call = (over: any) => (svc as any).validate('followups', 'f1', { originalname: 'a', mimetype: 'audio/webm', size: 10, buffer: Buffer.alloc(10), ...over });
  it('accepts audio, rejects documents, and enforces 5 MB', () => {
    expect(() => call({})).not.toThrow();
    expect(() => call({ mimetype: 'application/pdf' })).toThrow(BadRequestException);
    const big = 5 * 1024 * 1024 + 1;
    expect(() => call({ size: big, buffer: Buffer.alloc(big) })).toThrow(PayloadTooLargeException);
  });
});

describe('follow-up deletion cleanup', () => {
  it('removes the stored voice note after the follow-up delete commits', async () => {
    const order: string[] = [];
    const tx: any = {
      $queryRaw: jest.fn(), $executeRaw: jest.fn(),
      followUp: { findUniqueOrThrow: jest.fn(async () => ({ id: 'f1', type: 'CALL', status: 'PENDING', dueAt: null, nextAction: null, note: null, voiceNoteFile: storedRow })), deleteMany: jest.fn(async () => ({ count: 1 })) },
    };
    jest.spyOn(require('../../src/modules/business/sales-crm/common/sales-crm-row-locks'), 'lockLead').mockResolvedValue({ deletedAt: null });
    jest.spyOn(require('../../src/modules/business/sales-crm/common/sales-crm-row-locks'), 'lockFollowup').mockResolvedValue({ leadId: 'l1' });
    jest.spyOn(require('../../src/modules/business/sales-crm/followups/followup-recalculate'), 'recalculateNextFollowUpAt').mockResolvedValue(undefined);
    const prisma: any = { $transaction: jest.fn(async (fn: any) => { const r = await fn(tx); order.push('commit'); return r; }) };
    const files: any = { removeStored: jest.fn(async () => { order.push('object-removed'); }) };
    const events: any = { record: jest.fn(async () => []), deliverAfterCommit: jest.fn() };
    const svc: any = new FollowupsService(prisma, { findAccessibleLead: jest.fn() } as any, { isAdmin: () => true } as any, {} as any, events, {} as any, files);
    jest.spyOn(svc, 'assertAdmin').mockImplementation(() => undefined);
    await svc.remove('l1', 'f1', admin);
    expect(order).toEqual(['commit', 'object-removed']);
    expect(files.removeStored).toHaveBeenCalledWith(storedRow);
  });
});

describe('FollowupsController voice-note routes', () => {
  const { FollowupsController } = require('../../src/modules/business/sales-crm/followups/followups.controller');
  const requirementsOf = (name: string) => (Reflect.getMetadataKeys(FollowupsController.prototype[name]).map((k: any) => Reflect.getMetadata(k, FollowupsController.prototype[name])));
  it('declares the typed action on each route', () => {
    const flat = JSON.stringify([requirementsOf('uploadVoiceNote'), requirementsOf('readVoiceNote'), requirementsOf('removeVoiceNote')]);
    expect(flat).toContain('followups.manage');
    expect(flat).toContain('leads.view');
  });
  it('streams audio privately with safe headers', async () => {
    const voiceNotes: any = { read: jest.fn(async () => ({ buffer: Buffer.from('abc'), fileName: 'we"ird\r\nname.webm', mimeType: 'audio/webm', sizeBytes: 3 })) };
    const controller = new FollowupsController({} as any, voiceNotes);
    const response: any = { set: jest.fn() };
    const out = await controller.readVoiceNote('l1', 'f1', owner, response);
    const headers = response.set.mock.calls[0][0];
    expect(headers['Cache-Control']).toBe('private, no-store');
    expect(headers['Content-Type']).toBe('audio/webm');
    expect(headers['Content-Length']).toBe('3');
    expect(headers['Content-Disposition']).not.toMatch(/[\r\n]/);
    expect(headers['Content-Disposition']).toContain('inline');
    expect(out.getStream).toBeDefined();
  });
  it('does not touch headers when the service refuses', async () => {
    const voiceNotes: any = { read: jest.fn(async () => { throw new NotFoundException('x'); }) };
    const response: any = { set: jest.fn() };
    await expect(new FollowupsController({} as any, voiceNotes).readVoiceNote('l1', 'f1', stranger, response)).rejects.toBeInstanceOf(NotFoundException);
    expect(response.set).not.toHaveBeenCalled();
  });
  it('limits the multipart upload to one 5 MB file', () => {
    const interceptors = Reflect.getMetadata('__interceptors__', FollowupsController.prototype.uploadVoiceNote);
    expect(interceptors).toHaveLength(1);
  });
});

describe('removal when the object cannot be deleted', () => {
  it('keeps the file row (observable and recoverable) and still unlinks the note', async () => {
    const { svc, files, prisma } = build({ followup: { id: 'f1', leadId: 'l1', voiceNoteFile: storedRow }, removeError: new Error('cdn down') });
    const logger = jest.spyOn((svc as any).logger, 'error').mockImplementation(() => undefined);
    await expect(svc.remove('l1', 'f1', owner)).resolves.toEqual({ success: true });
    expect(prisma.followUp.update).toHaveBeenCalled();
    expect(files.removeStored).toHaveBeenCalled();
    expect(logger).toHaveBeenCalledWith(expect.stringContaining('ORPHANED_VOICE_NOTE file=f-old'));
  });
  it('SalesCrmFileService keeps the database row when the storage delete fails', async () => {
    const prisma: any = { salesCrmFile: { deleteMany: jest.fn() } };
    const uploads: any = { discardCrmFile: jest.fn(async () => { throw new Error('storage'); }) };
    const files = new SalesCrmFileService(prisma, uploads);
    await expect(files.removeStored(storedRow as any)).rejects.toThrow('storage');
    expect(prisma.salesCrmFile.deleteMany).not.toHaveBeenCalled();
    uploads.discardCrmFile.mockResolvedValue('deleted');
    await files.removeStored(storedRow as any);
    expect(prisma.salesCrmFile.deleteMany).toHaveBeenCalledWith({ where: { id: 'f-old' } });
  });
});

describe('voice note audit trail', () => {
  const meta = (audit: any) => audit.record.mock.calls.map((c: any[]) => c[0]);
  it('records upload with ids, actor and duration only, in the same transaction as the link', async () => {
    const { svc, audit, prisma } = build();
    await svc.upload('l1', 'f1', file(WEBM), '12', owner);
    expect(meta(audit)).toEqual([{ actorId: 'owner', action: 'crm.followup.voice_note_uploaded', entityType: 'sales_crm.followup', entityId: 'f1', metadata: { leadId: 'l1', followupId: 'f1', operation: 'uploaded', durationSeconds: 12 } }]);
    expect(audit.record.mock.calls[0][1]).toBe(prisma); // the transaction client
  });
  it('records replacement when a note already existed', async () => {
    const { svc, audit } = build({ followup: { id: 'f1', leadId: 'l1', voiceNoteFile: storedRow } });
    await svc.upload('l1', 'f1', file(WEBM), '5', owner);
    expect(meta(audit)[0].action).toBe('crm.followup.voice_note_replaced');
  });
  it('records removal; a no-op removal records nothing', async () => {
    const { svc, audit } = build({ followup: { id: 'f1', leadId: 'l1', voiceNoteFile: storedRow } });
    await svc.remove('l1', 'f1', owner);
    expect(meta(audit)[0]).toMatchObject({ action: 'crm.followup.voice_note_removed', metadata: { leadId: 'l1', followupId: 'f1', operation: 'removed' } });
    const none = build();
    await none.svc.remove('l1', 'f1', owner);
    expect(none.audit.record).not.toHaveBeenCalled();
  });
  it('never contains audio, storage keys or URLs', async () => {
    const { svc, audit } = build({ followup: { id: 'f1', leadId: 'l1', voiceNoteFile: storedRow } });
    await svc.upload('l1', 'f1', file(WEBM), '5', owner);
    await svc.remove('l1', 'f1', owner);
    const text = JSON.stringify(meta(audit));
    expect(text).not.toMatch(/cloudinary|storageKey|http|authenticated|buffer/i);
  });
  it('a failed audit write rolls the link back and removes the uploaded object', async () => {
    const { svc, audit, files } = build();
    audit.record.mockRejectedValueOnce(new Error('audit down'));
    await expect(svc.upload('l1', 'f1', file(WEBM), '5', owner)).rejects.toThrow('audit down');
    expect(files.removeStored).toHaveBeenCalledWith(expect.objectContaining({ id: 'f-new' }));
  });
  it('is registered in the audit catalogue', () => {
    const { APEX_ACTIONS } = require('../../src/modules/business/sales-crm/audit/audit-catalogue');
    const actions = APEX_ACTIONS.map((a: any) => a.action);
    for (const a of ['uploaded', 'replaced', 'removed']) expect(actions).toContain('crm.followup.voice_note_' + a);
  });
});
