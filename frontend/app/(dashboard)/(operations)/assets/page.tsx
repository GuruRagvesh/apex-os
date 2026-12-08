'use client';

import { OpenAssetForm } from './waiting-form-dialog';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';
import toast from 'react-hot-toast';
import Link from 'next/link';
import { AlertCircle, Archive, BarChart3, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Download, FileSpreadsheet, History, MoreHorizontal, Package, Plus, UserCheck, RotateCcw, Search, Send, Upload, X } from 'lucide-react';
import { TicketsHero, useConfirmDialog, type HeroTone } from '@apex/shared-ui';
import { SearchableSelect } from '@apex/shared-ui/components/searchable-select';
import { SendAssetFormDialog } from './send-asset-form-dialog';
import { EditRecordDialog, RecordRow, ResolveRecordDialog, Shell } from './record-dialogs';
import { IssuersDialog } from './issuers-dialog';
import { EditRowDialog, EditableSection } from './edit-row-dialog';
import { AssetSummaryDialog, StockLine } from './asset-summary-dialog';
import { AssetForm, AssetFormStatusBadge, formatMoment, itemLabel, liveItems, purposeLabel, signatureMethodLabel } from './asset-form-shared';

type AssetData = { assets: any[]; allocations: any[]; requests: any[]; rentals: any[]; mobile: any[]; repairs: any[]; types: any[]; needsCheck: any[]; imports: any[]; audit: any[]; pendingAssetTickets?: number; stock?: StockLine[] };

/** "Laptop" and "LAPTOP" are one type when filtering. */
const typeKey = (name?: string | null) => String(name ?? '').trim().toUpperCase();



/** An open assignment whose record is unclear until HR confirms it (backend asset-states CHECK_WITH_HR). */
const CHECK_WITH_HR = 'CHECK_WITH_HR';

function AssetCode({ code, unclear, note }: { code?: string; unclear?: boolean; note?: string | null }) {
  if (!unclear) return <>{code ?? '—'}</>;
  return <span className="inline-flex flex-wrap items-center gap-1.5" title={note ?? 'Record unclear. Check with HR.'}>
    <span className="font-semibold text-[var(--danger-text)]">{code}</span>
    <span className="inv-badge inv-tone-red">Check with HR</span>
  </span>;
}
type Tab = 'registry' | 'allocations' | 'forms' | 'requests' | 'rentals' | 'mobile' | 'repairs' | 'activity';
type DataTab = Exclude<Tab, 'forms'>;
/** The API section a tab loads; Allocations & Returns has a History view (returned 3+ months ago, before 1 April 2026, people not in Apex). */
type Section = DataTab | 'allocation-history';
/** What an import would do to assignments (backend asset-workbook-merge MergeReport). */
type AssignmentPreview = {
  created: number; updated: number; closed: number; unchanged: number; statusChanged: number;
  newAssets: string[]; checkWithHr: string[]; keptApexChanges: string[]; skippedAssets: string[];
  namesNotInApex: Record<string, number>; ambiguousNames: Record<string, number>; employeeIdsNotInApex?: Record<string, number>; datesToCheck?: string[]; changes: string[]; notes: string[];
};
type ImportAnalysis = { canImport: boolean; sheets: Array<{ name: string; category: string; rows: number }>; ignoredSheets: string[]; errorCount: number; errors: string[]; assignments?: AssignmentPreview | null };

function PreviewList({ title, items, tone }: { title: string; items: string[]; tone?: 'danger' }) {
  if (!items.length) return null;
  return <details className="rounded-control border border-[var(--border-primary)] bg-[var(--surface-card)] px-3 py-2">
    <summary className={`cursor-pointer text-sm font-semibold ${tone === 'danger' ? 'text-[var(--danger-text)]' : 'text-[var(--text-primary)]'}`}>{title} ({items.length})</summary>
    <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs leading-5 text-[var(--text-secondary)]">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
  </details>;
}

/** Shown before Import: what the workbook will change, what needs HR, and names Apex can't place. */
function AssignmentPreviewPanel({ preview }: { preview: AssignmentPreview }) {
  const names = (list: Record<string, number>) => Object.entries(list).map(([name, rows]) => `${name} · ${rows} ${rows === 1 ? 'row' : 'rows'}`);
  const nothing = !preview.created && !preview.updated && !preview.closed && !preview.statusChanged;
  return <div className="space-y-2 rounded-2xl border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-3">
    <p className="text-sm font-semibold text-[var(--text-primary)]">Assignments</p>
    <p className="text-sm text-[var(--text-secondary)]">{nothing ? `No changes. Apex already matches this workbook (${preview.unchanged} rows).` : `${preview.created} new · ${preview.closed} returned · ${preview.updated} updated · ${preview.unchanged} already the same. Nothing is copied or deleted.`}</p>
    <PreviewList title="Will change" items={preview.changes} />
    <PreviewList title="Check with HR" items={preview.checkWithHr} tone="danger" />
    <PreviewList title="Changed in Apex after the sheet, kept as Apex has them" items={preview.keptApexChanges} />
    <PreviewList title="Employee IDs not in Apex" items={names(preview.employeeIdsNotInApex ?? {})} tone="danger" />
    <PreviewList title="Dates to check (joining / leaving)" items={preview.datesToCheck ?? []} />
    <PreviewList title="Names not in Apex" items={names(preview.namesNotInApex)} />
    <PreviewList title="Names that match more than one account" items={names(preview.ambiguousNames)} tone="danger" />
    <PreviewList title="Skipped (on an open asset form)" items={preview.skippedAssets} />
    <PreviewList title="New assets" items={preview.newAssets} />
    <PreviewList title="Notes about the sheet" items={preview.notes} />
  </div>;
}

const tabs: Array<{ id: Tab; label: string }> = [
  { id: 'registry', label: 'Asset Registry' }, { id: 'allocations', label: 'Allocations & Returns' },
  { id: 'forms', label: 'Asset forms' },
  { id: 'requests', label: 'Requests' },
  { id: 'rentals', label: 'Rentals' }, { id: 'mobile', label: 'Mobile & SIM' },
  { id: 'repairs', label: 'Repairs' },
];

/** Hero tiles (canvas page 18): the stock counts, plus Check with HR in red. */
const INVENTORY_TONES: Record<string, HeroTone> = {
  ALL: { label: 'All assets', text: '#0A1B42', fill: '#FFFFFF', border: '#E3E7EE', dot: '#0A1B42', hint: 'Every asset the company has. Returned to the vendor or scrapped are not counted.' },
  FREE: { label: 'Free', text: '#2E7D4F', fill: '#E9F7EF', border: '#CDEBD8', dot: '#2E7D4F', hint: 'Available: not with anyone, ready to assign.' },
  IN_USE: { label: 'In use', text: '#18468B', fill: '#F0F7FF', border: '#C9D6EA', dot: '#18468B', hint: 'Allocated, or held on an asset form (reserved or return pending).' },
  IN_REPAIR: { label: 'In repair', text: '#977428', fill: '#FFFCEB', border: '#F3E6B3', dot: '#977428', hint: 'Away for repair.' },
  CHECK: { label: 'Check with HR', text: '#B91C1C', fill: '#FDF1F1', border: '#F3C9C9', dot: '#B91C1C', hint: 'Assignments with an unclear record. Check with HR, then Resolve.' },
};

/** Inventory is one shared record: always ask the server, on return to the tab, and every minute while it is open. */
const LIVE_INVENTORY = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true, refetchInterval: 60_000 } as const;
const loadAssetSection = (section: Section) => r<AssetData>(api.get('/assets', { params: { section } }));

const formatDate = (v?: string) => v ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(v)) : '—';
const formatMoney = (v?: string | number) => v === null || v === undefined ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(v));
const valueText = (v: any) => typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v ?? '—';
const importErrorMessage = (error: any) => {
  const payload = error?.response?.data ?? error;
  const detail = payload?.message ?? payload;
  if (Array.isArray(detail?.errors) && detail.errors.length) return detail.errors[0];
  if (Array.isArray(payload?.errors) && payload.errors.length) return payload.errors[0];
  if (typeof detail?.message === 'string') return detail.message;
  if (typeof detail === 'string') return detail;
  return 'The workbook could not be imported. Review the file analysis and try again.';
};

/**
 * Status colours (agreed 2026-11-26): Available green; Allocated / Active assignment blue;
 * Reserved / Return pending sky; In repair yellow; Check with HR red; Scrapped / Returned to vendor grey.
 */
const STATUS_TONE: Record<string, 'green' | 'blue' | 'sky' | 'yellow' | 'red' | 'grey'> = {
  AVAILABLE: 'green', ACTIVE: 'green', PAID: 'green', APPROVED: 'green', COMPLETED: 'green', DONE: 'green', ACCEPTED: 'green',
  ALLOCATED: 'blue', ACTIVE_ASSIGNMENT: 'blue', IN_PROGRESS: 'blue', OPEN: 'blue', SENT: 'blue',
  RESERVED: 'sky', RETURN_PENDING: 'sky', PARTIALLY_ACCEPTED: 'sky',
  IN_REPAIR: 'yellow', SUBMITTED: 'yellow', REPORTED: 'yellow',
  CHECK_WITH_HR: 'red', REJECTED: 'red', LOST: 'red',
};
/** CHECK_WITH_HR → "Check with HR", HIGH → "High". */
const words = (value?: string | null) => {
  if (!value) return '—';
  const text = value.replaceAll('_', ' ').toLowerCase();
  return (text.charAt(0).toUpperCase() + text.slice(1)).replace(/\bhr\b/g, 'HR').replace(/\bsim\b/g, 'SIM');
};

/** Statuses of assets that have left the company (asset-states.ts on the server): no Assign or Repair. */
const LEFT_COMPANY = ['RETURNED_TO_VENDOR', 'SCRAPPED', 'SOLD', 'LOST'];

function Status({ value }: { value?: string }) {
  const label = value || 'UNKNOWN';
  // Held by an open asset form: the form decides what happens next.
  const title = label === 'RESERVED' ? 'On an asset form waiting for the employee' : label === 'RETURN_PENDING' ? 'Handed over; waiting for HR to check it in' : undefined;
  return <span title={title} className={`inv-badge inv-tone-${STATUS_TONE[label] ?? 'grey'}`}>{words(label)}</span>;
}

function Empty({ label, onImport, description }: { label: string; onImport?: () => void; description?: string }) {
  return <div className="flex min-h-[320px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-primary)] bg-[var(--bg-secondary)] p-8 text-center">
    <Archive className="mb-4 h-10 w-10 text-[var(--text-tertiary)]" /><h3 className="font-semibold text-[var(--text-primary)]">No {label} yet</h3>
    <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">{description ?? 'Import the confidential master workbook when it is ready. Apex OS does not create sample or dummy records.'}</p>
    {onImport && <button onClick={onImport} className="apex-btn apex-btn-primary mt-5 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"><Upload className="h-4 w-4" /> Import workbook</button>}
  </div>;
}

/** A click on a row opens it, except clicks on its own buttons and links. */
const openRow = (onRowClick?: (row: any) => void, row?: any) => (event: React.MouseEvent | React.KeyboardEvent) => {
  if (!onRowClick) return;
  if ('key' in event && event.key !== 'Enter') return;
  if ((event.target as HTMLElement).closest('button, a, input, select, textarea, label')) return;
  onRowClick(row);
};

/** Pages of 25 on every tab (agreed 2026-11-26). */
const PAGE_SIZE = 25;

/** Small row buttons (canvas page 18): blue, outline, or red for a destructive step. */
const rowBtn = {
  primary: 'apex-btn apex-btn-primary inline-flex !h-7 items-center gap-1 rounded-[10px] !px-2.5 !text-xs font-semibold',
  outline: 'apex-btn apex-btn-secondary inline-flex !h-7 items-center gap-1 rounded-[10px] !px-2.5 !text-xs font-semibold',
  danger: 'apex-btn inline-flex !h-7 items-center gap-1 rounded-[10px] bg-[#B91C1C] !px-2.5 !text-xs font-semibold text-white hover:bg-[#991818]',
};

/** Two values in one cell: the first bold, the second small and grey underneath. */
function Stack({ top, bottom }: { top?: React.ReactNode; bottom?: React.ReactNode }) {
  return <span className="grid min-w-0"><span className="font-semibold">{top || '—'}</span><span className="text-xs text-[var(--text-secondary)]">{bottom || '—'}</span></span>;
}

function Table({ columns, rows, actions, onRowClick, rowClass }: { columns: Array<{ key: string; label: string; render?: (row: any) => React.ReactNode }>; rows: any[]; actions?: (row: any) => React.ReactNode; onRowClick?: (row: any) => void; rowClass?: (row: any) => string }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  // A new search or filter starts again on page 1.
  useEffect(() => { setPage(1); }, [rows.length]);
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;
  const shown = rows.slice(first, first + PAGE_SIZE);
  return <div className="overflow-hidden rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)]">
    <div className="relative"><div className="inventory-table-scroll max-h-[clamp(24rem,calc(100vh-13rem),48rem)] overflow-auto"><table className="min-w-full border-separate border-spacing-0 text-left text-sm">
      <thead className="inv-thead sticky top-0 z-20 text-xs uppercase tracking-wide"><tr>{columns.map(c => <th key={c.key} scope="col" className="sticky top-0 z-20 h-10 whitespace-nowrap border-b border-[var(--border-primary)] px-4 py-0 font-bold">{c.label}</th>)}{actions && <th scope="col" className="sticky top-0 z-20 h-10 whitespace-nowrap border-b border-[var(--border-primary)] px-4 py-0 font-bold">Actions</th>}</tr></thead>
      <tbody>{shown.map((row, i) => <tr key={row.id ?? first + i} onClick={openRow(onRowClick, row)} onKeyDown={openRow(onRowClick, row)} tabIndex={onRowClick ? 0 : undefined} title={onRowClick ? 'Open to edit' : undefined} className={`hover:bg-[var(--bg-tertiary)] ${onRowClick ? 'cursor-pointer' : ''} ${rowClass?.(row) ?? ''}`}>{columns.map(c => <td key={c.key} className="max-w-xs border-b border-[var(--border-subtle)] px-4 py-3 align-middle text-[var(--text-primary)]">{c.render ? c.render(row) : valueText(row[c.key])}</td>)}{actions && <td className="whitespace-nowrap border-b border-[var(--border-subtle)] px-4 py-3">{actions(row)}</td>}</tr>)}</tbody>
    </table></div><span aria-hidden="true" className="inventory-scrollbar-header-cap pointer-events-none absolute right-0 top-0 z-40 h-10 w-3" style={{ background: 'var(--inv-head-bg)' }} /></div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-primary)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
      <span>Showing <b className="text-[var(--text-primary)]">{first + 1}–{first + shown.length}</b> of <b className="text-[var(--text-primary)]">{rows.length}</b></span>
      {pages > 1 && <span className="flex items-center gap-2">
        <button type="button" disabled={current === 1} onClick={() => setPage(current - 1)} className={`${rowBtn.outline} disabled:cursor-not-allowed disabled:opacity-50`}><ChevronLeft size={14} /> Previous</button>
        <b className="text-[var(--text-primary)]">Page {current} of {pages}</b>
        <button type="button" disabled={current === pages} onClick={() => setPage(current + 1)} className={`${rowBtn.outline} disabled:cursor-not-allowed disabled:opacity-50`}>Next <ChevronRight size={14} /></button>
      </span>}
    </div>
  </div>;
}

const requestTypeLabel = (value?: string) => ({
  ASSET_REQUEST: 'Asset request', ASSET_RETURN: 'Asset return', ASSET_REPLACEMENT: 'Replacement',
  MULTIPLE_ASSETS: 'Multiple assets', ASSET_REPAIR: 'Repair', ASSET_DAMAGE: 'Damage report', OTHER: 'Other',
}[value ?? ''] ?? (value || 'Other').replaceAll('_', ' '));

/** An asset ticket HR hasn't approved or rejected yet (counted in the Requests badge). */
const waitingForHr = (row: any) => Boolean(row.ticketId) && !row.decision && row.status === 'SUBMITTED';

const requestedItemsLabel = (row: any) => {
  if (Array.isArray(row.requestedItems) && row.requestedItems.length) {
    return row.requestedItems.map((item: any) => `${item.quantity ?? 1}× ${item.assetType ?? item.assetCode ?? 'Asset'}`).join(', ');
  }
  return row.requestedAssetType ?? row.linkedAssetId ?? '—';
};

function Field({ name, label, type = 'text', required, children }: { name: string; label: string; type?: string; required?: boolean; children?: React.ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium text-[var(--text-primary)]"><span>{label}{required && <b className="text-red-600"> *</b>}</span>{children ?? <input name={name} type={type} required={required} className="apex-input rounded-xl px-3 py-2.5" />}</label>;
}

/** Assign-asset "Employee": type-to-search, posted as `employeeId` through a hidden input. Not inside a wrapping
 *  <label> (a click on a list row would re-open the list); the submit handler checks it is filled. */
function EmployeeField({ employees }: { employees: any[] }) {
  const [employeeId, setEmployeeId] = useState('');
  return <div className="grid gap-1.5 text-sm font-medium text-[var(--text-primary)]"><label htmlFor="assign-asset-employee">Employee<b className="text-red-600"> *</b></label><SearchableSelect id="assign-asset-employee" name="employeeId" required value={employeeId} onChange={e => setEmployeeId(e.target.value)} triggerClassName="apex-input rounded-xl px-3 py-2.5 font-normal"><option value="">Select employee</option>{employees.map(employee => <option key={employee.id} value={employee.id}>{employee.name}{employee.employeeId ? ` · ${employee.employeeId}` : ''}</option>)}</SearchableSelect></div>;
}

export default function AssetManagementPage() {
  const { user, hasHydrated } = useAuthStore();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const quickActionsRef = useRef<HTMLDetailsElement>(null);
  // ?tab=forms (and the other tab ids) opens that tab — e.g. the old /asset-forms list sends HR here.
  const [tab, setTab] = useState<Tab>(() => { if (typeof window === 'undefined') return 'registry'; const wanted = new URLSearchParams(window.location.search).get('tab'); return tabs.some(t => t.id === wanted) ? wanted as Tab : 'registry'; }); const [query, setQuery] = useState('');
  const [registryFilters, setRegistryFilters] = useState({ name: '', ownership: '', type: '', status: '' });
  // Asset forms tab: one batch send ("several people at once") only.
  const [batchFilter, setBatchFilter] = useState('');
  const [importOpen, setImportOpen] = useState(false); const [form, setForm] = useState<{ mode: string; row?: any } | null>(null);
  const [customAssetType, setCustomAssetType] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importAnalysis, setImportAnalysis] = useState<ImportAnalysis | null>(null);
  const [importError, setImportError] = useState('');
  const [sendFormOpen, setSendFormOpen] = useState(false);
  const [issuersOpen, setIssuersOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [checkAll, setCheckAll] = useState(false);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(user?.role?.name ?? '');
  // HR (a flag, not a role) runs asset forms but does not manage the rest of the inventory.
  const isHR = Boolean((user as any)?.isHR);
  const allowed = isAdmin || isHR;
  // HR records new stock (Registry → Register asset) and runs asset forms; the rest of Inventory is admin-only.
  // HR also sees Allocations & Returns, to resolve "Check with HR" records and correct details,
  // and Requests (owner, 2026-11-26): read-only, Open goes to the ticket; legacy Approve / Reject stay admin-only.
  const HR_TABS: Tab[] = ['registry', 'allocations', 'forms', 'requests'];
  const visibleTabs = isAdmin ? tabs : tabs.filter(t => HR_TABS.includes(t.id));
  const activeTab: Tab = isAdmin || HR_TABS.includes(tab) ? tab : 'forms';
  const loadSection = (section: Section) => isAdmin ? loadAssetSection(section)
    : section === 'allocations' || section === 'allocation-history' ? r<AssetData>(api.get('/asset-registry/allocations', { params: { section } }))
      : section === 'requests' ? r<AssetData>(api.get('/asset-registry/requests'))
      : r<AssetData>(api.get('/asset-registry'));
  const [recordDialog, setRecordDialog] = useState<{ mode: 'resolve' | 'edit'; row: RecordRow } | null>(null);
  const [editRow, setEditRow] = useState<{ section: EditableSection; row: any } | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const inHistory = activeTab === 'allocations' && showHistory;
  const activeSection: Section = inHistory ? 'allocation-history' : activeTab as DataTab;
  const dataQuery = useQuery({
    queryKey: ['asset-management', activeSection],
    queryFn: () => loadSection(activeSection),
    enabled: hasHydrated && allowed && activeTab !== 'forms',
    // One company-wide record (owner, 7 Dec): load on every visit, again on return to the tab, and every minute while open,
    // so HR's uploads and corrections reach everyone who can see Inventory.
    ...LIVE_INVENTORY,
    retry: false,
  });
  const summaryQuery = useQuery({
    queryKey: ['asset-management', 'registry'],
    queryFn: () => loadSection('registry'),
    enabled: hasHydrated && allowed,
    ...LIVE_INVENTORY,
  });
  // Register asset: the type chosen in this modal (tied to the open modal, so a reopened one starts fresh).
  const [typeChoice, setTypeChoice] = useState<{ form: object | null; id: string }>({ form: null, id: '' });
  const chosenTypeId = form?.mode === 'asset' && typeChoice.form === form ? typeChoice.id : '';
  const nextCodeQuery = useQuery({
    queryKey: ['asset-next-code', chosenTypeId],
    queryFn: () => r<{ prefix: string | null; assetCode: string | null }>(api.get('/asset-registry/next-code', { params: { typeId: chosenTypeId } })),
    enabled: hasHydrated && allowed && Boolean(chosenTypeId) && chosenTypeId !== '__OTHER__',
    staleTime: 0,
  });
  const nextCode = chosenTypeId && chosenTypeId !== '__OTHER__' ? nextCodeQuery.data?.assetCode ?? null : null;
  const assetCodeHint = !chosenTypeId ? 'Choose the asset type to get the next Asset ID.'
    : chosenTypeId === '__OTHER__' ? 'Set the ID prefix for the new type below, or type the Asset ID.'
      : nextCodeQuery.isLoading ? 'Finding the next Asset ID…'
        : nextCode ? `Leave empty to give it ${nextCode}. Type an ID only to match an existing sticker.`
          : 'This type has no ID prefix yet. Type the Asset ID, like L-58; Apex uses its letters for the next ones.';
  const employeeOptionsQuery = useQuery({
    queryKey: ['asset-allocation-employees'],
    queryFn: () => r<any[]>(api.get('/users/directory')),
    enabled: hasHydrated && isAdmin && form?.mode === 'allocation',
    staleTime: 5 * 60_000,
    retry: false,
  });
  const formsQuery = useQuery({
    queryKey: ['asset-forms'],
    queryFn: () => r<AssetForm[]>(api.get('/asset-forms')),
    enabled: hasHydrated && allowed && activeTab === 'forms',
    ...LIVE_INVENTORY,
    retry: false,
  });
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['asset-management'] }); };
  const save = useMutation({ mutationFn: ({ url, body, patch }: any) => r(patch ? api.patch(url, body) : api.post(url, body)), onSuccess: async (row: any) => { toast.success(form?.mode === 'asset' && row?.assetCode ? `Registered ${row.assetCode}. Write it on the sticker.` : 'Saved'); setForm(null); await qc.invalidateQueries({ queryKey: ['asset-next-code'] }); await refresh(); }, onError: (e: any) => toast.error(e?.response?.data?.message ?? 'Could not save the record.') });
  const analyzeImport = useMutation({ mutationFn: (file: File) => { const body = new FormData(); body.append('file', file); return r<ImportAnalysis>(api.post('/assets/import/analyze', body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 })); }, onSuccess: analysis => { setImportAnalysis(analysis); setImportError(analysis.canImport ? '' : analysis.errors[0] ?? 'The workbook needs attention before it can be imported.'); }, onError: (error: any) => { setImportAnalysis(null); setImportError(importErrorMessage(error)); } });
  const upload = useMutation({ mutationFn: (file: File) => { const body = new FormData(); body.append('file', file); return r<any>(api.post('/assets/import', body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 })); }, onSuccess: async x => { toast.success(x.alreadyImported ? 'This workbook was already imported. No duplicate records were created.' : `Imported ${Object.values(x.summary as Record<string, number>).reduce((a, b) => a + b, 0)} records`); setImportOpen(false); setSelectedFile(null); setImportAnalysis(null); setImportError(''); if (fileRef.current) fileRef.current.value = ''; await refresh(); }, onError: (error: any) => { const message = importErrorMessage(error); setImportError(message); toast.error(message); } });
  // Every tab's load carries the count; keep the last one while another tab loads.
  const [pendingAssetTickets, setPendingAssetTickets] = useState(0);
  const incomingPending = (dataQuery.data as any)?.pendingAssetTickets;
  if (typeof incomingPending === 'number' && incomingPending !== pendingAssetTickets) setPendingAssetTickets(incomingPending);
  const data = useMemo<AssetData>(() => {
    const incoming = dataQuery.data as Partial<AssetData> | undefined;
    return {
      assets: Array.isArray(incoming?.assets) ? incoming.assets : [],
      allocations: Array.isArray(incoming?.allocations) ? incoming.allocations : [],
      requests: Array.isArray(incoming?.requests) ? incoming.requests : [],
      rentals: Array.isArray(incoming?.rentals) ? incoming.rentals : [],
      mobile: Array.isArray(incoming?.mobile) ? incoming.mobile : [],
      repairs: Array.isArray(incoming?.repairs) ? incoming.repairs : [],
      types: Array.isArray(incoming?.types) ? incoming.types : [],
      needsCheck: Array.isArray(incoming?.needsCheck) ? incoming.needsCheck : [],
      imports: Array.isArray(incoming?.imports) ? incoming.imports : [],
      audit: Array.isArray(incoming?.audit) ? incoming.audit : [],
      stock: Array.isArray(incoming?.stock) ? incoming.stock : [],
    };
  }, [dataQuery.data]);
  const filtered = (rows: any[]) => !query ? rows : rows.filter(row => JSON.stringify(row).toLowerCase().includes(query.toLowerCase()));
  const registryFilterOptions = useMemo(() => {
    const unique = (values: unknown[]) => Array.from(new Set(values.filter((value): value is string => typeof value === 'string' && value.trim().length > 0))).sort((a, b) => a.localeCompare(b));
    return {
      names: unique(data.assets.map(asset => asset.allocations?.[0]?.employeeName)),
      ownerships: unique(data.assets.map(asset => asset.ownership)),
      types: Array.from(new Map(data.assets.map(asset => asset.assetType?.name ?? asset.assetTypeName).filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
        .map((name): [string, string] => [typeKey(name), (data.stock ?? []).find(line => line.key === typeKey(name))?.label ?? name])).entries()).sort((a, b) => a[1].localeCompare(b[1])),
      statuses: unique(data.assets.map(asset => asset.status)),
    };
  }, [data.assets, data.stock]);
  const filteredAssets = useMemo(() => {
    const search = query.trim().toLowerCase();
    return data.assets.filter(asset => {
      const name = String(asset.allocations?.[0]?.employeeName ?? '');
      const type = String(asset.assetType?.name ?? asset.assetTypeName ?? '');
      return (!search || JSON.stringify(asset).toLowerCase().includes(search))
        && (!registryFilters.name || name === registryFilters.name)
        && (!registryFilters.ownership || asset.ownership === registryFilters.ownership)
        && (!registryFilters.type || typeKey(type) === registryFilters.type)
        && (!registryFilters.status || asset.status === registryFilters.status);
    });
  }, [data.assets, query, registryFilters]);
  const registryFiltersActive = Object.values(registryFilters).some(Boolean);
  const clearRegistryFilters = () => setRegistryFilters({ name: '', ownership: '', type: '', status: '' });
  const employeeOptions = Array.isArray(employeeOptionsQuery.data) ? employeeOptionsQuery.data : [];

  const downloadTemplate = async () => { const response: any = await api.get('/assets/import/template.xlsx', { responseType: 'blob' }); const blob = response instanceof Blob ? response : response.data; const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'apex-asset-import-template.xlsx'; a.click(); URL.revokeObjectURL(url); };
  const chooseImportFile = (file?: File) => {
    setSelectedFile(file ?? null);
    setImportAnalysis(null);
    setImportError('');
    if (file) analyzeImport.mutate(file);
  };
  const closeImport = () => {
    setImportOpen(false);
    setSelectedFile(null);
    setImportAnalysis(null);
    setImportError('');
    if (fileRef.current) fileRef.current.value = '';
  };
  /** The open tab as an Excel file with the columns shown on screen (built by the backend). */
  const exportCsv = async () => {
    if (activeTab === 'activity') return toast.error('This tab cannot be exported.');
    if (!rowsForTab.length) return toast.error('There is no data to export.');
    const section = inHistory ? 'allocation-history' : activeTab;
    try {
      const response: any = await api.get('/assets/export.xlsx', { params: { section }, responseType: 'blob', timeout: 120000 });
      const blob = response instanceof Blob ? response : response.data;
      const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url;
      a.download = `apex-inventory-${section}-${new Date().toISOString().slice(0, 10)}.xlsx`; a.click(); URL.revokeObjectURL(url);
    } catch { toast.error('The export could not be created. Try again.'); }
  };
  // Only its length is read (the empty state), so it is not memoized (the React Compiler could not keep the old useMemo).
  const rowsForTab = ({ forms: formsQuery.data ?? [], registry: data.assets, allocations: data.allocations, requests: data.requests, rentals: data.rentals, mobile: data.mobile, repairs: data.repairs, activity: [...data.imports, ...data.audit] })[activeTab];

  if (!hasHydrated) return <div className="p-8 text-[var(--text-secondary)]">Loading…</div>;
  if (!allowed) return <div className="mx-auto mt-20 max-w-lg rounded-2xl border border-red-200 bg-red-50 p-8 text-center dark:border-red-900 dark:bg-red-950/40"><Package className="mx-auto mb-3 h-9 w-9 text-red-600 dark:text-red-400" /><h1 className="text-xl font-bold text-red-900 dark:text-red-200">Admin or HR access required</h1><p className="mt-2 text-sm text-red-700 dark:text-red-300">Inventory Management is available to admins. HR can open it to register assets and send asset forms.</p></div>;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const raw = Object.fromEntries(new FormData(event.currentTarget)); const mode = form!.mode;
    if (mode === 'asset') {
      if (raw.assetTypeId === '__OTHER__') {
        raw.assetTypeName = raw.customAssetType;
        delete raw.assetTypeId;
      }
      delete raw.customAssetType;
      save.mutate({ url: '/asset-registry', body: raw });
    }
    if (mode === 'allocation') {
      if (!raw.employeeId) { toast.error('Select an employee.'); document.getElementById('assign-asset-employee')?.focus(); return; }
      const employee = employeeOptions.find(option => option.id === raw.employeeId);
      save.mutate({ url: '/assets/allocations', body: { ...raw, employeeName: employee?.name, assetId: form?.row?.id } });
    }
    if (mode === 'return') save.mutate({ url: `/assets/allocations/${form?.row?.id}/return`, body: { ...raw, needsRepair: raw.needsRepair === 'on' } });
    if (mode === 'repair') save.mutate({ url: '/assets/repairs', body: { ...raw, assetId: form?.row?.id } });
    if (mode === 'recharge') save.mutate({ url: `/assets/mobile/${form?.row?.id}/recharges`, body: raw });
  };

  // Hero tiles (agreed 2026-11-26): the stock counts behind Asset summary, plus the Check with HR count.
  const registryData = summaryQuery.data as AssetData | undefined;
  const stockLines = registryData?.stock ?? [];
  const stockSum = (pick: (line: StockLine) => number) => registryData ? stockLines.reduce((total, line) => total + pick(line), 0) : undefined;
  const kpis = [
    { key: 'ALL', count: stockSum(line => line.total) },
    { key: 'FREE', count: stockSum(line => line.available) },
    { key: 'IN_USE', count: stockSum(line => line.inUse) },
    { key: 'IN_REPAIR', count: stockSum(line => line.inRepair) },
    { key: 'CHECK', count: registryData ? (registryData.needsCheck?.length ?? 0) : undefined },
  ];
  const closeMore = () => quickActionsRef.current?.removeAttribute('open');
  const moreItem = 'flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]';
  const heroBtn = 'inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[12px] border border-[#E3E7EE] bg-[#FFFFFF] px-4 text-[14px] font-semibold text-[#0A1B42] transition-colors hover:bg-[#F0F7FF]';
  const searchBox = <label className="relative block min-w-0 flex-1 sm:w-64 sm:flex-none"><span className="sr-only">Search inventory records</span><Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder={inHistory ? 'Search history…' : `Search ${tabs.find(t => t.id === activeTab)?.label.toLowerCase()}…`} className="apex-input h-10 w-full rounded-[12px] py-2 pr-3 text-sm" style={{ paddingLeft: '2.5rem' }} /></label>;
  const checkRows = checkAll ? data.needsCheck : data.needsCheck.slice(0, 2);
  const tabLoading = activeTab === 'forms' ? formsQuery.isLoading : dataQuery.isLoading;
  const tabError = activeTab === 'forms' ? formsQuery.isError : dataQuery.isError;
  const tabErrorText = ((activeTab === 'forms' ? formsQuery.error : dataQuery.error) as any)?.response?.data?.message;
  /** "Are you sure?" before Approve / Reject / Mark paid / Deactivate / Complete (agreed 2026-11-26). */
  const askThen = async (options: { title: string; confirmLabel: string; danger?: boolean }, run: () => void) => {
    if (await confirm({ title: options.title, confirmLabel: options.confirmLabel, tone: options.danger ? 'danger' : 'primary' })) run();
  };

  return <div className="inventory-management min-w-0 space-y-4 pb-4 pt-0 text-[var(--text-primary)] sm:pb-6 lg:pb-8">
    <TicketsHero
      title="Inventory Management"
      kpis={kpis}
      kpiLabel="Assets by state"
      tones={INVENTORY_TONES}
      kpiColumns={5}
      actions={<>
        <button type="button" onClick={() => setSummaryOpen(true)} className={heroBtn}><BarChart3 size={16} /> Asset summary</button>
        <button type="button" onClick={() => { setTab('registry'); setCustomAssetType(false); setForm({ mode: 'asset' }); }} className={heroBtn}><Plus size={16} /> Register asset</button>
        <details ref={quickActionsRef} className="group relative">
          <summary className={`${heroBtn} cursor-pointer list-none marker:content-none`}><MoreHorizontal size={16} /> More <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /></summary>
          <div className="absolute right-0 z-40 mt-2 w-60 overflow-hidden rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-1.5 shadow-xl">
            <button type="button" onClick={() => { closeMore(); setSendFormOpen(true); }} className={moreItem}><Send className="h-4 w-4 text-[var(--accent)]" /> Send asset form</button>
            {/* History of Allocations & Returns lives in More (owner, 2026-11-27): it opens that tab's older records; "Back to current" switches back. */}
            <button type="button" aria-pressed={inHistory} onClick={() => { closeMore(); setQuery(''); if (inHistory) setShowHistory(false); else { setTab('allocations'); setShowHistory(true); } }} title={inHistory ? 'Back to assets held now and recent returns' : 'Allocations & Returns: returns older than 3 months, assignments before 1 April 2026 and people not in Apex'} className={moreItem}><History className="h-4 w-4 text-[var(--accent)]" /> {inHistory ? 'Back to current' : 'History'}</button>
            {isAdmin && <>
              <button type="button" onClick={() => { closeMore(); setImportOpen(true); }} className={moreItem}><Upload className="h-4 w-4 text-[var(--accent)]" /> Import workbook</button>
              <button type="button" onClick={() => { closeMore(); setIssuersOpen(true); }} className={moreItem}><UserCheck className="h-4 w-4 text-[var(--accent)]" /> Who issues assets</button>
              <button type="button" onClick={() => { closeMore(); exportCsv(); }} className={moreItem}><Download className="h-4 w-4 text-[var(--accent)]" /> Export</button>
            </>}
          </div>
        </details>
      </>}
    />

    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.04)] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav role="tablist" aria-label="Inventory sections" className="inv-chips min-w-0">{visibleTabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={activeTab === t.id} onMouseEnter={() => { if (t.id !== 'forms') void qc.prefetchQuery({ queryKey: ['asset-management', t.id], queryFn: () => loadSection(t.id as DataTab), staleTime: 30_000 }); }} onClick={() => { setTab(t.id); setQuery(''); setShowHistory(false); }} className="inv-chip">{t.label}{t.id === 'requests' && pendingAssetTickets > 0 && <span className="inv-chip-count" aria-label={`${pendingAssetTickets} waiting for a decision`}>{pendingAssetTickets}</span>}</button>)}</nav>
        <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
          {searchBox}
        </div>
      </div>

      {activeTab === 'registry' && <div className="flex flex-wrap items-center gap-2">
        <SearchableSelect aria-label="Filter by employee name" value={registryFilters.name} onChange={e => setRegistryFilters(current => ({ ...current, name: e.target.value }))} className="min-w-[165px]" triggerClassName="apex-input rounded-[12px] px-3 py-2 text-sm"><option value="">All employees</option>{registryFilterOptions.names.map(name => <option key={name} value={name}>{name}</option>)}</SearchableSelect>
        <label><span className="sr-only">Filter by ownership</span><select aria-label="Filter by ownership" value={registryFilters.ownership} onChange={e => setRegistryFilters(current => ({ ...current, ownership: e.target.value }))} className="apex-input min-w-[145px] rounded-[12px] px-3 py-2 text-sm"><option value="">Owned or rented</option>{registryFilterOptions.ownerships.map(ownership => <option key={ownership} value={ownership}>{words(ownership)}</option>)}</select></label>
        <label><span className="sr-only">Filter by asset type</span><select aria-label="Filter by asset type" value={registryFilters.type} onChange={e => setRegistryFilters(current => ({ ...current, type: e.target.value }))} className="apex-input min-w-[145px] rounded-[12px] px-3 py-2 text-sm"><option value="">All asset types</option>{registryFilterOptions.types.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label><span className="sr-only">Filter by asset status</span><select aria-label="Filter by asset status" value={registryFilters.status} onChange={e => setRegistryFilters(current => ({ ...current, status: e.target.value }))} className="apex-input min-w-[135px] rounded-[12px] px-3 py-2 text-sm"><option value="">All statuses</option>{registryFilterOptions.statuses.map(status => <option key={status} value={status}>{words(status)}</option>)}</select></label>
        {registryFiltersActive && <button type="button" onClick={clearRegistryFilters} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-sm font-semibold text-[var(--accent-text)] hover:bg-[var(--bg-tertiary)]"><X className="h-4 w-4" /> Clear</button>}
      </div>}

      {data.needsCheck.length > 0 && activeTab !== 'forms' && <div role="note" className="inv-check-banner flex gap-3 rounded-[14px] px-4 py-3 text-sm">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger-text)]" />
        <div className="grid min-w-0 flex-1 gap-1.5">
          <p className="font-semibold text-[var(--danger-text)]">{data.needsCheck.length === 1 ? '1 asset has' : `${data.needsCheck.length} assets have`} an unclear record. Check with HR before changing {data.needsCheck.length === 1 ? 'it' : 'them'}.</p>
          <p className="text-xs text-[var(--text-secondary)]">Find out what really happened (ask the person or check the asset), then press Resolve to record it.</p>
          <ul className="grid gap-1.5">{checkRows.map((row: any) => <li key={row.id} className="inv-check-row flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[10px] px-3 py-1.5 text-xs">
            <b className="text-[var(--text-primary)]">{row.asset?.assetCode}</b>
            <span className="text-[var(--text-primary)]">{row.employeeName}</span>
            <span className="min-w-0 flex-1 text-[var(--text-secondary)]">{row.remarks ? row.remarks.replace(/^Unclear record:\s*/i, '').replace(/\s*Check with HR\.?$/i, '') : ''}</span>
            <button type="button" onClick={() => setRecordDialog({ mode: 'resolve', row })} className={rowBtn.primary}>Resolve</button>
          </li>)}</ul>
          {data.needsCheck.length > 2 && <button type="button" onClick={() => setCheckAll(v => !v)} className="justify-self-start text-xs font-bold text-[var(--danger-text)] hover:underline">{checkAll ? 'Show fewer' : `Show all ${data.needsCheck.length}`}</button>}
        </div>
      </div>}

      <div>{tabLoading ? <div className="h-80 animate-pulse rounded-[14px] bg-[var(--bg-secondary)]" /> : tabError ? <div role="alert" className="flex min-h-[200px] flex-col items-center justify-center gap-3 rounded-[14px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-8 text-center"><AlertCircle className="h-8 w-8 text-[var(--danger-text)]" /><p className="text-sm font-semibold text-[var(--text-primary)]">{tabErrorText ?? 'Could not load this list.'}</p><button type="button" onClick={() => { if (activeTab === 'forms') void formsQuery.refetch(); else void dataQuery.refetch(); }} className="apex-btn apex-btn-primary rounded-control">Try again</button></div> : rowsForTab.length === 0 ? <Empty label={inHistory ? 'history' : tabs.find(t => t.id === activeTab)!.label.toLowerCase()} onImport={!isAdmin || inHistory || activeTab === 'requests' || activeTab === 'forms' ? undefined : () => setImportOpen(true)} description={inHistory ? 'Returns older than 3 months and records from before 1 April 2026 appear here.' : activeTab === 'forms' ? 'Send an asset form to an employee. It appears here and updates as they fill it in.' : activeTab === 'requests' ? 'Employee asset request, return, replacement, repair and damage tickets will appear here as soon as they are raised.' : undefined} /> : <>
        {activeTab === 'registry' && <Table rows={filteredAssets} onRowClick={x => setEditRow({ section: 'registry', row: x })} columns={[{ key: 'assetCode', label: 'Asset ID', render: x => <AssetCode code={x.assetCode} unclear={x.allocations?.[0]?.workflowStatus === CHECK_WITH_HR} note={x.allocations?.[0]?.remarks} /> }, { key: 'assetType', label: 'Type', render: x => x.assetType?.name ?? '—' }, { key: 'brandModel', label: 'Brand / Model · Specification', render: x => <Stack top={x.brandModel} bottom={x.specification} /> }, { key: 'modelNumber', label: 'Model No.' }, { key: 'ownership', label: 'Owned / Rent · Vendor', render: x => <Stack top={x.ownership ? words(x.ownership) : null} bottom={x.vendorName} /> }, { key: 'acquisitionDate', label: 'Purchase / Intake', render: x => formatDate(x.acquisitionDate) }, { key: 'issuedOn', label: 'Issued On', render: x => formatDate(x.allocations?.[0]?.fromDate) }, { key: 'vendorReturnDate', label: 'Vendor Return', render: x => formatDate(x.vendorReturnDate) }, { key: 'purchaseCost', label: 'Purchase Cost', render: x => formatMoney(x.purchaseCost) }, { key: 'monthlyRent', label: 'Monthly Rent', render: x => formatMoney(x.monthlyRent) }, { key: 'status', label: 'Status', render: x => <Status value={x.status} /> }, { key: 'employee', label: 'Current Employee', render: x => x.allocations?.[0]?.employeeName ?? '—' }]} actions={!isAdmin ? undefined : x => <div className="flex gap-1.5">{!['ALLOCATED', 'RESERVED', 'RETURN_PENDING', ...LEFT_COMPANY].includes(x.status) && <button type="button" onClick={() => setForm({ mode: 'allocation', row: x })} className={rowBtn.primary}>Assign</button>}{!LEFT_COMPANY.includes(x.status) && <button type="button" onClick={() => setForm({ mode: 'repair', row: x })} className={rowBtn.outline}>Repair</button>}</div>} />}
        {activeTab === 'allocations' && <Table rows={filtered(data.allocations)} onRowClick={x => { const flagged = !x.returned && x.workflowStatus === CHECK_WITH_HR; setRecordDialog(flagged ? { mode: 'resolve', row: data.needsCheck.find((n: any) => n.id === x.id) ?? x } : { mode: 'edit', row: x }); }} columns={[{ key: 'asset', label: 'Asset ID', render: x => <AssetCode code={x.asset?.assetCode} unclear={!x.returned && x.workflowStatus === CHECK_WITH_HR} note={x.remarks} /> }, { key: 'employeeName', label: 'Employee' }, { key: 'branch', label: 'Branch' }, { key: 'fromDate', label: 'From', render: x => formatDate(x.fromDate) }, { key: 'toDate', label: 'To', render: x => formatDate(x.toDate) }, { key: 'returned', label: 'Returned', render: x => x.returned ? 'Yes' : 'No' }, { key: 'conditionAtIssue', label: 'Issue condition' }, { key: 'conditionAtReturn', label: 'Return condition' }, { key: 'hodManagerName', label: 'HOD / Manager' }, { key: 'workflowStatus', label: 'Workflow', render: x => <Status value={x.workflowStatus} /> }, ...(inHistory ? [{ key: 'historyReason', label: 'Why in history' }] : [])]} actions={x => {
          const flagged = !x.returned && x.workflowStatus === CHECK_WITH_HR;
          const full = data.needsCheck.find((n: any) => n.id === x.id) ?? x;
          return <div className="flex gap-1.5">
            {flagged && <button type="button" onClick={() => setRecordDialog({ mode: 'resolve', row: full })} className={rowBtn.danger}>Resolve</button>}
            {isAdmin && !inHistory && !x.returned && !flagged && <button type="button" onClick={() => setForm({ mode: 'return', row: x })} className={rowBtn.primary}><RotateCcw className="h-3.5 w-3.5" /> Return</button>}
            <button type="button" onClick={() => setRecordDialog({ mode: 'edit', row: x })} className={rowBtn.outline}>Edit</button>
          </div>;
        }} />}
        {activeTab === 'forms' && (() => {
          const batches = [...new Set((formsQuery.data ?? []).map((x) => x.batchId).filter((b): b is string => Boolean(b)))];
          return batches.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2">
            <label><span className="sr-only">Filter by batch</span><select aria-label="Filter by batch" value={batchFilter} onChange={e => setBatchFilter(e.target.value)} className="apex-input min-w-[200px] rounded-xl px-3 py-2 text-sm"><option value="">All forms</option>{batches.map(batch => <option key={batch} value={batch}>Batch {batch} ({(formsQuery.data ?? []).filter(x => x.batchId === batch).length})</option>)}</select></label>
            {batchFilter && <button type="button" onClick={() => setBatchFilter('')} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-sm font-semibold text-[var(--accent-text)] hover:bg-[var(--bg-tertiary)]"><X className="h-4 w-4" /> Clear</button>}
          </div>;
        })()}
        {activeTab === 'forms' && <Table rows={filtered((formsQuery.data ?? []).filter(x => !batchFilter || x.batchId === batchFilter))} columns={[
          { key: 'formCode', label: 'Form ID', render: (x: AssetForm) => <OpenAssetForm form={x} className="font-semibold text-[var(--accent-text)] hover:underline">{x.formCode}</OpenAssetForm> },
          { key: 'purpose', label: 'Purpose', render: (x: AssetForm) => purposeLabel(x.purpose) },
          { key: 'scope', label: 'Type', render: (x: AssetForm) => x.scope === 'SINGLE' ? 'Single' : 'Multiple' },
          { key: 'recipientName', label: 'Employee', render: (x: AssetForm) => <span>{x.recipientName}{x.recipientEmployeeCode ? <span className="text-[var(--text-tertiary)]"> · {x.recipientEmployeeCode}</span> : null}</span> },
          { key: 'recipientDepartment', label: 'Department' },
          { key: 'items', label: 'Assets', render: (x: AssetForm) => liveItems(x).map(itemLabel).join(', ') || '—' },
          { key: 'sentAt', label: 'Sent', render: (x: AssetForm) => <span className="tabular-nums">{formatMoment(x.sentAt)}</span> },
          { key: 'sentByName', label: 'Sent by' },
          { key: 'batchId', label: 'Batch', render: (x: AssetForm) => x.batchId ? <button type="button" onClick={() => setBatchFilter(x.batchId!)} className="font-medium text-[var(--accent-text)] hover:underline" title="Show this batch only">{x.batchId}</button> : '—' },
          { key: 'signatureMethod', label: 'Signed', render: (x: AssetForm) => x.signedAt ? signatureMethodLabel(x.signatureMethod) : '—' },
          { key: 'status', label: 'Status', render: (x: AssetForm) => <AssetFormStatusBadge status={x.status} /> },
        ]} actions={(x: AssetForm) => <OpenAssetForm form={x} className={(x.purpose === 'HANDOVER' && x.status === 'SUBMITTED') || x.status === 'SIGNED_COPY_RECEIVED' ? rowBtn.primary : rowBtn.outline}>{x.purpose === 'HANDOVER' && x.status === 'SUBMITTED' ? 'Check in' : x.status === 'SIGNED_COPY_RECEIVED' ? 'Check copy' : 'Open'}</OpenAssetForm>} />}
        {activeTab === 'requests' && <Table rows={filtered(data.requests)} rowClass={x => waitingForHr(x) ? 'inventory-row-attention' : ''} columns={[{ key: 'requestCode', label: 'Ticket ID' }, { key: 'requestType', label: 'Request Type', render: x => requestTypeLabel(x.requestType) }, { key: 'employeeName', label: 'Raised By' }, { key: 'department', label: 'Department' }, { key: 'requestedItems', label: 'Asset(s)', render: requestedItemsLabel }, { key: 'reason', label: 'Request / Issue' }, { key: 'priority', label: 'Priority', render: x => x.priority ? words(x.priority) : '—' }, { key: 'status', label: 'Status', render: x => <Status value={x.status} /> }, { key: 'createdAt', label: 'Raised On', render: x => formatDate(x.createdAt) }]} actions={x => x.ticketId ? <Link href={`/tickets/${x.ticketId}`} className={rowBtn.primary}>Open</Link> : isAdmin && x.status === 'SUBMITTED' && <div className="flex gap-1.5"><button type="button" onClick={() => askThen({ title: `Reject ${x.requestCode ?? 'this request'}?`, confirmLabel: 'Reject', danger: true }, () => save.mutate({ url: `/assets/requests/${x.id}`, patch: true, body: { status: 'REJECTED', adminOwner: user?.name } }))} className={rowBtn.danger}>Reject</button><button type="button" onClick={() => askThen({ title: `Approve ${x.requestCode ?? 'this request'}?`, confirmLabel: 'Approve' }, () => save.mutate({ url: `/assets/requests/${x.id}`, patch: true, body: { status: 'APPROVED', adminOwner: user?.name } }))} className={rowBtn.primary}>Approve</button></div>} />}
        {activeTab === 'rentals' && <Table rows={filtered(data.rentals)} onRowClick={x => setEditRow({ section: 'rentals', row: x })} columns={[{ key: 'periodMonth', label: 'Month', render: x => formatDate(x.periodMonth) }, { key: 'asset', label: 'Asset ID', render: x => x.asset?.assetCode }, { key: 'assetDetails', label: 'Specific Asset', render: x => x.asset ? `${x.asset.brandModel}${x.asset.modelNumber ? ` · ${x.asset.modelNumber}` : ''}` : '—' }, { key: 'ownership', label: 'Ownership', render: x => x.asset?.ownership ? words(x.asset.ownership) : '—' }, { key: 'vendorName', label: 'Vendor' }, { key: 'employeeName', label: 'Employee' }, { key: 'branch', label: 'Branch' }, { key: 'monthlyRent', label: 'Monthly Rent', render: x => formatMoney(x.monthlyRent) }, { key: 'approvedBy', label: 'Approved By' }, { key: 'paid', label: 'Paid', render: x => x.paid ? <Status value="PAID" /> : <Status value="UNPAID" /> }]} actions={x => !x.paid && <button type="button" onClick={() => askThen({ title: `Mark ${x.asset?.assetCode ?? 'this rent'} paid for ${formatDate(x.periodMonth)}?`, confirmLabel: 'Mark paid' }, () => save.mutate({ url: `/assets/rentals/${x.id}`, patch: true, body: { paid: true, approvedBy: x.approvedBy || user?.name } }))} className={rowBtn.primary}>Mark paid</button>} />}
        {activeTab === 'mobile' && <Table rows={filtered(data.mobile)} onRowClick={x => setEditRow({ section: 'mobile', row: x })} columns={[{ key: 'employeeName', label: 'Employee' }, { key: 'branch', label: 'Branch' }, { key: 'model', label: 'Model' }, { key: 'simProvider', label: 'SIM Provider' }, { key: 'phoneNumber', label: 'Assigned Number' }, { key: 'plan', label: 'Plan' }, { key: 'amount', label: 'Amount', render: x => formatMoney(x.amount) }, { key: 'lastRechargeDate', label: 'Last Recharge', render: x => formatDate(x.lastRechargeDate) }, { key: 'dueDate', label: 'Due Date', render: x => formatDate(x.dueDate) }, { key: 'status', label: 'Status', render: x => <Status value={x.status} /> }]} actions={x => <div className="flex gap-1.5"><button type="button" onClick={() => setForm({ mode: 'recharge', row: x })} className={rowBtn.primary}>Recharge</button>{x.status === 'ACTIVE' ? <button type="button" onClick={() => askThen({ title: `Deactivate ${x.phoneNumber ?? 'this number'}?`, confirmLabel: 'Deactivate', danger: true }, () => save.mutate({ url: `/assets/mobile/${x.id}`, patch: true, body: { status: 'INACTIVE' } }))} className={rowBtn.danger}>Deactivate</button> : <button type="button" onClick={() => save.mutate({ url: `/assets/mobile/${x.id}`, patch: true, body: { status: 'ACTIVE' } })} className={rowBtn.outline}>Reactivate</button>}</div>} />}
        {activeTab === 'repairs' && <Table rows={filtered(data.repairs)} onRowClick={x => setEditRow({ section: 'repairs', row: x })} columns={[{ key: 'asset', label: 'Asset ID', render: x => x.asset?.assetCode ?? 'Unmatched' }, { key: 'brand', label: 'Company / Brand' }, { key: 'specification', label: 'Specification' }, { key: 'issues', label: 'Issues' }, { key: 'repairingDate', label: 'Repair Date', render: x => formatDate(x.repairingDate) }, { key: 'repairVendor', label: 'Vendor' }, { key: 'finalCost', label: 'Cost', render: x => formatMoney(x.finalCost ?? x.estimatedCost) }, { key: 'status', label: 'Status', render: x => <Status value={x.status} /> }]} actions={x => x.status !== 'COMPLETED' && <button type="button" onClick={() => askThen({ title: `Complete the repair of ${x.asset?.assetCode ?? 'this asset'}?`, confirmLabel: 'Complete' }, () => save.mutate({ url: `/assets/repairs/${x.id}`, patch: true, body: { status: 'COMPLETED', completedDate: new Date().toISOString() } }))} className={rowBtn.primary}>Complete</button>} />}
      </>}</div>
    </section>

    {recordDialog?.mode === 'resolve' && <ResolveRecordDialog row={recordDialog.row} onClose={() => setRecordDialog(null)} onDone={async () => { setRecordDialog(null); await refresh(); }} />}
    {recordDialog?.mode === 'edit' && <EditRecordDialog row={recordDialog.row} onClose={() => setRecordDialog(null)} onDone={async () => { setRecordDialog(null); await refresh(); }} />}
    {editRow && <EditRowDialog section={editRow.section} row={editRow.row} types={data.types} onClose={() => setEditRow(null)} onDone={async () => { setEditRow(null); await refresh(); }} />}
    {summaryOpen && <AssetSummaryDialog stock={stockLines} loading={summaryQuery.isLoading} onClose={() => setSummaryOpen(false)} />}
    {issuersOpen && <IssuersDialog onClose={() => setIssuersOpen(false)} />}
    {sendFormOpen && <SendAssetFormDialog onClose={() => setSendFormOpen(false)} onSent={async () => { setSendFormOpen(false); setTab('forms'); await qc.invalidateQueries({ queryKey: ['asset-forms'] }); await qc.invalidateQueries({ queryKey: ['asset-management'] }); }} />}
    {importOpen && <Shell title="Import inventory workbook" onClose={closeImport} onSubmit={event => { event.preventDefault(); if (selectedFile) upload.mutate(selectedFile); }} busy={upload.isPending} busyLabel="Importing…" submitLabel="Import data" submitDisabled={!selectedFile || !importAnalysis?.canImport || analyzeImport.isPending} width={620} footerStart={<button type="button" onClick={downloadTemplate} className="apex-btn apex-btn-secondary inline-flex items-center justify-center gap-2 rounded-control"><Download className="h-4 w-4" /> Download template</button>}>
      <label className={`group flex cursor-pointer items-center gap-4 rounded-[14px] border-2 border-dashed p-5 transition ${selectedFile ? 'border-[var(--accent-border)] bg-[var(--accent-subtle)]' : 'border-[var(--border-primary)] bg-[var(--bg-secondary)] hover:border-[var(--accent)]'}`}>
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] bg-[var(--surface-card)] text-emerald-700 shadow-sm dark:text-emerald-300"><FileSpreadsheet className="h-7 w-7" /></span>
        <span className="min-w-0 flex-1 text-left">{selectedFile ? <><span className="block truncate font-semibold text-[var(--text-primary)]">{selectedFile.name}</span><span className="mt-0.5 block text-xs text-[var(--text-secondary)]">{(selectedFile.size / 1024 / 1024).toFixed(2)} MB · Click to choose a different workbook</span></> : <><span className="block font-semibold">Choose an Excel workbook</span><span className="mt-0.5 block text-xs text-[var(--text-secondary)]">.xlsx · Maximum 20 MB · Stored only in the configured local database</span></>}</span>
        <span className="apex-btn apex-btn-secondary shrink-0 rounded-control px-3 py-2 text-xs font-semibold">Browse</span>
        <input ref={fileRef} type="file" accept=".xlsx" className="sr-only" onChange={event => chooseImportFile(event.target.files?.[0])} />
      </label>
      {analyzeImport.isPending && <div className="flex items-center gap-3 rounded-[12px] border border-[var(--accent-border)] bg-[var(--accent-subtle)] px-4 py-3 text-sm text-[var(--text-primary)]"><span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />Analyzing sheets, headers and records…</div>}
      {importAnalysis?.canImport && <div className="inv-tone-green rounded-[12px] border px-4 py-3"><div className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="h-4 w-4" />Ready to import</div><div className="mt-2 grid gap-1 sm:grid-cols-2">{importAnalysis.sheets.map(sheet => <div key={`${sheet.name}-${sheet.category}`} className="flex items-center justify-between gap-3 rounded-lg bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"><span className="truncate">{sheet.name}</span><b>{sheet.rows} rows</b></div>)}</div></div>}
      {importAnalysis?.canImport && importAnalysis.assignments && <AssignmentPreviewPanel preview={importAnalysis.assignments} />}
      {importError && <div className="inv-tone-red flex items-start gap-3 rounded-[12px] border px-4 py-3 text-sm"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><div><b>Import needs attention</b><p className="mt-0.5 leading-5">{importError}</p></div></div>}
    </Shell>}

    {form && <Shell title={{ asset: 'Register asset', allocation: `Assign ${form.row?.assetCode}`, return: `Return ${form.row?.asset?.assetCode}`, repair: `Record repair for ${form.row?.assetCode}`, recharge: `Record recharge for ${form.row?.phoneNumber}` }[form.mode] ?? ''} subtitle={form.mode === 'allocation' || form.mode === 'repair' ? [form.row?.assetType?.name, form.row?.brandModel].filter(Boolean).join(' · ') : form.mode === 'return' ? `${form.row?.employeeName ?? ''}${form.row?.fromDate ? ` · since ${formatDate(form.row.fromDate)}` : ''}` : undefined} onClose={() => setForm(null)} onSubmit={event => submit(event as FormEvent<HTMLFormElement>)} busy={save.isPending} submitLabel={{ asset: 'Register asset', allocation: 'Assign', return: 'Record return', repair: 'Record repair', recharge: 'Record recharge' }[form.mode] ?? 'Save'} width={form.mode === 'asset' ? 640 : 520}><div className="grid gap-4 sm:grid-cols-2">
      {form.mode === 'asset' && <><Field name="assetCode" label="Asset ID"><input name="assetCode" maxLength={40} placeholder={nextCode ?? 'Given automatically'} className="apex-input rounded-xl px-3 py-2.5 uppercase" /><span className="text-xs font-normal text-[var(--text-secondary)]">{assetCodeHint}</span></Field><Field name="brandModel" label="Brand / Model" required /><Field name="assetTypeId" label="Asset Type" required><select name="assetTypeId" required onChange={event => { setCustomAssetType(event.target.value === '__OTHER__'); setTypeChoice({ form: form!, id: event.target.value }); }} className="apex-input rounded-xl px-3 py-2.5"><option value="">Select asset type</option>{data.types.filter(x => x.isActive).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="__OTHER__">OTHER — ADD NEW TYPE</option></select></Field>{customAssetType && <Field name="customAssetType" label="New Asset Type" required><input name="customAssetType" required autoFocus placeholder="Enter the new asset type" className="apex-input rounded-xl px-3 py-2.5 uppercase" /></Field>}{customAssetType && <Field name="codePrefix" label="Asset ID prefix"><input name="codePrefix" maxLength={6} pattern="[A-Za-z]{1,6}" title="1 to 6 letters, like L or CPU" placeholder="e.g. TAB for tablets" className="apex-input rounded-xl px-3 py-2.5 uppercase" /><span className="text-xs font-normal text-[var(--text-secondary)]">New assets of this type get IDs like TAB-01, TAB-02.</span></Field>}<Field name="ownership" label="Owned / Rent" required><select name="ownership" required className="apex-input rounded-xl px-3 py-2.5"><option value="OWNED">Owned</option><option value="RENTED">Rented</option></select></Field><Field name="specification" label="Specification" /><Field name="modelNumber" label="Model Number" /><Field name="vendorName" label="Vendor Name" /><Field name="acquisitionDate" label="Purchase / Issue Date" type="date" /><Field name="vendorReturnDate" label="Vendor Return Date" type="date" /><Field name="purchaseCost" label="Purchase Cost" type="number" /><Field name="monthlyRent" label="Monthly Rent" type="number" /><Field name="chargerIncluded" label="Charger (Yes / No)"><select name="chargerIncluded" className="apex-input rounded-xl px-3 py-2.5"><option value="false">No</option><option value="true">Yes</option></select></Field></>}
      {form.mode === 'allocation' && <><EmployeeField employees={employeeOptions} /><Field name="branch" label="Branch" /><Field name="fromDate" label="From Date" type="date" required /><Field name="conditionAtIssue" label="Condition at Issue" /><Field name="hodManagerName" label="HOD / Manager" /><Field name="remarks" label="Remarks" /></>}
      {form.mode === 'return' && <><Field name="toDate" label="Return Date" type="date" required /><Field name="conditionAtReturn" label="Condition at Return" /><Field name="repairingCost" label="Repairing Cost" type="number" /><Field name="repairingDate" label="Repairing Date" type="date" /><label className="flex items-center gap-2 text-sm"><input name="needsRepair" type="checkbox" /> Send asset for repair</label><Field name="remarks" label="Remarks" /></>}
      {form.mode === 'repair' && <><input type="hidden" name="brand" value={form.row?.brandModel ?? ''} /><Field name="issues" label="Issues" required /><Field name="specification" label="Specification"><input name="specification" defaultValue={form.row?.specification ?? ''} className="apex-input rounded-xl px-3 py-2.5" /></Field><Field name="reportedDate" label="Reported Date" type="date" /><Field name="repairingDate" label="Repairing Date" type="date" /><Field name="repairVendor" label="Repair Vendor" /><Field name="estimatedCost" label="Estimated Cost" type="number" /></>}
      {form.mode === 'recharge' && <><Field name="billingMonth" label="Billing Month" type="month" required /><Field name="rechargeDate" label="Recharge Date" type="date" required /><Field name="dueDate" label="Next Due Date" type="date" /><Field name="plan" label="Plan"><input name="plan" defaultValue={form.row?.plan ?? ''} className="apex-input rounded-xl px-3 py-2.5" /></Field><Field name="amount" label="Amount" type="number" required /></>}
    </div></Shell>}
    {confirmDialog}
  </div>;
}
