/** The shared analytics CSV rule (src/common/analytics/safe-csv.ts). */
import { safeCsvCell, toCsv } from '../../src/common/analytics/safe-csv';
import { EXCLUDED_DEPARTMENT_NAMES, notExcludedDepartmentWhere } from '../../src/common/analytics/excluded-departments';
import { EXCLUDED_DEPARTMENT_NAMES as HR_LIST } from '../../src/modules/platform/hr-analytics/hr-scope.constants';

describe('safe CSV', () => {
  it('a cell a spreadsheet would run as a formula gets a leading apostrophe', () => {
    for (const s of ['=SUM(A1)', '+1', '-1', '@cmd', '\tx', '\rx']) expect(safeCsvCell(s).replace(/^"/, '').startsWith(`'`)).toBe(true);
    expect(safeCsvCell('Plain name')).toBe('Plain name');
  });

  it('quotes commas, quotes and line breaks; null is empty; numbers stay numbers', () => {
    expect(safeCsvCell('a,b')).toBe('"a,b"');
    expect(safeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(safeCsvCell('two\nlines')).toBe('"two\nlines"');
    expect(safeCsvCell(null)).toBe('');
    expect(safeCsvCell(undefined)).toBe('');
    expect(safeCsvCell(12.5)).toBe('12.5');
    expect(safeCsvCell(-6.5)).toBe('-6.5');
    expect(safeCsvCell('-6.5')).toBe("'-6.5");
  });

  it('builds a BOM-prefixed CRLF file', () => {
    expect(toCsv(['Name', 'Hours'], [['Asha Example', 3], ['=x', null]])).toBe('﻿Name,Hours\r\nAsha Example,3\r\n\'=x,\r\n');
  });
});

describe('Testing department exclusion', () => {
  it('is one shared list, still read by HR Management', () => {
    expect(EXCLUDED_DEPARTMENT_NAMES).toEqual(['Testing']);
    expect(HR_LIST).toBe(EXCLUDED_DEPARTMENT_NAMES);
    expect(notExcludedDepartmentWhere()).toEqual({ OR: [{ departmentId: null }, { department: { is: { name: { notIn: ['Testing'] } } } }] });
  });
});
