import * as ExcelJS from 'exceljs';
import { AssetWorkbookService } from './asset-workbook.service';

/**
 * HR's master sheet has a dropdown list down to Excel's last row (L232:L1048576).
 * Reading it must not expand that list cell by cell: on staging that used ~160 MB
 * and crashed the server ("Network Error" on import).
 */
describe('Asset workbook reading', () => {
  it('reads a sheet with a dropdown down to the last Excel row without the memory blow-up', async () => {
    const source = new ExcelJS.Workbook();
    const ws = source.addWorksheet('Asset Master Sheet');
    ws.addRow(['Asset ID', 'Asset Type', 'Brand/Model', 'Current Status', 'Current Employee']);
    ws.addRow(['L-01', 'LAPTOP', 'DELL', 'ACTIVE', 'Rajashree Solanki']);
    (ws as any).dataValidations.add('D3:D1048576', { type: 'list', allowBlank: true, formulae: ['"ACTIVE,NON ACTIVE"'] });
    const buffer = Buffer.from(await source.xlsx.writeBuffer());

    global.gc?.();
    const before = process.memoryUsage().heapUsed;
    const { parsed } = await (new AssetWorkbookService({} as any) as any).read({ originalname: 'master.xlsx', buffer });
    const grown = process.memoryUsage().heapUsed - before;

    expect(parsed[0].rows).toEqual([expect.objectContaining({ 'Asset ID': 'L-01', 'Current Employee': 'Rajashree Solanki' })]);
    // Expanding the list costs well over 100 MB; skipping it costs a few MB.
    expect(grown).toBeLessThan(80 * 1024 * 1024);
  });
});
