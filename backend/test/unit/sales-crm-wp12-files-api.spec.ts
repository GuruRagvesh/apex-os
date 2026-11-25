import 'reflect-metadata';
import { CanActivate, ExecutionContext, ForbiddenException, INestApplication, NotFoundException, ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SALES_CRM_REQUIREMENTS, SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { RequirementFilesController } from '../../src/modules/business/sales-crm/sourcing/requirement-files.controller';
import { RequirementFilesService } from '../../src/modules/business/sales-crm/sourcing/requirement-files.service';
import { MAX_REQUIREMENT_FILE_BYTES } from '../../src/modules/business/sales-crm/requirements/requirement-file.rules';
import { VALID_BODIES } from '../helpers/sales-crm-file-fixtures';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest().user = { id: 'u1', role: { name: 'EMPLOYEE' } };
    return true;
  }
}

describe('WP-12 requirement files API: wiring, multipart handling and response headers', () => {
  let app: INestApplication;
  const files = {
    list: jest.fn(async (..._a: any[]) => [{ id: 'd1' }]),
    upload: jest.fn(async (..._a: any[]) => ({ id: 'd1' })),
    content: jest.fn(async (..._a: any[]) => ({ buffer: Buffer.from('%PDF-1.4 body'), fileName: 'po 2026.pdf', mimeType: 'application/pdf', sizeBytes: 13 })),
    deleteStored: jest.fn(async (..._a: any[]) => ({ id: 'd1', removed: true })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [RequirementFilesController], providers: [{ provide: RequirementFilesService, useValue: files }] })
      .overrideGuard(JwtAuthGuard).useClass(AllowGuard).overrideGuard(SalesCrmAccessGuard).useClass(AllowGuard).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());
  const http = () => request(app.getHttpServer());
  const pdf = VALID_BODIES['application/pdf'].body;
  const upload = (fields: Record<string, string> = { category: 'CLIENT_PO', declaredSize: String(pdf.length) }, file: { body: Buffer; name?: string; type?: string } | null = { body: pdf }) => {
    let req = http().post('/sales-crm/requirements/r1/documents');
    for (const [key, value] of Object.entries(fields)) req = req.field(key, value);
    if (file) req = req.attach('file', file.body, { filename: file.name ?? 'po.pdf', contentType: file.type ?? 'application/pdf' });
    return req;
  };

  it('upload and stored-file removal need exactly sourcing.work; list and content need only workspace access', () => {
    const need = (method: string) => (Reflect.getMetadata(SALES_CRM_REQUIREMENTS, (RequirementFilesController.prototype as any)[method]) ?? []).flatMap((e: any) => e.actions ?? []);
    expect({ upload: need('upload'), deleteStored: need('deleteStored'), list: need('list'), content: need('content') }).toEqual({ upload: ['sourcing.work'], deleteStored: ['sourcing.work'], list: [], content: [] });
  });

  it('upload passes the requirement id, the validated fields, the file and the actor to the service', async () => {
    await upload({ category: 'CLIENT_PO', declaredSize: String(pdf.length), uploadRequestId: 'upload-12345678' }).expect(201);
    const [id, dto, file, actor] = files.upload.mock.calls[0];
    expect(id).toBe('r1');
    expect(dto).toEqual({ category: 'CLIENT_PO', declaredSize: pdf.length, uploadRequestId: 'upload-12345678' });
    expect(file).toMatchObject({ originalname: 'po.pdf', mimetype: 'application/pdf', size: pdf.length });
    expect(Buffer.compare(file.buffer, pdf)).toBe(0);
    expect(actor).toMatchObject({ id: 'u1' });
  });

  it.each([
    ['no file part', { category: 'CLIENT_PO', declaredSize: '10' }, null],
    ['an unknown category', { category: 'SECRET', declaredSize: '10' }, { body: pdf }],
    ['no category', { declaredSize: '10' }, { body: pdf }],
    ['no declared size', { category: 'CLIENT_PO' }, { body: pdf }],
    ['a non-numeric declared size', { category: 'CLIENT_PO', declaredSize: 'big' }, { body: pdf }],
    ['a negative declared size', { category: 'CLIENT_PO', declaredSize: '-1' }, { body: pdf }],
    ['a short request key', { category: 'CLIENT_PO', declaredSize: '10', uploadRequestId: 'short' }, { body: pdf }],
    ['a caller-chosen folder', { category: 'CLIENT_PO', declaredSize: '10', folder: 'apex/other' }, { body: pdf }],
    ['a caller-chosen public id', { category: 'CLIENT_PO', declaredSize: '10', publicId: 'x' }, { body: pdf }],
    ['a caller-chosen storage key', { category: 'CLIENT_PO', declaredSize: '10', storageKey: 'x' }, { body: pdf }],
  ])('rejects %s with 400 before the service', async (_label, fields, file) => {
    await upload(fields as any, file as any).expect(400);
    expect(files.upload).not.toHaveBeenCalled();
  });

  it('rejects a second file part and an unexpected file field with 400', async () => {
    await http().post('/sales-crm/requirements/r1/documents').field('category', 'CLIENT_PO').field('declaredSize', '10').attach('file', pdf, 'a.pdf').attach('file', pdf, 'b.pdf').expect(400);
    await http().post('/sales-crm/requirements/r1/documents').field('category', 'CLIENT_PO').field('declaredSize', '10').attach('other', pdf, 'a.pdf').expect(400);
    expect(files.upload).not.toHaveBeenCalled();
  });

  it('rejects a body that is not valid multipart with 400', async () => {
    await http().post('/sales-crm/requirements/r1/documents').set('Content-Type', 'multipart/form-data; boundary=XXXX').send('--XXXX\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\nno closing boundary').expect(400);
    await http().post('/sales-crm/requirements/r1/documents').set('Content-Type', 'multipart/form-data').send('garbage').expect(400);
    await http().post('/sales-crm/requirements/r1/documents').send({ category: 'CLIENT_PO', declaredSize: 5 }).expect(400);
    expect(files.upload).not.toHaveBeenCalled();
  });

  it('stops a file over 10 MB while it is being read (413) and never calls the service', async () => {
    const big = Buffer.alloc(MAX_REQUIREMENT_FILE_BYTES + 1024, 0x41);
    await upload({ category: 'CLIENT_PO', declaredSize: String(big.length) }, { body: big }).expect(413);
    expect(files.upload).not.toHaveBeenCalled();
  });

  it('service refusals (403 no authority, 404 out of scope, 503 storage) reach the caller unchanged', async () => {
    files.upload.mockRejectedValueOnce(new ForbiddenException('no'));
    await upload().expect(403);
    files.upload.mockRejectedValueOnce(new NotFoundException('no'));
    await upload().expect(404);
    files.upload.mockRejectedValueOnce(new ServiceUnavailableException({ code: 'SALES_CRM_STORAGE_UNAVAILABLE', message: 'later' }));
    const res = await upload().expect(503);
    expect(res.body.code).toBe('SALES_CRM_STORAGE_UNAVAILABLE');
  });

  it('list is routed with the requirement id', async () => {
    await http().get('/sales-crm/requirements/r1/documents').expect(200);
    expect(files.list).toHaveBeenCalledWith('r1', expect.objectContaining({ id: 'u1' }));
  });

  it('content is an attachment with the stored type, never cached, never sniffed, and without any storage address', async () => {
    const res = await http().get('/sales-crm/requirements/r1/documents/d1/content').expect(200);
    expect(files.content).toHaveBeenCalledWith('r1', 'd1', expect.objectContaining({ id: 'u1' }));
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="po 2026\.pdf"; filename\*=UTF-8''po%202026\.pdf$/);
    expect(res.headers['cache-control']).toBe('private, no-store, max-age=0');
    expect(res.headers['pragma']).toBe('no-cache');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['location']).toBeUndefined();
    expect(JSON.stringify(res.headers)).not.toMatch(/cloudinary|signature|api_key/i);
  });

  it('content writes a safe filename header even for a name with quotes or non-ASCII characters', async () => {
    files.content.mockResolvedValueOnce({ buffer: Buffer.from('x'), fileName: 'Pur"chase Örder.pdf', mimeType: 'application/pdf', sizeBytes: 1 });
    const res = await http().get('/sales-crm/requirements/r1/documents/d1/content').expect(200);
    expect(res.headers['content-disposition']).toContain('filename="Pur_chase _rder.pdf"');
    expect(res.headers['content-disposition']).toContain("filename*=UTF-8''Pur%22chase%20%C3%96rder.pdf");
  });

  it('content errors (403 category, 404 other requirement, 503 storage) are controlled responses without headers of a file', async () => {
    files.content.mockRejectedValueOnce(new ForbiddenException({ code: 'SALES_CRM_ACTION_REQUIRED', message: 'no' }));
    expect((await http().get('/sales-crm/requirements/r1/documents/d1/content').expect(403)).headers['content-disposition']).toBeUndefined();
    files.content.mockRejectedValueOnce(new NotFoundException('no'));
    await http().get('/sales-crm/requirements/r1/documents/d1/content').expect(404);
    files.content.mockRejectedValueOnce(new ServiceUnavailableException('later'));
    await http().get('/sales-crm/requirements/r1/documents/d1/content').expect(503);
  });

  it('stored-file removal is its own route; the link route is untouched', async () => {
    await http().delete('/sales-crm/requirements/r1/documents/d1/file').expect(200);
    expect(files.deleteStored).toHaveBeenCalledWith('r1', 'd1', expect.objectContaining({ id: 'u1' }));
    await http().delete('/sales-crm/requirements/r1/documents/d1').expect(404); // that path belongs to the sourcing controller (links), not registered here
  });
});
