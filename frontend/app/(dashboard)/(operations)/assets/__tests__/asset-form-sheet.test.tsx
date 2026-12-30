// Two React copies in the repo: point the code under test at the root one. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/** The company's asset form: the one form HR previews, the employee signs and everyone prints. Synthetic data only. */
import { render, screen } from '@testing-library/react';
import { AssetFormSheet, sheetFromForm, sheetPages, titleCase, type SheetRow } from '../asset-form-sheet';
import type { AssetForm, AssetFormItem } from '../asset-form-shared';

const row = (n: number): SheetRow => ({ type: 'LAPTOP', assetCode: `L-${n}`, brandModel: 'Example 14', serialNumber: `SN-${n}`, ownership: 'Company', condition: 'Good' });
const item = (over: Partial<AssetFormItem> = {}) => ({
  id: 'i-1', assetTypeName: 'LAPTOP', assetCode: 'L-1', enteredAssetCode: null, brandModel: 'Example 14', serialNumber: 'SN-1', ownership: 'OWNED', entityName: 'Company',
  conditionAtIssue: 'Good', employeeCondition: null, verifiedCondition: null, outcome: null, ...over,
}) as AssetFormItem;
const form = (over: Partial<AssetForm> = {}) => ({
  id: 'f-1', formCode: 'AF-1', purpose: 'ASSIGN', scope: 'SINGLE', status: 'SENT', recipientName: 'Asha Testname', recipientEmployeeCode: 'TE-1', recipientDepartment: 'Design',
  recipientDesignation: 'Designer', recipientManager: 'Mina Testname', enteredName: null, enteredEmployeeCode: null, enteredDepartment: null, enteredDesignation: null, enteredManager: null,
  issuedByName: null, issuedDate: null, sentByName: 'Hema Testname', sentAt: '2026-12-22T05:00:00.000Z', acknowledgementText: null, verifiedAt: null, verifiedByName: null, adminRemark: null,
  signatureMethod: null, signedAt: null, items: [item()], ...over,
}) as AssetForm;

describe('sheetPages', () => {
  it.each([[0, [0]], [8, [8]], [9, [9, 0]], [21, [21, 0]], [25, [21, 4]]])('%i assets', (count, sizes) => {
    const rows = Array.from({ length: count }, (_, i) => row(i + 1));
    expect(sheetPages(rows).map((page) => page.length)).toEqual(sizes);
    expect(sheetPages(rows).flat()).toEqual(rows);
  });
  it('long names take more room, so fewer fit with the signatures', () => {
    const long = { ...row(1), brandModel: 'Lenovo ThinkPad E14 Gen 5 i5 16GB 512GB SSD' };
    expect(sheetPages(Array(4).fill(long)).map((page) => page.length)).toEqual([4]);
    expect(sheetPages(Array(12).fill(long)).map((page) => page.length)).toEqual([9, 3]);
  });
  it('a long form keeps every asset numbered and one signature block', () => {
    render(<AssetFormSheet data={{ ...sheetFromForm(form(), { company: 'Example Org' }), rows: Array.from({ length: 25 }, (_, i) => row(i + 1)) }} />);
    expect(screen.getByText('L-25')).toBeInTheDocument();
    expect(screen.getByText('25', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getAllByText('4. Signatures')).toHaveLength(1);
    expect(screen.getByText('AF-1 · Page 1 of 2')).toBeInTheDocument();
    expect(screen.getByText('AF-1 · Page 2 of 2')).toBeInTheDocument();
  });
});

describe('sheetFromForm', () => {
  it('the form number sits with the employee details, right after the reporting manager', () => {
    render(<AssetFormSheet data={sheetFromForm(form(), { company: 'Example Org' })} />);
    expect(screen.getByText('Reporting manager:').parentElement!.nextElementSibling).toHaveTextContent('Form number:AF-1');
  });
  it('a sent form shows the person, the held asset and the form code', () => {
    render(<AssetFormSheet data={sheetFromForm(form(), { company: 'Example Org', live: { acknowledgement: 'I agree.' } })} />);
    for (const text of ['ASSET ISSUANCE FORM', 'AF-1', 'Example Org', 'L-1', 'SN-1', 'TE-1', 'I agree.']) expect(screen.getByText(text)).toBeInTheDocument();
  });
  it('what is being typed shows at once, over what the profile says', () => {
    const data = sheetFromForm(form(), { company: 'Example Org', live: { name: 'Asha T', rows: [{ ...row(9), type: 'Screen connection cord', assetCode: null }] } });
    render(<AssetFormSheet data={data} />);
    expect(screen.getAllByText('Asha T').length).toBeGreaterThan(0);
    expect(screen.getByText('Screen connection cord')).toBeInTheDocument();
    expect(screen.queryByText('L-1')).toBeNull();
  });
  it('a signed form shows the words and the signature that were recorded', () => {
    const data = sheetFromForm(form({ acknowledgementText: 'The older wording.', signatureMethod: 'TYPED', enteredName: 'Asha Testname', signedAt: '2026-12-22T06:00:00.000Z' }), { company: 'Example Org' });
    expect(data).toMatchObject({ acknowledgement: 'The older wording.', employeeSign: { typed: 'Asha Testname', date: '22 Dec 2026' } });
  });
  it('a return that HR checked in fills the HR box', () => {
    const data = sheetFromForm(form({ purpose: 'HANDOVER', status: 'COMPLETED', verifiedAt: '2026-12-22T06:00:00.000Z', verifiedByName: 'Hema Testname', adminRemark: 'Scratch on lid', items: [item({ verifiedCondition: 'Fair' })] }), { company: 'Example Org' });
    render(<AssetFormSheet data={data} />);
    expect(data.office).toEqual(['22 Dec 2026', 'Fair', 'Hema Testname', 'Scratch on lid']);
    expect(screen.getByText('ASSET RETURN FORM')).toBeInTheDocument();
  });
});

it('titleCase keeps a typed name as typed and tidies the stored types', () => {
  expect(['Screen connection cord', 'HARD DRIVE', 'TEAM_LEAD'].map(titleCase)).toEqual(['Screen connection cord', 'Hard Drive', 'Team Lead']);
});
