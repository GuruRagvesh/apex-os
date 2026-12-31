import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

/**
 * Inventory → Quick actions → Export: the open tab as an Excel file with the same
 * columns HR sees on screen (names, asset IDs, readable dates and amounts), not raw
 * database fields.
 */
export const EXPORT_SECTIONS = ['registry', 'allocations', 'allocation-history', 'forms', 'requests', 'rentals', 'mobile', 'repairs'] as const;
export type ExportSection = typeof EXPORT_SECTIONS[number];

type Kind = 'text' | 'date' | 'datetime' | 'month' | 'money';
type Column = { header: string; kind?: Kind; width?: number; value: (row: any) => unknown };

const label = (value?: string | null) => value ? value.toLowerCase().split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') : '';
const yesNo = (value: unknown) => (value ? 'Yes' : 'No');

const REQUEST_TYPES: Record<string, string> = {
  ASSET_REQUEST: 'Asset request', ASSET_RETURN: 'Asset return', ASSET_REPLACEMENT: 'Replacement',
  MULTIPLE_ASSETS: 'Multiple assets', ASSET_REPAIR: 'Repair', OFFICE_SUPPLY: 'Office supplies', ASSET_DAMAGE: 'Damage report', OTHER: 'Other',
};
const requestedItems = (row: any) => Array.isArray(row.requestedItems) && row.requestedItems.length
  ? row.requestedItems.map((item: any) => `${item.quantity ?? 1}× ${item.assetType ?? item.assetCode ?? 'Asset'}`).join(', ')
  : row.requestedAssetType ?? row.linkedAssetId ?? '';
const formItem = (item: any) => item.assetCode ?? (item.enteredAssetCode ? `${item.enteredAssetCode} (not in Apex)` : `${label(item.assetTypeName ?? 'Asset')} (not in Apex)`);
const formItems = (form: any) => (form.status === 'CANCELLED' ? form.items : (form.items ?? []).filter((item: any) => item.outcome !== 'CANCELLED')).map(formItem).join(', ');

const ALLOCATION_COLUMNS: Column[] = [
  { header: 'Asset ID', width: 12, value: (x) => x.asset?.assetCode },
  { header: 'Brand / Model', width: 22, value: (x) => x.asset?.brandModel },
  { header: 'Employee', width: 26, value: (x) => x.employeeName },
  { header: 'Employee ID', width: 13, value: (x) => x.employeeCode },
  { header: 'Branch', width: 16, value: (x) => x.branch },
  { header: 'From', kind: 'date', value: (x) => x.fromDate },
  { header: 'To', kind: 'date', value: (x) => x.toDate },
  { header: 'Returned', width: 10, value: (x) => yesNo(x.returned) },
  { header: 'Issue condition', width: 16, value: (x) => x.conditionAtIssue },
  { header: 'Return condition', width: 16, value: (x) => x.conditionAtReturn },
  { header: 'HOD / Manager', width: 22, value: (x) => x.hodManagerName },
  { header: 'Workflow', width: 18, value: (x) => label(x.workflowStatus) },
  { header: 'Remarks', width: 40, value: (x) => x.remarks },
];

const COLUMNS: Record<ExportSection, { title: string; columns: Column[] }> = {
  registry: { title: 'Asset Registry', columns: [
    { header: 'Asset ID', width: 12, value: (x) => x.assetCode },
    { header: 'Type', width: 14, value: (x) => x.assetType?.name },
    { header: 'Brand / Model', width: 22, value: (x) => x.brandModel },
    { header: 'Specification', width: 36, value: (x) => x.specification },
    { header: 'Model No.', width: 18, value: (x) => x.modelNumber },
    { header: 'Owned / Rent', width: 13, value: (x) => label(x.ownership) },
    { header: 'Vendor', width: 16, value: (x) => x.vendorName },
    { header: 'Purchase / Intake', kind: 'date', value: (x) => x.acquisitionDate },
    { header: 'Current Employee', width: 26, value: (x) => x.allocations?.[0]?.employeeName },
    { header: 'Employee ID', width: 13, value: (x) => x.employeeCode },
    { header: 'Issued On', kind: 'date', value: (x) => x.allocations?.[0]?.fromDate },
    { header: 'Branch', width: 16, value: (x) => x.allocations?.[0]?.branch },
    { header: 'Vendor Return', kind: 'date', value: (x) => x.vendorReturnDate },
    { header: 'Purchase Cost', kind: 'money', value: (x) => x.purchaseCost },
    { header: 'Monthly Rent', kind: 'money', value: (x) => x.monthlyRent },
    { header: 'Status', width: 16, value: (x) => label(x.status) },
  ] },
  allocations: { title: 'Allocations & Returns', columns: ALLOCATION_COLUMNS },
  'allocation-history': { title: 'Allocation History', columns: [...ALLOCATION_COLUMNS, { header: 'Why in history', width: 34, value: (x) => x.historyReason }] },
  forms: { title: 'Asset Forms', columns: [
    { header: 'Form ID', width: 14, value: (x) => x.formCode },
    { header: 'Purpose', width: 11, value: (x) => (x.purpose === 'ASSIGN' ? 'Assign' : 'Handover') },
    { header: 'Type', width: 10, value: (x) => (x.scope === 'SINGLE' ? 'Single' : 'Multiple') },
    { header: 'Employee', width: 26, value: (x) => x.recipientName },
    { header: 'Employee ID', width: 13, value: (x) => x.recipientEmployeeCode },
    { header: 'Department', width: 18, value: (x) => x.recipientDepartment },
    { header: 'Assets', width: 30, value: formItems },
    { header: 'Sent', kind: 'datetime', value: (x) => x.sentAt },
    { header: 'Sent by', width: 22, value: (x) => x.sentByName },
    { header: 'Status', width: 16, value: (x) => label(x.status) },
  ] },
  requests: { title: 'Requests', columns: [
    { header: 'Ticket ID', width: 14, value: (x) => x.requestCode },
    { header: 'Request Type', width: 16, value: (x) => REQUEST_TYPES[x.requestType] ?? label(x.requestType) },
    { header: 'Raised By', width: 26, value: (x) => x.employeeName },
    { header: 'Department', width: 18, value: (x) => x.department },
    { header: 'Asset(s)', width: 26, value: requestedItems },
    { header: 'Request / Issue', width: 40, value: (x) => x.reason },
    { header: 'Priority', width: 10, value: (x) => label(x.priority) },
    { header: 'Status', width: 14, value: (x) => label(x.status) },
    { header: 'Raised On', kind: 'date', value: (x) => x.createdAt },
  ] },
  rentals: { title: 'Rentals', columns: [
    { header: 'Month', kind: 'month', value: (x) => x.periodMonth },
    { header: 'Asset ID', width: 12, value: (x) => x.asset?.assetCode },
    { header: 'Specific Asset', width: 28, value: (x) => x.asset ? `${x.asset.brandModel}${x.asset.modelNumber ? ` · ${x.asset.modelNumber}` : ''}` : '' },
    { header: 'Ownership', width: 12, value: (x) => label(x.asset?.ownership) },
    { header: 'Vendor', width: 16, value: (x) => x.vendorName },
    { header: 'Employee', width: 26, value: (x) => x.employeeName },
    { header: 'Branch', width: 16, value: (x) => x.branch },
    { header: 'Monthly Rent', kind: 'money', value: (x) => x.monthlyRent },
    { header: 'Approved By', width: 22, value: (x) => x.approvedBy },
    { header: 'Paid', width: 8, value: (x) => yesNo(x.paid) },
  ] },
  mobile: { title: 'Mobile & SIM', columns: [
    { header: 'Employee', width: 26, value: (x) => x.employeeName },
    { header: 'Branch', width: 16, value: (x) => x.branch },
    { header: 'Model', width: 18, value: (x) => x.model },
    { header: 'SIM Provider', width: 13, value: (x) => x.simProvider },
    { header: 'Assigned Number', width: 16, value: (x) => x.phoneNumber },
    { header: 'Plan', width: 12, value: (x) => x.plan },
    { header: 'Amount', kind: 'money', value: (x) => x.amount },
    { header: 'Last Recharge', kind: 'date', value: (x) => x.lastRechargeDate },
    { header: 'Due Date', kind: 'date', value: (x) => x.dueDate },
    { header: 'Status', width: 12, value: (x) => label(x.status) },
  ] },
  repairs: { title: 'Repairs', columns: [
    { header: 'Asset ID', width: 12, value: (x) => x.asset?.assetCode ?? 'Unmatched' },
    { header: 'Company / Brand', width: 22, value: (x) => x.brand },
    { header: 'Specification', width: 34, value: (x) => x.specification },
    { header: 'Issues', width: 40, value: (x) => x.issues },
    { header: 'Repair Date', kind: 'date', value: (x) => x.repairingDate },
    { header: 'Vendor', width: 16, value: (x) => x.repairVendor },
    { header: 'Cost', kind: 'money', value: (x) => x.finalCost ?? x.estimatedCost },
    { header: 'Status', width: 14, value: (x) => label(x.status) },
  ] },
};

const FORMAT: Partial<Record<Kind, string>> = { date: 'dd-mmm-yyyy', datetime: 'dd-mmm-yyyy hh:mm', month: 'mmm-yyyy', money: '"₹"#,##0.00' };
const WIDTH: Partial<Record<Kind, number>> = { date: 14, datetime: 18, month: 11, money: 14 };

const cellValue = (kind: Kind, value: unknown) => {
  if (value === null || value === undefined || value === '') return null;
  if (kind === 'money') { const n = Number(value); return Number.isFinite(n) ? n : null; }
  if (kind === 'date' || kind === 'datetime' || kind === 'month') {
    const d = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return String(value);
};

export const isExportSection = (value: unknown): value is ExportSection => EXPORT_SECTIONS.includes(value as ExportSection);

/** The workbook for one Inventory tab. */
export function assetExportWorkbook(section: string, rows: any[], generatedAt = new Date()): { workbook: ExcelJS.Workbook; fileName: string } {
  if (!isExportSection(section)) throw new BadRequestException('This tab cannot be exported.');
  const { title, columns } = COLUMNS[section];
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Apex OS';
  workbook.created = generatedAt;
  const sheet = workbook.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns.map((column) => ({
    header: column.header,
    width: column.width ?? WIDTH[column.kind ?? 'text'] ?? 16,
    style: FORMAT[column.kind ?? 'text'] ? { numFmt: FORMAT[column.kind ?? 'text'] } : {},
  }));
  for (const row of rows) sheet.addRow(columns.map((column) => cellValue(column.kind ?? 'text', column.value(row))));

  const header = sheet.getRow(1);
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2F64' } };
    cell.alignment = { vertical: 'middle' };
  });
  sheet.eachRow((row, index) => { if (index > 1) row.alignment = { vertical: 'top', wrapText: true }; });
  if (rows.length) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length } };

  const day = generatedAt.toISOString().slice(0, 10);
  return { workbook, fileName: `apex-inventory-${section}-${day}.xlsx` };
}
