import { buildChecks, issueText, monthIndex, nameChecks } from './asset-checks';

const asDate = (v: unknown) => { const s = String(v ?? '').trim(); if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null; const d = new Date(`${s.slice(0, 10)}T00:00:00Z`); return Number.isNaN(d.getTime()) ? null : d; };
const money = (v: unknown) => { const s = String(v ?? '').trim(); if (!s) return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const read = { asDate, money };

describe('asset To check list', () => {
  it('leaves out layout: headings, titles, totals, helper tables and stray letters', () => {
    expect(issueText('Heading: A5=Asset ID; B5=Asset type')).toBeNull();
    expect(issueText('Repeated heading: A45=Date')).toBeNull();
    expect(issueText('Section title, repeated heading or total: I11=Total; J11=3549')).toBeNull();
    expect(issueText('Section title, note or filter metadata: A1=New Laptop Details')).toBeNull();
    expect(issueText('Unmapped N7 (no matching heading): PC')).toBeNull();
    expect(issueText('Unmapped O19 (no matching heading): m')).toBeNull();
    expect(issueText('Unmapped O3 (no matching heading): Update done')).toBeNull();
    expect(issueText('Unmapped G1 (no matching heading): JAN; Unmapped I1 (no matching heading): 1')).toBeNull();
    expect(issueText('No matching record fields; auxiliary data or note: G10=OCT; I10=10')).toBeNull();
  });

  it('keeps notes that ask HR to do something, in plain words', () => {
    expect(issueText('Section title, note or filter metadata: M2=Snehal return form Signature pending ')).toBe('Note in the sheet: "Snehal return form Signature pending"');
    expect(issueText('Unmapped N221 (no matching heading): damaged')).toBe('Note beside the row: "damaged"');
    expect(issueText('Unmapped K28 (no matching heading): 2026-08-06; Unmapped L28 (no matching heading): Phone and SIM Submitted')).toBe('Note beside the row: "Phone and SIM Submitted"');
  });

  it('ties an AI note to the asset and person of the row it came from', () => {
    const sheets = [{ key: 'MASTER', name: 'ASSET MASTER SHEET', rows: [{ __row: 2, __srcSheet: 'Asset Master Sheet', __srcRow: '221', 'Asset ID': 'H-09', 'Current Employee': 'Swayam' }] }];
    const [c] = buildChecks(sheets, [{ sheet: 'Asset Master Sheet', row: '221', problem: 'Unmapped N221 (no matching heading): damaged' }], read);
    expect(c).toMatchObject({ source: 'AI', sheet: 'Asset Master Sheet', row: '221', assetCode: 'H-09', person: 'Swayam', text: 'Note beside the row: "damaged"' });
  });

  it('Apex checks: Yes/No values, a rent listed twice, recharge months', () => {
    const sheets = [
      { key: 'ALLOCATION', name: 'A', rows: [{ __row: 2, 'Asset ID': 'L-43', 'Employee Name': 'Prince', 'Returned?': 'NA' }, { __row: 3, 'Asset ID': 'L-1', 'Returned?': 'Returned' }] },
      { key: 'RENT', name: 'R', rows: [
        { __row: 5, 'Asset ID': 'L-03', Date: '2026-08-01', 'Monthly Rent': '2500' },
        { __row: 86, 'Asset ID': 'L-03', Date: '2026-08-01', 'Monthly Rent': '2500' },
      ] },
      { key: 'RECHARGE', name: 'C', rows: [
        { __row: 8, Number: '81', Month: 'MAY', 'Last Recharge Date': '2026-05-21', Amount: '489' },
        { __row: 20, Number: '81', Month: 'JUNE', 'Last Recharge Date': '2026-05-21', Amount: '0' },
        { __row: 73, Number: '92', Month: 'AUGUST', 'Last Recharge Date': '2026-09-29', Amount: '354' },
        { __row: 86, Number: '92', Month: 'September', 'Last Recharge Date': '2026-09-29', Amount: '354' },
        { __row: 92, Number: '93', Month: 'Oactober', 'Last Recharge Date': '2026-10-14', Amount: '349' },
      ] },
    ];
    const texts = buildChecks(sheets, [], read).map((c) => `${c.row}: ${c.text}`);
    expect(texts).toEqual([
      '2: Returned says "NA", not Yes or No. Apex read it as No.',
      '86: Rent for L-03, August 2026 is listed twice (rows 5 and 86). Delete one in the sheet.',
      '73: 92: Month says "AUGUST", but the recharge date is 29 Sept 2026. Apex filed it under September 2026.',
      '86: The recharge of 92 on 29 Sept 2026 (₹354) is listed twice: row 73 (Month AUGUST) and this row (Month September). Delete one in the sheet.',
      '92: Month "Oactober" is not a month name (from this row on). Correct it in the sheet.',
    ]);
  });

  it('a Current Status Apex does not know goes to To check (the person was not assigned); an empty one does not', () => {
    const sheets = [{ key: 'MASTER', name: 'ASSET MASTER SHEET', rows: [
      { __row: 2, 'Asset ID': 'L-01', 'Current Employee': 'Asha Rix', 'Current Status': 'Pending' },
      { __row: 3, 'Asset ID': 'L-02', 'Current Employee': 'Imran Nullname', 'Current Status': '' },
      { __row: 4, 'Asset ID': 'L-03', 'Current Employee': 'Niraj Unlisted', 'Current Status': 'Not active' },
    ] }];
    const out = buildChecks(sheets, [], read);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ source: 'APEX', assetCode: 'L-01', person: 'Asha Rix', text: 'Current Status says "Pending". Use one of: With employee, Available, In repair, Reserved, Returned to vendor, Scrapped. L-01 was not given to Asha Rix.' });
  });

  it('With employee with no name, a person on an In repair row, and two rows that disagree all go to To check', () => {
    const sheets = [{ key: 'MASTER', name: 'ASSET MASTER SHEET', rows: [
      { __row: 2, 'Asset ID': 'L-01', 'Current Employee': '', 'Current Status': 'With employee' },
      { __row: 3, 'Asset ID': 'L-02', 'Current Employee': 'Asha Rix', 'Current Status': 'In repair' },
      { __row: 4, 'Asset ID': 'L-03', 'Current Employee': 'Imran Nullname', 'Current Status': 'Active' },
      { __row: 5, 'Asset ID': 'L-03', 'Current Employee': '', 'Current Status': 'Available' },
      { __row: 6, 'Asset ID': 'L-04', 'Current Employee': '', 'Current Status': 'Scrapped' },
    ] }];
    expect(buildChecks(sheets, [], read).map((c) => c.text)).toEqual([
      'Current Status says "With employee", but Current Employee is empty. L-01 was not given to anyone.',
      'Current Status says "In repair", so L-02 was not given to Asha Rix. If Asha Rix has it, set Current Status to With employee.',
      'Current Status says "Available", but another row says Imran Nullname has L-03. Apex kept Imran Nullname as the holder.',
    ]);
  });

  it('the same item gets the same key, so a second import does not add it again', () => {
    const sheets = [{ key: 'RENT', name: 'R', rows: [{ __row: 5, 'Asset ID': 'L-03', Date: '2026-08-01', 'Monthly Rent': '1', 'Paid?': 'Pending' }] }];
    expect(buildChecks(sheets, [], read)[0].key).toBe(buildChecks(sheets, [], read)[0].key);
  });

  it('reads month names', () => {
    expect([monthIndex('Sept'), monthIndex('AUGUST'), monthIndex('aug'), monthIndex('Oactober'), monthIndex('PC')]).toEqual([8, 7, 7, null, null]);
  });
});

describe('asset To check list: Excel uploaded without an AI', () => {
  const sheets = [
    {
      key: 'MASTER', name: 'Asset Master Sheet',
      unknownColumns: [{ heading: 'Insurance No.', row: 3, values: 3 }],
      rows: [
        { __row: 5, 'Asset ID': 'T-02', 'Purchase/Issue Date': '04/05/2026', 'Purchase Cost': '₹1,200' },
        { __row: 8, 'Asset ID': 'T-03', 'Brand/Model': 'Logitech', 'Purchase/Issue Date': '12 Oactober 2026' },
        { __row: 11, 'Asset ID': 'T-06', 'Purchase/Issue Date': 'NA', 'Purchase Cost': 'NA' },
        { __row: 12, 'Asset ID': 'T-03', 'Brand/Model': 'Logitech', 'Purchase/Issue Date': '12 Oactober 2026' },
        { __row: 13, 'Asset ID': 'T-07', 'Current Employee': 'Old Holder', __notes: ['keys not working', '2026-12-02'] },
        { __row: 14, 'Asset ID': 'T-07', 'Current Employee': 'New Holder' },
      ],
    },
  ];
  const texts = buildChecks(sheets, [], read).map((c) => `${c.row}: ${c.text}`);

  it('lists unclear dates, misspelt months and NA, and never a ₹ amount it could read', () => {
    expect(texts).toContain('5: Purchase/Issue Date "04/05/2026" could be 4 May 2026 or 5 Apr 2026. Apex left it empty; write the date with the month as a word, such as 4-May-2026.');
    expect(texts).toContain('8: Purchase/Issue Date "12 Oactober 2026": "Oactober" is not a month. Apex left it empty; write the date with the month as a word, such as 4-May-2026.');
    expect(texts).toContain('11: Purchase/Issue Date says "NA". Apex left it empty.');
    expect(texts).toContain('11: Purchase Cost says "NA", not an amount. Apex left it empty.');
    expect(texts.some((t) => t.startsWith('5: Purchase Cost'))).toBe(false);
  });

  it('lists a row typed twice, but not the same asset with a new holder (HR history)', () => {
    expect(texts).toContain('12: T-03 is typed twice on Asset Master Sheet (rows 8 and 12). Apex counted it once; delete one in the sheet.');
    expect(texts.some((t) => t.startsWith('14:'))).toBe(false);
  });

  it('lists a note beside a row (not a bare date) and a column Apex does not know', () => {
    expect(texts).toContain('13: Note beside the row: "keys not working"');
    expect(texts).toContain('3: Column "Insurance No." is not an Apex column, so it was left out (3 rows have a value). Add it to Inventory by hand if it is needed.');
  });
});

describe('asset To check list: the AI words layout its own way', () => {
  it('drops titles, heading rows, totals and date doubts (Apex checks dates), and lists an unknown column once', () => {
    expect(issueText('Section title: ASSET MASTER SHEET - TECHNOEDGE')).toBeNull();
    expect(issueText('Section title: TechnEdge')).toBeNull();
    expect(issueText('Column heading row')).toBeNull();
    expect(issueText('Total row')).toBeNull();
    expect(issueText('Unrecognized Purchase/Issue Date: 12 Oactober 2026')).toBeNull();
    expect(issueText('Unmapped column Insurance No.: INS-7781')).toBeNull();
    expect(issueText('Ambiguous Purchase/Issue Date: 04/05/2026; Unmapped column Insurance No.: INS-7782')).toBeNull();
    expect(issueText('Column heading row; unmapped headings: Insurance No.')).toBe('Column "Insurance No." is not an Apex column, so it was left out.');
    expect(issueText('Unmapped column N: keys not working, sent to vendor 2 Dec')).toBe('Note beside the row: "keys not working, sent to vendor 2 Dec"');
  });
});

describe('asset To check list: names Apex could not tie to one person', () => {
  const sheets = [
    { key: 'MASTER', name: 'M', rows: [
      { __row: 9, 'Asset ID': 'T-04', 'Current Status': 'With employee', 'Current Employee': 'Aniket Phapley' },
      { __row: 10, 'Asset ID': 'T-05', 'Current Status': 'With employee', 'Current Employee': 'Tejas' },
      { __row: 11, 'Asset ID': 'T-08', 'Current Status': 'Not Active', 'Current Employee': 'Left Before Apex' },
    ] },
    { key: 'ALLOCATION', name: 'A', rows: [
      { __row: 3, 'Asset ID': 'T-01', 'Employee Name': 'Asha', 'Employee ID': 'OWN9999' },
      { __row: 4, 'Asset ID': 'T-01', 'Employee Name': 'Asha', 'Employee ID': 'OWN9999' },
    ] },
  ];
  const report = { namesNotInApex: { 'Aniket Phapley': 1, 'Left Before Apex': 1 }, ambiguousNames: { Tejas: 2 }, employeeIdsNotInApex: { OWN9999: 2 } };

  it('lists a misspelt name, a first name that fits two people and an unknown ID on their own row; not past holders', () => {
    const texts = nameChecks(sheets, report).map((c) => `${c.sheet} ${c.row}: ${c.text}`);
    expect(texts).toEqual([
      'M 9: "Aniket Phapley" does not match anyone in Apex, so T-04 is not linked to anyone\'s account. Check the spelling, or add the Employee ID.',
      'M 10: "Tejas" fits more than one person in Apex, so T-05 is not linked to anyone\'s account. Add the Employee ID or the full name.',
      'A 3: Employee ID "OWN9999" is not in Apex, so T-01 is not linked to anyone\'s account. Check the ID.',
      'A 4: Employee ID "OWN9999" is not in Apex, so T-01 is not linked to anyone\'s account. Check the ID.',
    ]);
  });

  it('lists an Allocation row typed twice', () => {
    expect(buildChecks(sheets, [], read).map((c) => c.text)).toContain('T-01 is typed twice on A (rows 3 and 4). Apex counted it once; delete one in the sheet.');
  });
});

describe('asset To check list: items from different files', () => {
  it('the same words on the same row for another asset are a new item, not a repeat', () => {
    const sheet = (code: string) => [{ key: 'RENT', name: 'Rent Sheet', rows: [{ __row: 5, 'Asset ID': code, 'Paid?': 'Pending' }] }];
    const [hr] = buildChecks(sheet('L-03'), [], read);
    const [trap] = buildChecks(sheet('TRAP-04'), [], read);
    expect(hr.text).toBe(trap.text);
    expect(hr.key).not.toBe(trap.key);
  });
});
