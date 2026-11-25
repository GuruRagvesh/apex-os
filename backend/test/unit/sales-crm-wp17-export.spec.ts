import 'reflect-metadata';
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { AnalyticsController } from '../../src/modules/business/sales-crm/analytics/analytics.controller';
import { AnalyticsExportService, stripInternalIds } from '../../src/modules/business/sales-crm/analytics/analytics-export.service';

const views = () => ({
  overview: { kpis: { pipelineValue: null, newClientsAdded: 2 }, companyAnalysis: [{ companyId: 'c1', companyName: 'Acme', pipelineValue: null }], newBusinessVsRepeatBusiness: [{ leadId: 'l1', ownerId: 'u1', ownerName: 'Uma', departmentId: 'd1' }] },
  managers: { leaders: { calling: { personId: 'u1', personName: 'Uma', value: 3 } }, personPerformance: [{ personId: 'u1', personName: 'Uma', revenueGenerated: null }] },
  lifecycle: { transitions: [{ employeeId: 'u1', employeeName: 'Uma', departmentId: 'd1', departmentName: 'Sales', movementCount: 2 }] },
});

function setup(options: { fail?: 'overview' | 'managers' | 'lifecycle'; logFails?: boolean } = {}) {
  const v = views();
  const analytics: any = {
    overview: jest.fn(async () => { if (options.fail === 'overview') throw new Error('overview failed'); return v.overview; }),
    managers: jest.fn(async () => { if (options.fail === 'managers') throw new Error('managers failed'); return v.managers; }),
    lifecycle: jest.fn(async () => { if (options.fail === 'lifecycle') throw new Error('lifecycle failed'); return v.lifecycle; }),
  };
  const exportsService: any = { recordGeneratedExport: jest.fn(async () => { if (options.logFails) throw new Error('log failed'); return { id: 'log1' }; }) };
  return { analytics, exportsService, service: new AnalyticsExportService(analytics, exportsService) };
}
const query: any = { from: '2026-11-01', to: '2026-11-16', ownerId: 'u9', departmentId: 'd9', employeeId: 'u8', leadSource: 'Referral', stages: ['Level 2'] };

describe('WP-17 analytics export (decision D4)', () => {
  it('removes every internal id, at any depth, and keeps names and figures (including hidden money as null)', () => {
    const out: any = stripInternalIds({ id: 'x', filters: { ownerId: 'u9', from: '2026-11-01' }, list: [{ personId: 'p', personName: 'Uma', value: null }], nested: { deep: { leadId: 'l', company: 'Acme' } } });
    expect(JSON.stringify(out)).not.toMatch(/"(id|ownerId|personId|leadId)"/);
    expect(out).toEqual({ filters: { from: '2026-11-01' }, list: [{ personName: 'Uma', value: null }], nested: { deep: { company: 'Acme' } } });
  });

  it('builds the three views, strips ids from the file, and logs once with safe filters', async () => {
    const { service, exportsService } = setup();
    const result = await service.build(query, { id: 'actor1' });
    const text = result.content.toString('utf8');
    expect(result.fileName).toBe('crm-analytics-2026-11-01-to-2026-11-16.json');
    expect(text).not.toMatch(/"(id|ownerId|personId|leadId|companyId|employeeId|departmentId)"/);
    expect(text).toContain('"companyName": "Acme"');
    expect(text).toContain('"pipelineValue": null');
    expect(JSON.parse(text).generatedAt).toBeTruthy();
    expect(result.rowCount).toBe(3);
    expect(exportsService.recordGeneratedExport).toHaveBeenCalledTimes(1);
    const logged = exportsService.recordGeneratedExport.mock.calls[0][0];
    expect(logged).toMatchObject({ collection: 'analytics', format: 'json', fileName: result.fileName, rowCount: 3, actorId: 'actor1' });
    expect(logged.filters).toEqual({ from: '2026-11-01', to: '2026-11-16', leadSource: 'Referral', stages: ['Level 2'], ownerFiltered: true, departmentFiltered: true, employeeFiltered: true });
    expect(JSON.stringify(logged)).not.toMatch(/u9|d9|u8/);
  });

  it.each(['overview', 'managers', 'lifecycle'] as const)('a failing %s view leaves no log and no file', async (fail) => {
    const { service, exportsService } = setup({ fail });
    await expect(service.build(query, { id: 'a' })).rejects.toThrow('failed');
    expect(exportsService.recordGeneratedExport).not.toHaveBeenCalled();
  });

  it('a failing log write fails the download', async () => {
    const { service } = setup({ logFails: true });
    await expect(service.build(query, { id: 'a' })).rejects.toThrow('log failed');
  });

  it('keeps the file name safe for a full timestamp input', async () => {
    const { service } = setup();
    const result = await service.build({ ...query, from: '2026-11-01T00:00:00.000Z', to: '../../etc' }, { id: 'a' });
    expect(result.fileName).toMatch(/^crm-analytics-[0-9-]*-to-[0-9-]*\.json$/);
    expect(result.fileName).toContain('2026-11-01');
  });
});

describe('WP-17 export route', () => {
  it('requires analytics.view and sends an attachment with exposed name, no caching and nosniff', async () => {
    const classRequirements = (Reflect.getMetadata(SALES_CRM_REQUIREMENTS, AnalyticsController) ?? []).flatMap((i: any) => i.actions ?? []);
    expect(classRequirements).toContain('analytics.view');
    const exporter: any = { build: jest.fn(async () => ({ fileName: 'crm-analytics-a-to-b.json', content: Buffer.from('{}'), rowCount: 0 })) };
    const headers: Record<string, string> = {}; const sent: Buffer[] = [];
    const response: any = { setHeader: (n: string, v: string) => { headers[n] = v; }, send: (b: Buffer) => sent.push(b) };
    await new AnalyticsController({} as any, exporter).export(query, { id: 'u' }, response);
    expect(headers['Content-Type']).toBe('application/json; charset=utf-8');
    expect(headers['Content-Disposition']).toBe('attachment; filename="crm-analytics-a-to-b.json"');
    expect(headers['Access-Control-Expose-Headers']).toBe('Content-Disposition');
    expect(headers['Cache-Control']).toBe('private, no-store');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(sent).toHaveLength(1);
  });
});
