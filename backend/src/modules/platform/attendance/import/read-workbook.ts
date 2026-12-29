/**
 * Reads an uploaded .xlsx or .csv into rows of cells, for any import that takes
 * HR's own sheet (attendance, leave balances). Nothing is written.
 */
import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, type Cell } from './import-rows';

/** Every sheet of an .xlsx (or the one sheet of a .csv) as rows of cells. */
export async function readWorkbookSheets(buffer: Buffer, fileName: string): Promise<Array<{ name: string; grid: Cell[][] }>> {
  if (buffer.byteLength > MAX_IMPORT_BYTES) {
    throw new BadRequestException(
      `That file is larger than ${Math.round(MAX_IMPORT_BYTES / 1024 / 1024)} MB. Split it into smaller uploads.`,
    );
  }
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.csv')) return [{ name: 'Sheet 1', grid: readCsvGrid(buffer) }];
  if (!lower.endsWith('.xlsx')) {
    throw new BadRequestException('Upload an .xlsx or .csv file. Older .xls and macro-enabled .xlsm are not supported.');
  }
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as any, { ignoreNodes: ['dataValidations'] } as any);
  } catch {
    throw new BadRequestException('That file could not be opened as a spreadsheet.');
  }
  const sheets = wb.worksheets.map((sheet) => {
    const grid: Cell[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      if (row.number > MAX_IMPORT_ROWS + 50) return;
      const cells: Cell[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        const v: any = cell.value;
        // exceljs leaves a formula's result out of cell.value when it is 0 or empty; cell.result keeps it.
        const formula = v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v);
        cells[col - 1] = formula ? ((cell.result ?? null) as Cell) : (v as Cell);
      });
      grid[row.number - 1] = cells;
    });
    for (let i = 0; i < grid.length; i += 1) if (!grid[i]) grid[i] = [];
    return { name: sheet.name, grid };
  });
  if (!sheets.length) throw new BadRequestException('The workbook has no sheets.');
  return sheets;
}

/** RFC 4180 enough for a file Excel produced: quoted fields, doubled quotes. */
export function readCsvGrid(buffer: Buffer): Cell[][] {
  // Strip a UTF-8 BOM, which Excel writes and which would otherwise become
  // part of the first header cell and break header detection.
  const content = buffer.toString('utf8').replace(/^﻿/, '');
  const grid: Cell[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (quoted) {
      if (ch === '"') {
        if (content[i + 1] === '"') { field += '"'; i += 1; }
        else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ',') { row.push(field); field = ''; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && content[i + 1] === '\n') i += 1;
      row.push(field);
      grid.push(row);
      row = [];
      field = '';
      if (grid.length > MAX_IMPORT_ROWS + 50) break;
      continue;
    }
    field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); grid.push(row); }

  return grid;
}
