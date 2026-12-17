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
    ws.addRow(['L-01', 'LAPTOP', 'DELL', 'ACTIVE', 'Rekha Sampledas']);
    (ws as any).dataValidations.add('D3:D1048576', { type: 'list', allowBlank: true, formulae: ['"ACTIVE,NON ACTIVE"'] });
    const buffer = Buffer.from(await source.xlsx.writeBuffer());

    global.gc?.();
    const before = process.memoryUsage().heapUsed;
    const { parsed } = await (new AssetWorkbookService({} as any) as any).read({ originalname: 'master.xlsx', buffer });
    const grown = process.memoryUsage().heapUsed - before;

    expect(parsed[0].rows).toEqual([expect.objectContaining({ 'Asset ID': 'L-01', 'Current Employee': 'Rekha Sampledas' })]);
    // Expanding the list costs well over 100 MB; skipping it costs a few MB.
    expect(grown).toBeLessThan(80 * 1024 * 1024);
  });
});

describe('Asset workbook reading: a messy sheet', () => {
  it('skips the title and TOTAL rows, reads past blank rows, keeps IDs, and keeps side notes and unknown columns', async () => {
    const source = new ExcelJS.Workbook();
    const ws = source.addWorksheet('Asset Master Sheet');
    ws.getCell('A1').value = 'ASSET MASTER SHEET';
    ws.mergeCells('A1:F1');
    ws.addRow([]);
    ws.addRow(['Asset ID', 'Asset Type', 'Brand/Model', 'Purchase Cost', 'Employee ID', 'Insurance No.']);
    ws.addRow(['T-01', 'Laptop', 'Dell', '₹45,000', 'OWN0049', 'INS-1']);
    ws.addRow([]);
    ws.addRow([]);
    ws.addRow(['T-02', 'Mouse', 'Logitech', 800, '', 'INS-2', 'keys not working']);
    ws.addRow(['', '', '', 45800, 'TOTAL', '']);
    const buffer = Buffer.from(await source.xlsx.writeBuffer());

    const { parsed } = await (new AssetWorkbookService({} as any) as any).read({ originalname: 'messy.xlsx', buffer });
    const [sheet] = parsed;
    expect(sheet.rows.map((r: any) => r['Asset ID'])).toEqual(['T-01', 'T-02']);
    expect(sheet.rows[0]['Employee ID']).toBe('OWN0049');
    expect(sheet.rows[1].__notes).toEqual(['keys not working']);
    expect(sheet.unknownColumns).toEqual([{ heading: 'Insurance No.', row: 3, values: 2 }]);
  });
});
