import * as ExcelJS from 'exceljs';
import { AssetWorkbookService } from './asset-workbook.service';
import { assetImportPrompt, csvTemplate, jsonTemplate, readCsv } from './asset-import-formats';

/**
 * The asset import in three formats. A CSV or JSON upload must be read into
 * exactly the same rows as the same data in Excel, so every check and the
 * import itself stay the same. Synthetic people and assets only.
 */
const service = () => new AssetWorkbookService({} as any) as any;
const read = (name: string, content: string | Buffer) => service().read({ originalname: name, buffer: Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8') });
// __srcSheet / __srcRow (where the row came from in HR's sheet) are checked in their own test.
const rowsOf = (parsed: any[], sheet: string) => parsed.find((s) => s.name === sheet)?.rows.map(({ __row, __srcSheet: _s, __srcRow: _r, ...r }: any) => ({ __row, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== '' && v !== undefined)) }));

describe('templates and prompts', () => {
  const sheets = service().templateSheets();

  it('the CSV template is the headings row: Sheet first, every heading once, source columns, Problem', () => {
    const [header] = readCsv(Buffer.from(csvTemplate(sheets)));
    expect(header[0]).toBe('Sheet');
    expect(header.slice(-3)).toEqual(['Source sheet', 'Source row', 'Problem']);
    expect(header.filter((h) => h === 'Asset ID')).toHaveLength(1);
    expect(header).toEqual(expect.arrayContaining(['Brand/Model', 'Employee Name', 'Monthly Rent', 'SIM', 'Issues']));
  });

  it('the JSON template lists every sheet with its headings and empty rows to fill', () => {
    const t = JSON.parse(jsonTemplate(sheets));
    expect(t).toMatchObject({ format: 'apex-asset-import', version: 1, issues: [] });
    expect(Object.keys(t.sheets)).toEqual(sheets.map((s: any) => s.name));
    expect(t.columns['ASSET MASTER SHEET']).toEqual(expect.arrayContaining(['Asset ID', 'Source sheet', 'Source row']));
  });

  it('the Excel template has the source columns on every sheet and an ISSUES sheet', () => {
    const wb: ExcelJS.Workbook = service().template();
    expect(wb.worksheets.map((w) => w.name)).toContain('ISSUES');
    const master = wb.getWorksheet('ASSET MASTER SHEET')!;
    const headings = (master.getRow(1).values as any[]).filter(Boolean);
    expect(headings.slice(-2)).toEqual(['Source sheet', 'Source row']);
  });

  it('each prompt carries the rules and its own output format, and no data', () => {
    const p = { xlsx: assetImportPrompt('xlsx', sheets), csv: assetImportPrompt('csv', sheets), json: assetImportPrompt('json', sheets) };
    for (const text of Object.values(p)) {
      expect(text).toMatch(/Use code/);
      expect(text).toMatch(/Do not guess/);
      expect(text).toMatch(/exactly once/);
      expect(text).toMatch(/yyyy-mm-dd/);
      expect(text).toMatch(/leading zeros/);
      expect(text).toMatch(/cut off/);
      expect(text).toMatch(/ASSET MASTER SHEET: Asset ID/);
    }
    expect(p.xlsx).toMatch(/Excel workbook/);
    expect(p.csv).toMatch(/first column is "Sheet"/);
    expect(p.json).toMatch(/valid JSON/);
  });
});

describe('reading an upload', () => {
  const master = { 'Asset ID': 'L-01', 'Asset Type': 'Laptop', 'Brand/Model': 'Dell, Latitude', 'Owned/Rent': 'Owned', 'Current Status': 'Active', 'Current Employee': 'Test One', 'Employee ID': 'OWN0007' };
  const allocation = { 'From Date': '2026-04-15', 'Asset ID': 'L-01', 'Employee Name': 'Test One', 'Employee ID': 'OWN0007' };

  it('a CSV gives the same rows as Excel; values with commas survive; lines are numbered as in the CSV; ISSUES rows are shown, not imported', async () => {
    const header = ['Sheet', 'Asset ID', 'Asset Type', 'Brand/Model', 'Owned/Rent', 'Current Status', 'Current Employee', 'Employee ID', 'From Date', 'Employee Name', 'Source sheet', 'Source row', 'Problem'];
    const csv = [
      header.join(','),
      'ASSET MASTER SHEET,L-01,Laptop,"Dell, Latitude",Owned,Active,Test One,OWN0007,,,Master,4,',
      'ASSET ALLOCATION SHEET,L-01,,,,,,OWN0007,2026-04-15,Test One,Allocation,9,',
      'ISSUES,,,,,,,,,,Master,12,Date could be 4 May or 5 April',
    ].join('\r\n');
    const { parsed, issues, ignoredSheets } = await read('ai.csv', csv);
    expect(rowsOf(parsed, 'ASSET MASTER SHEET')).toEqual([{ __row: 2, ...master, 'Source sheet': undefined, 'Source row': undefined }].map(({ 'Source sheet': _a, 'Source row': _b, ...r }) => r));
    expect(rowsOf(parsed, 'ASSET ALLOCATION SHEET')).toEqual([{ __row: 3, ...allocation }]);
    // Each row remembers where it came from in HR's own sheet (for the "To check" list).
    expect(parsed.find((x: any) => x.name === 'ASSET MASTER SHEET').rows[0]).toMatchObject({ __srcSheet: 'Master', __srcRow: '4' });
    expect(issues).toEqual([{ sheet: 'Master', row: '12', problem: 'Date could be 4 May or 5 April' }]);
    expect(ignoredSheets).toEqual([]);
  });

  it('a JSON gives the same rows; numbers and empty values are fine; issues are shown', async () => {
    const json = JSON.stringify({ format: 'apex-asset-import', version: 1, sheets: { 'ASSET MASTER SHEET': [{ ...master, 'Purchase Cost': 45000, 'Source sheet': 'Master', 'Source row': '4' }], 'RENT SHEET': [] }, issues: [{ 'Source sheet': 'Rent', 'Source row': '3', Problem: 'Total row left out' }] });
    const { parsed, issues } = await read('ai.json', json);
    expect(rowsOf(parsed, 'ASSET MASTER SHEET')).toEqual([{ __row: 2, ...master, 'Purchase Cost': '45000' }]);
    expect(issues).toEqual([{ sheet: 'Rent', row: '3', problem: 'Total row left out' }]);
  });

  it('a CSV row for one sheet never fills another sheet\'s column (Employee Name is not read as Current Employee)', async () => {
    const csv = 'Sheet,Asset ID,Brand/Model,Current Employee,Employee Name\r\nASSET MASTER SHEET,L-02,HP,Test Two,Someone Else\r\n';
    const { parsed } = await read('ai.csv', csv);
    expect(rowsOf(parsed, 'ASSET MASTER SHEET')).toEqual([{ __row: 2, 'Asset ID': 'L-02', 'Brand/Model': 'HP', 'Current Employee': 'Test Two' }]);
  });

  it('an Excel upload with an ISSUES sheet: the doubts are shown, the sheet is not imported', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('ASSET MASTER SHEET');
    ws.addRow(['Asset ID', 'Asset Type', 'Brand/Model']);
    ws.addRow(['L-03', 'Laptop', 'Lenovo']);
    const is = wb.addWorksheet('ISSUES');
    is.addRow(['Source sheet', 'Source row', 'Problem']);
    is.addRow(['Master', 20, 'Two Asset IDs in one cell']);
    const { parsed, issues, ignoredSheets } = await read('ai.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));
    expect(parsed).toHaveLength(1);
    expect(issues).toEqual([{ sheet: 'Master', row: '20', problem: 'Two Asset IDs in one cell' }]);
    expect(ignoredSheets).toEqual([]);
  });

  it('clear refusals: wrong file type, CSV without a Sheet column or with an empty one, broken JSON, JSON without sheets, an unclosed quote', async () => {
    await expect(read('a.pdf', 'x')).rejects.toThrow(/Excel \(\.xlsx\), CSV \(\.csv\) or JSON/);
    await expect(read('a.csv', 'Asset ID,Brand/Model\r\nL-1,HP')).rejects.toThrow(/"Sheet" column/);
    await expect(read('a.csv', 'Sheet,Asset ID\r\n,L-1')).rejects.toThrow(/line 2: the Sheet column is empty/);
    await expect(read('a.json', '{"sheets": [}')).rejects.toThrow(/JSON could not be read/);
    await expect(read('a.json', '{"rows": []}')).rejects.toThrow(/"sheets" object/);
    await expect(read('a.csv', 'Sheet,Asset ID\r\nASSET MASTER SHEET,"L-1')).rejects.toThrow(/never closed/);
  });
});

describe('fixed choices (16 Dec 2026)', () => {
  it('the Excel template has a drop-down on Current Status, Owned/Rent and the Yes/No columns', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await service().template().xlsx.writeBuffer() as any);
    const listAt = (sheet: string, heading: string) => {
      const ws = wb.getWorksheet(sheet)!;
      let col = 0; ws.getRow(1).eachCell((c, i) => { if (c.value === heading) col = i; });
      return (ws.getCell(2, col) as any).dataValidation;
    };
    expect(listAt('ASSET MASTER SHEET', 'Current Status')).toMatchObject({ type: 'list', formulae: ['"With employee,Available,In repair,Reserved,Returned to vendor,Scrapped"'] });
    expect(listAt('NEW LAPTOP LIST', 'Owned/Rent')).toMatchObject({ type: 'list', formulae: ['"Owned,Rent"'] });
    expect(listAt('NEW LAPTOP LIST', 'Charger')).toMatchObject({ formulae: ['"Yes,No"'] });
    expect(listAt('ASSET ALLOCATION SHEET', 'Returned?')).toMatchObject({ formulae: ['"Yes,No"'] });
    expect(listAt('RENT SHEET', 'Paid?')).toMatchObject({ formulae: ['"Yes,No"'] });
  });

  it('every prompt lists the Current Status words and says to list any other value as a doubt', () => {
    for (const p of Object.values(service().prompts()) as string[]) {
      expect(p).toContain('Current Status = With employee, Available, In repair, Reserved, Returned to vendor, Scrapped');
      expect(p).toContain('Any other value in these columns: keep it as written and list the row in the issues.');
    }
  });

  it('an Excel file filled from the template imports the same words (a template round trip)', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await service().template().xlsx.writeBuffer() as any);
    wb.getWorksheet('ASSET MASTER SHEET')!.getRow(2).values = ['L-01', 'Laptop', 'Dell', '', '', 'Owned', '', '', '', '', '', 'In repair', '', ''];
    const { parsed } = await read('t.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));
    expect(rowsOf(parsed, 'ASSET MASTER SHEET')).toEqual([{ __row: 2, 'Asset ID': 'L-01', 'Asset Type': 'Laptop', 'Brand/Model': 'Dell', 'Owned/Rent': 'Owned', 'Current Status': 'In repair' }]);
  });
});

describe('an empty template, in any format', () => {
  const NO_ROWS = 'The file has headings but no asset rows. Nothing was imported.';
  it('Excel, CSV and JSON templates with no rows all get the same clear message', async () => {
    const sheets = service().templateSheets();
    const xlsx = Buffer.from(await service().template().xlsx.writeBuffer());
    await expect(read('t.xlsx', xlsx)).rejects.toThrow(NO_ROWS);
    await expect(read('t.csv', csvTemplate(sheets))).rejects.toThrow(NO_ROWS);
    await expect(read('t.json', jsonTemplate(sheets))).rejects.toThrow(NO_ROWS);
  });

  it('a JSON with rows under a sheet name Apex does not know is "not recognised", not "empty"', async () => {
    await expect(read('t.json', JSON.stringify({ sheets: { Foo: [{ Bar: 1 }] } }))).rejects.toThrow('This does not look like an asset sheet');
  });
});

describe('found with a real AI-made file (14 Dec 2026)', () => {
  it('a row whose Source sheet is "List of Assets" is still read (the value is data, not a heading)', async () => {
    const json = JSON.stringify({ sheets: { 'LIST OF ASSETS': [{ 'Asset Type': 'LAPTOP', 'Source sheet': 'List of Assets', 'Source row': '1' }, { 'Asset Type': 'MOUSE', 'Source sheet': 'List of Assets', 'Source row': '2' }] } });
    const { parsed } = await read('ai.json', json);
    expect(parsed[0].rows.map((r: any) => r['Asset Type'])).toEqual(['LAPTOP', 'MOUSE']);
  });

  it('a title merged across a whole row of an Excel sheet ("MOBILE - JUNE") is not read as a record', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Recharge Sheet');
    ws.addRow(['EMPLOYEES NAME', 'Branch', 'MODEL', 'SIM', 'NUMBER', 'MONTH']);
    ws.addRow(['Test One', 'Pune', 'Moto', 'Jio', '9000000001', 'JUNE']);
    ws.addRow(['MOBILE - JULY']);
    ws.mergeCells('A3:F3');
    ws.addRow(['Test Two', 'Pune', 'Moto', 'Airtel', '9000000002', 'JULY']);
    const { parsed } = await read('hr.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));
    expect(parsed[0].rows.map((r: any) => r['Employee Name'])).toEqual(['Test One', 'Test Two']);
  });

  it('the prompt asks the AI to fill merged cells, not to list blank rows, formulas or accepted values', () => {
    const text = assetImportPrompt('json', service().templateSheets());
    expect(text).toMatch(/MERGED CELLS: .* write its value on EVERY row it covers/);
    expect(text).toMatch(/Leave out blank rows and do not list them/);
    expect(text).toMatch(/Do not list formulas as doubts/);
    expect(text).toMatch(/Returned\? = Yes, No, Returned or Not Returned/);
    expect(text).toMatch(/merged cells filled/);
  });
});

describe('why an Excel upload could not be opened', () => {
  const { unreadableExcelReason } = require('./asset-import-formats');
  const ole = (extra = '') => Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.from(extra, 'utf16le')]);
  it('names a password, an old .xls, a photo and a damaged file in plain words', () => {
    expect(unreadableExcelReason(ole('EncryptedInfo EncryptedPackage'))).toMatch(/has a password/);
    expect(unreadableExcelReason(ole('Workbook'))).toMatch(/old Excel file \(\.xls\)/);
    expect(unreadableExcelReason(Buffer.from('iVBORw0KGgo=', 'base64'))).toMatch(/not an Excel file/);
    expect(unreadableExcelReason(Buffer.from('PK\u0003\u0004broken'))).toMatch(/may be damaged/);
  });
});
