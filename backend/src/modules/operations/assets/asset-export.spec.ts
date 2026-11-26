import { BadRequestException } from '@nestjs/common';
import { assetExportWorkbook } from './asset-export';

const values = (row: any) => (row.values as unknown[]).slice(1);

describe('Inventory export', () => {
  it('writes the Registry with the person holding each asset and readable values', () => {
    const { workbook, fileName } = assetExportWorkbook('registry', [{
      assetCode: 'L-01', assetType: { name: 'LAPTOP' }, brandModel: 'DELL', specification: 'i5/16GB', modelNumber: 'G155530',
      ownership: 'OWNED', vendorName: 'TL', acquisitionDate: '2026-04-27T00:00:00.000Z', vendorReturnDate: null,
      purchaseCost: '52000', monthlyRent: null, status: 'ALLOCATED',
      employeeCode: 'OWN0012', allocations: [{ employeeName: 'Rajashree Solanki', fromDate: '2026-05-02T00:00:00.000Z', branch: 'PL.COM' }],
    }], new Date('2026-11-26T10:00:00Z'));

    const sheet = workbook.getWorksheet('Asset Registry')!;
    expect(fileName).toBe('apex-inventory-registry-2026-11-26.xlsx');
    expect(values(sheet.getRow(1))).toEqual(['Asset ID', 'Type', 'Brand / Model', 'Specification', 'Model No.', 'Owned / Rent', 'Vendor', 'Purchase / Intake', 'Current Employee', 'Employee ID', 'Issued On', 'Branch', 'Vendor Return', 'Purchase Cost', 'Monthly Rent', 'Status']);
    const row = sheet.getRow(2);
    expect(row.getCell(1).value).toBe('L-01');
    expect(row.getCell(2).value).toBe('LAPTOP');
    expect(row.getCell(6).value).toBe('Owned');
    expect(row.getCell(8).value).toEqual(new Date('2026-04-27T00:00:00.000Z'));
    expect(row.getCell(9).value).toBe('Rajashree Solanki');
    expect(row.getCell(10).value).toBe('OWN0012');
    expect(row.getCell(12).value).toBe('PL.COM');
    expect(row.getCell(14).value).toBe(52000);
    expect(row.getCell(15).value).toBeNull();
    expect(row.getCell(16).value).toBe('Allocated');
    // No internal IDs or raw database fields.
    expect(values(sheet.getRow(1))).not.toContain('id');
  });

  it('shows a free asset with no employee', () => {
    const { workbook } = assetExportWorkbook('registry', [{ assetCode: 'M-37', brandModel: 'HP', status: 'AVAILABLE', allocations: [] }]);
    const row = workbook.getWorksheet('Asset Registry')!.getRow(2);
    expect(row.getCell(9).value).toBeNull();
    expect(row.getCell(10).value).toBeNull();
    expect(row.getCell(16).value).toBe('Available');
  });

  it('writes allocations with the asset ID and the employee', () => {
    const { workbook } = assetExportWorkbook('allocation-history', [{
      asset: { assetCode: 'L-24', brandModel: 'Lenovo' }, employeeName: 'Aniket Phapale', employeeCode: 'OWN0031', branch: 'Content', fromDate: '2026-04-28', toDate: '2026-08-04',
      returned: true, workflowStatus: 'CLOSED', historyReason: 'Returned more than 3 months ago',
    }]);
    const sheet = workbook.getWorksheet('Allocation History')!;
    expect(values(sheet.getRow(2)).slice(0, 4)).toEqual(['L-24', 'Lenovo', 'Aniket Phapale', 'OWN0031']);
    expect(sheet.getRow(2).getCell(8).value).toBe('Yes');
    expect(sheet.getRow(1).getCell(14).value).toBe('Why in history');
  });

  it('refuses a tab it does not know', () => {
    expect(() => assetExportWorkbook('activity', [])).toThrow(BadRequestException);
  });
});
