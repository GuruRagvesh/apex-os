/**
 * Photos on asset requests (Block 7 item 3b). Synthetic people and data only.
 * Prisma, the ticket service (who decides) and the private store are mocked.
 */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AssetRequestPhotosService } from './asset-request-photos.service';
import { AssetTicketsController } from './asset-tickets.controller';
import { photoRights } from './asset-request-photo-rules';

const EMPLOYEE = { id: 'emp-1', name: 'Asha Test', role: { name: 'EMPLOYEE' } };
const HR = { id: 'hr-1', name: 'Person One', role: { name: 'EMPLOYEE' } };
const ADMIN = { id: 'adm-1', name: 'Person Two', role: { name: 'ADMIN' } };
const OTHER = { id: 'oth-1', name: 'Person Three', role: { name: 'EMPLOYEE' } };

const JPEG = (n = 1) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from([n])]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]);
const file = (buffer: Buffer, extra: Record<string, unknown> = {}) => ({ buffer, originalname: 'desk.jpg', mimetype: 'image/jpeg', size: buffer.length, ...extra });

const OPEN = { id: 'req-1', ticketId: 't-1', requestCode: 'TKT-101', employeeId: 'emp-1', status: 'SUBMITTED', decision: null, cancelledAt: null };

function setup(request: any = OPEN) {
  const prisma: any = {
    assetRequest: { findUnique: jest.fn().mockResolvedValue(request), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    assetRequestAttachment: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(({ data }: any) => Promise.resolve({ ...data, id: 'att-1', createdAt: new Date('2026-12-08T05:00:00Z') })),
      delete: jest.fn().mockResolvedValue({}),
    },
    assetAuditEvent: { create: jest.fn().mockResolvedValue({}) },
    comment: { create: jest.fn().mockResolvedValue({}) },
    user: { findMany: jest.fn().mockResolvedValue([{ id: 'emp-1', name: ' Asha Test ' }]) },
  };
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));
  const tickets: any = { tellHr: jest.fn().mockResolvedValue(undefined), canDecide: jest.fn((user: any) => Promise.resolve(user?.id === 'hr-1' || user?.role?.name === 'ADMIN')) };
  const storage: any = {
    upload: jest.fn().mockResolvedValue('local-private:11111111-2222-3333-4444-555555555555.jpg:image%2Fjpeg'),
    read: jest.fn().mockResolvedValue({ content: JPEG() }),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  return { prisma, tickets, storage, service: new AssetRequestPhotosService(prisma, tickets, storage) };
}

describe('photoRights', () => {
  it('requester and HR add while open; requester, HR and admins view; nobody else', () => {
    expect(photoRights('emp-1', OPEN, false)).toEqual({ canView: true, canAdd: true });
    expect(photoRights('hr-1', OPEN, true)).toEqual({ canView: true, canAdd: true });
    expect(photoRights('oth-1', OPEN, false)).toEqual({ canView: false, canAdd: false });
    for (const closed of [{ cancelledAt: new Date() }, { status: 'COMPLETED' }, { status: 'REJECTED', decision: 'REJECTED' }, { status: 'CANCELLED' }]) {
      expect(photoRights('emp-1', { ...OPEN, ...closed }, false)).toEqual({ canView: true, canAdd: false });
      expect(photoRights('hr-1', { ...OPEN, ...closed }, true)).toEqual({ canView: true, canAdd: false });
    }
    // Approved but not yet completed is still open.
    expect(photoRights('emp-1', { ...OPEN, decision: 'ACCEPTED', status: 'ACCEPTED' }, false).canAdd).toBe(true);
  });
});

describe('AssetRequestPhotosService.add', () => {
  it('the requester adds a photo: sniffed type, sha256, private store, row and audit in one transaction', async () => {
    const { service, prisma, storage } = setup();
    const out = await service.add(EMPLOYEE, 'req-1', file(JPEG()));

    expect(storage.upload).toHaveBeenCalledWith('emp-1', JPEG(), 'image/jpeg');
    const data = prisma.assetRequestAttachment.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ requestId: 'req-1', uploadedById: 'emp-1', fileName: 'desk.jpg', mimeType: 'image/jpeg', sizeBytes: 5 });
    expect(data.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(prisma.$transaction).toHaveBeenCalled();
    // The request row is claimed while still open (locks it, so a 6th photo cannot slip in).
    expect(prisma.assetRequest.updateMany.mock.calls[0][0].where).toMatchObject({ id: 'req-1', cancelledAt: null, OR: [{ decision: null }, { decision: { not: 'REJECTED' } }] });
    const audit = prisma.assetAuditEvent.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ actorId: 'emp-1', entityType: 'REQUEST', entityId: 'req-1', action: 'PHOTO_ADDED' });
    expect(JSON.stringify(audit)).not.toContain('local-private');
    expect(out).toEqual({ id: 'att-1', fileName: 'desk.jpg', mimeType: 'image/jpeg', sizeBytes: 5, uploadedBy: 'Asha Test', createdAt: new Date('2026-12-08T05:00:00Z') });
    expect(JSON.stringify(out)).not.toContain('storageKey');
  });

  it('HR (an asset-ticket decider) may add while open; uploads go under the requester', async () => {
    const { service, storage } = setup();
    await service.add(HR, 'req-1', file(PNG, { originalname: 'p.png', mimetype: 'image/png' }));
    expect(storage.upload).toHaveBeenCalledWith('emp-1', PNG, 'image/png');
  });

  it('anyone else gets 403, and nothing is stored', async () => {
    const { service, storage } = setup();
    await expect(service.add(OTHER, 'req-1', file(JPEG()))).rejects.toBeInstanceOf(ForbiddenException);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('a closed request refuses new photos (cancelled, completed, rejected)', async () => {
    for (const closed of [{ cancelledAt: new Date(), status: 'CANCELLED' }, { status: 'COMPLETED' }, { status: 'REJECTED', decision: 'REJECTED' }]) {
      const { service, storage } = setup({ ...OPEN, ...closed });
      await expect(service.add(EMPLOYEE, 'req-1', file(JPEG()))).rejects.toBeInstanceOf(ConflictException);
      expect(storage.upload).not.toHaveBeenCalled();
    }
  });

  it('an unknown request is 404', async () => {
    const { service } = setup(null);
    await expect(service.add(EMPLOYEE, 'nope', file(JPEG()))).rejects.toBeInstanceOf(NotFoundException);
  });

  it('400 for no file, a non-image, a PDF, oversize, or a declared type that does not match the bytes', async () => {
    const { service, storage } = setup();
    await expect(service.add(EMPLOYEE, 'req-1', undefined)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.add(EMPLOYEE, 'req-1', file(Buffer.from('MZ not an image')))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.add(EMPLOYEE, 'req-1', file(Buffer.from('%PDF-1.4 x'), { mimetype: 'application/pdf' }))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.add(EMPLOYEE, 'req-1', file(Buffer.concat([JPEG(), Buffer.alloc(5 * 1024 * 1024)])))).rejects.toThrow(/5 MB/);
    await expect(service.add(EMPLOYEE, 'req-1', file(PNG, { mimetype: 'image/jpeg' }))).rejects.toThrow(/does not match/);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('the same file twice on one request is 409', async () => {
    const { service, prisma, storage } = setup();
    prisma.assetRequestAttachment.findUnique.mockResolvedValue({ id: 'att-0' });
    await expect(service.add(EMPLOYEE, 'req-1', file(JPEG()))).rejects.toBeInstanceOf(ConflictException);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('a duplicate that races past the check (unique index) is 409 and the stored copy is removed', async () => {
    const { service, prisma, storage } = setup();
    prisma.assetRequestAttachment.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(service.add(EMPLOYEE, 'req-1', file(JPEG()))).rejects.toBeInstanceOf(ConflictException);
    expect(storage.remove).toHaveBeenCalledWith('local-private:11111111-2222-3333-4444-555555555555.jpg:image%2Fjpeg');
  });

  it('a sixth photo is refused, before and inside the transaction', async () => {
    const { service, prisma, storage } = setup();
    prisma.assetRequestAttachment.count.mockResolvedValue(5);
    await expect(service.add(EMPLOYEE, 'req-1', file(JPEG()))).rejects.toThrow(/at most 5 photos/);
    expect(storage.upload).not.toHaveBeenCalled();

    // Two uploads at once: the count inside the locked transaction catches it, and the copy is removed.
    prisma.assetRequestAttachment.count.mockResolvedValueOnce(4).mockResolvedValueOnce(5);
    await expect(service.add(EMPLOYEE, 'req-1', file(JPEG(2)))).rejects.toThrow(/at most 5 photos/);
    expect(prisma.assetRequestAttachment.create).not.toHaveBeenCalled();
    expect(storage.remove).toHaveBeenCalledTimes(1);
  });

  it('a request closed between the check and the write is 409 and the stored copy is removed', async () => {
    const { service, prisma, storage } = setup();
    prisma.assetRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.add(EMPLOYEE, 'req-1', file(JPEG()))).rejects.toBeInstanceOf(ConflictException);
    expect(storage.remove).toHaveBeenCalledTimes(1);
  });
});

describe('AssetRequestPhotosService.list and read', () => {
  const row = { id: 'att-1', requestId: 'req-1', uploadedById: 'emp-1', fileName: 'desk.jpg', mimeType: 'image/jpeg', sizeBytes: 5, sha256: 'abc', storageKey: 'local-private:secret.jpg:x', createdAt: new Date('2026-12-08T05:00:00Z') };

  it('requester, HR and admins list; the list never carries the storage key or hash', async () => {
    for (const viewer of [EMPLOYEE, HR, ADMIN]) {
      const { service, prisma } = setup({ ...OPEN, status: 'COMPLETED' });
      prisma.assetRequestAttachment.findMany.mockResolvedValue([row]);
      const out = await service.list(viewer, 'req-1');
      expect(out).toEqual([{ id: 'att-1', fileName: 'desk.jpg', mimeType: 'image/jpeg', sizeBytes: 5, uploadedBy: 'Asha Test', createdAt: row.createdAt, canDelete: false }]);
      expect(JSON.stringify(out)).not.toMatch(/storageKey|secret|sha256/);
      expect(prisma.assetRequestAttachment.findMany.mock.calls[0][0].select.storageKey).toBeUndefined();
    }
  });

  it('only the uploader sees Remove, also after HR approved', async () => {
    const { service, prisma } = setup({ ...OPEN, decision: 'ACCEPTED', status: 'ACCEPTED' });
    prisma.assetRequestAttachment.findMany.mockResolvedValue([row, { ...row, id: 'att-2', uploadedById: 'hr-1' }]);
    const out = await service.list(EMPLOYEE, 'req-1');
    expect(out.map((p: any) => p.canDelete)).toEqual([true, false]);
  });

  it('anyone else gets 403 on list and download', async () => {
    const { service, storage } = setup();
    await expect(service.list(OTHER, 'req-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.read(OTHER, 'req-1', 'att-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(storage.read).not.toHaveBeenCalled();
  });

  it('download looks the photo up under that request only (never trusts the id alone)', async () => {
    const { service, prisma } = setup();
    await expect(service.read(EMPLOYEE, 'req-1', 'att-9')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.assetRequestAttachment.findFirst.mock.calls[0][0].where).toEqual({ id: 'att-9', requestId: 'req-1' });
  });

  it('download returns bytes, name and type; a Cloudinary copy is fetched on the server, never handed out as a URL', async () => {
    const { service, prisma, storage } = setup();
    prisma.assetRequestAttachment.findFirst.mockResolvedValue(row);
    await expect(service.read(HR, 'req-1', 'att-1')).resolves.toEqual({ content: JPEG(), fileName: 'desk.jpg', mimeType: 'image/jpeg' });

    storage.read.mockResolvedValue({ url: 'https://signed.invalid/x' });
    const fetchMock = jest.spyOn(global, 'fetch' as any).mockResolvedValue({ ok: true, arrayBuffer: async () => new Uint8Array(PNG).buffer } as any);
    const out: any = await service.read(HR, 'req-1', 'att-1');
    expect(out.content).toEqual(PNG);
    expect(out.url).toBeUndefined();
    fetchMock.mockRestore();
  });
});

describe('AssetRequestPhotosService.remove', () => {
  const row = { id: 'att-1', requestId: 'req-1', uploadedById: 'emp-1', storageKey: 'local-private:k.jpg:x', mimeType: 'image/jpeg', sizeBytes: 5 };

  it('the uploader removes it while waiting for a decision: row, audit, then the stored file', async () => {
    const { service, prisma, storage } = setup();
    prisma.assetRequestAttachment.findFirst.mockResolvedValue(row);
    await expect(service.remove(EMPLOYEE, 'req-1', 'att-1')).resolves.toEqual({ id: 'att-1', removed: true });
    expect(prisma.assetRequestAttachment.delete).toHaveBeenCalledWith({ where: { id: 'att-1' } });
    expect(prisma.assetAuditEvent.create.mock.calls[0][0].data).toMatchObject({ entityType: 'REQUEST', entityId: 'req-1', action: 'PHOTO_REMOVED' });
    expect(storage.remove).toHaveBeenCalledWith('local-private:k.jpg:x');
  });

  it('not the uploader (even HR or an admin) gets 403', async () => {
    for (const actor of [HR, ADMIN, OTHER]) {
      const { service, prisma } = setup();
      prisma.assetRequestAttachment.findFirst.mockResolvedValue(row);
      await expect(service.remove(actor, 'req-1', 'att-1')).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.assetRequestAttachment.delete).not.toHaveBeenCalled();
    }
  });

  it('after HR approved the uploader can still remove it', async () => {
    const { service, prisma } = setup({ ...OPEN, decision: 'ACCEPTED', status: 'ACCEPTED' });
    prisma.assetRequestAttachment.findFirst.mockResolvedValue(row);
    await expect(service.remove(EMPLOYEE, 'req-1', 'att-1')).resolves.toEqual({ id: 'att-1', removed: true });
  });

  it('once the request is finished, rejected or cancelled the photo stays: 409', async () => {
    for (const later of [{ decision: 'ACCEPTED', status: 'COMPLETED' }, { decision: 'REJECTED', status: 'REJECTED' }, { cancelledAt: new Date(), status: 'CANCELLED' }]) {
      const { service, prisma } = setup({ ...OPEN, ...later });
      prisma.assetRequestAttachment.findFirst.mockResolvedValue(row);
      await expect(service.remove(EMPLOYEE, 'req-1', 'att-1')).rejects.toBeInstanceOf(ConflictException);
    }
  });

  it('a photo of another request is 404', async () => {
    const { service } = setup();
    await expect(service.remove(EMPLOYEE, 'req-1', 'att-x')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('AssetTicketsController photo download headers', () => {
  it('sends bytes with no-store, nosniff and a safe attachment name', async () => {
    const service: any = { read: jest.fn().mockResolvedValue({ content: JPEG(), fileName: 'my "desk"\r\nX-Evil: 1.jpg', mimeType: 'image/jpeg' }) };
    const headers: Record<string, string> = {};
    const res: any = { setHeader: (k: string, v: string) => { headers[k] = v; }, send: jest.fn() };
    await new AssetTicketsController({} as any, service).downloadPhoto(EMPLOYEE, 'req-1', 'att-1', res);
    expect(service.read).toHaveBeenCalledWith(EMPLOYEE, 'req-1', 'att-1');
    expect(headers['Content-Type']).toBe('image/jpeg');
    expect(headers['Cache-Control']).toBe('no-store');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Content-Disposition']).toMatch(/^attachment; filename="[^"\r\n]*"; filename\*=UTF-8''/);
    expect(headers['Content-Disposition']).not.toMatch(/[\r\n]/);
    expect(res.send).toHaveBeenCalledWith(JPEG());
  });
});

describe('Report damage (office supplies already received)', () => {
  it('needs no photo: the note alone goes on the ticket and HR is told', async () => {
    const { service, prisma, tickets } = setup(RECEIVED);
    prisma.assetAuditEvent.create.mockResolvedValue({ id: 'ev-1' });
    await expect(service.reportDamage(EMPLOYEE, 'req-1', undefined, ' The pen does not write ')).resolves.toEqual({ reported: true });
    expect(prisma.assetRequestAttachment.create).not.toHaveBeenCalled();
    expect(prisma.comment.create).toHaveBeenCalledWith({ data: { ticketId: 't-1', authorId: 'emp-1', content: 'Damaged: The pen does not write' } });
    expect(tickets.tellHr).toHaveBeenCalledWith(RECEIVED, EMPLOYEE, expect.objectContaining({ message: 'The pen does not write', key: 'asset-ticket-damage:ev-1' }));
  });

  const RECEIVED = { ...OPEN, requestType: 'OFFICE_SUPPLY', status: 'COMPLETED', decision: 'ACCEPTED', handedOverAt: new Date('2026-12-28T08:00:00Z') };

  it('saves the photo and the note on the ticket and tells HR, although the request is complete', async () => {
    const { service, prisma, tickets } = setup(RECEIVED);
    await service.reportDamage(EMPLOYEE, 'req-1', file(JPEG()), '  Chair   leg is broken ');
    expect(prisma.assetRequestAttachment.create).toHaveBeenCalledTimes(1);
    expect(prisma.comment.create).toHaveBeenCalledWith({ data: { ticketId: 't-1', authorId: 'emp-1', content: 'Damaged: Chair leg is broken' } });
    expect(tickets.tellHr).toHaveBeenCalledWith(RECEIVED, EMPLOYEE, expect.objectContaining({ message: 'Chair leg is broken', key: 'asset-ticket-damage:att-1' }));
  });

  it('needs a photo and a note, from the person who received the supplies', async () => {
    const { service, prisma, tickets } = setup(RECEIVED);
    await expect(service.reportDamage(EMPLOYEE, 'req-1', file(JPEG()), ' ')).rejects.toThrow('Say what is damaged');
    await expect(service.reportDamage(HR, 'req-1', file(JPEG()), 'Broken')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(setup({ ...RECEIVED, handedOverAt: null }).service.reportDamage(EMPLOYEE, 'req-1', file(JPEG()), 'Broken')).rejects.toBeInstanceOf(ConflictException);
    await expect(setup({ ...RECEIVED, requestType: 'ASSET_REQUEST' }).service.reportDamage(EMPLOYEE, 'req-1', file(JPEG()), 'Broken')).rejects.toBeInstanceOf(ConflictException);
    // The ordinary way to add a photo stays closed once a request is complete.
    await expect(service.add(EMPLOYEE, 'req-1', file(JPEG()))).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.comment.create).not.toHaveBeenCalled();
    expect(tickets.tellHr).not.toHaveBeenCalled();
  });
});
