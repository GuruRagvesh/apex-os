'use client';

import { OpenAssetForm } from './waiting-form-dialog';
import { FormEvent, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';
import toast from 'react-hot-toast';
import Link from 'next/link';
import { AlertCircle, Archive, BarChart3, CheckCircle2, ChevronDown, ChevronRight, Download, FileSpreadsheet, History, Package, UserCheck, RotateCcw, Search, Send, Upload, X } from 'lucide-react';
import { SendAssetFormDialog } from './send-asset-form-dialog';
import { EditRecordDialog, RecordRow, ResolveRecordDialog } from './record-dialogs';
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
    <span className="apex-badge-danger inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold"><AlertCircle size={12} /> Check with HR</span>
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

/** Statuses of assets that have left the company (asset-states.ts on the server): no Assign or Repair. */
const LEFT_COMPANY = ['RETURNED_TO_VENDOR', 'SCRAPPED', 'SOLD', 'LOST'];

function Status({ value }: { value?: string }) {
  const label = value || 'UNKNOWN';
  if (['RESERVED', 'RETURN_PENDING'].includes(label)) {
    // Held by an open asset form: the form decides what happens next.
    return <span title={label === 'RESERVED' ? 'On an asset form waiting for the employee' : 'Handed over; waiting for HR to check it in'} className="apex-badge-info inline-flex px-2.5 py-1 text-xs font-semibold">{label.replaceAll('_', ' ')}</span>;
  }
  const positive = ['AVAILABLE', 'ACTIVE', 'PAID', 'APPROVED', 'CLOSED', 'COMPLETED'].includes(label);
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${positive ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>{label.replaceAll('_', ' ')}</span>;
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

function Table({ columns, rows, actions, onRowClick, rowClass }: { columns: Array<{ key: string; label: string; render?: (row: any) => React.ReactNode }>; rows: any[]; actions?: (row: any) => React.ReactNode; onRowClick?: (row: any) => void; rowClass?: (row: any) => string }) {
  return <div className="relative h-[clamp(24rem,calc(100vh-13rem),48rem)] overflow-hidden rounded-xl border-2 border-[#173f73] bg-[var(--surface-card)] shadow-sm"><div className="inventory-table-scroll h-full overflow-auto"><table className="min-w-full border-separate border-spacing-0 text-left text-sm">
    <thead className="sticky top-0 z-20 bg-[#0b2f64] text-xs uppercase tracking-wide text-white shadow-[0_2px_5px_rgba(15,23,42,0.28)]"><tr>{columns.map((c, index) => <th key={c.key} scope="col" className={`sticky top-0 z-20 h-[46px] whitespace-nowrap bg-[#0b2f64] px-4 py-0 font-semibold ${index ? 'border-l border-blue-800' : ''}`}>{c.label}</th>)}{actions && <th scope="col" className="sticky top-0 z-20 h-[46px] border-l border-blue-800 bg-[#0b2f64] px-4 py-0 font-semibold">Actions</th>}</tr></thead>
    <tbody>{rows.map((row, i) => <tr key={row.id ?? i} onClick={openRow(onRowClick, row)} onKeyDown={openRow(onRowClick, row)} tabIndex={onRowClick ? 0 : undefined} title={onRowClick ? 'Open to edit' : undefined} className={`border-t border-[var(--border-primary)] hover:bg-[var(--bg-tertiary)] ${onRowClick ? 'cursor-pointer' : ''} ${rowClass?.(row) ?? ''}`}>{columns.map((c, index) => <td key={c.key} className={`max-w-xs px-4 py-3 text-[var(--text-primary)] ${index ? 'border-l border-[var(--border-subtle)]' : ''}`}>{c.render ? c.render(row) : valueText(row[c.key])}</td>)}{actions && <td className="whitespace-nowrap border-l border-[var(--border-subtle)] px-4 py-3">{actions(row)}</td>}</tr>)}</tbody>
  </table></div><span aria-hidden="true" className="inventory-scrollbar-header-cap pointer-events-none absolute right-0 top-0 z-40 h-[46px] w-3 bg-[#0b2f64]" /></div>;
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

export default function AssetManagementPage() {
  const { user, hasHydrated } = useAuthStore();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const quickActionsRef = useRef<HTMLDetailsElement>(null);
  const [tab, setTab] = useState<Tab>('registry'); const [query, setQuery] = useState('');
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
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(user?.role?.name ?? '');
  // HR (a flag, not a role) runs asset forms but does not manage the rest of the inventory.
  const isHR = Boolean((user as any)?.isHR);
  const allowed = isAdmin || isHR;
  // HR records new stock (Registry → Register asset) and runs asset forms; the rest of Inventory is admin-only.
  // HR also sees Allocations & Returns, to resolve "Check with HR" records and correct details.
  const HR_TABS: Tab[] = ['registry', 'allocations', 'forms'];
  const visibleTabs = isAdmin ? tabs : tabs.filter(t => HR_TABS.includes(t.id));
  const activeTab: Tab = isAdmin || HR_TABS.includes(tab) ? tab : 'forms';
  const loadSection = (section: Section) => isAdmin ? loadAssetSection(section)
    : section === 'allocations' || section === 'allocation-history' ? r<AssetData>(api.get('/asset-registry/allocations', { params: { section } }))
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
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const summaryQuery = useQuery({
    queryKey: ['asset-management', 'registry'],
    queryFn: () => loadSection('registry'),
    enabled: hasHydrated && allowed && summaryOpen,
    staleTime: 30_000,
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
    staleTime: 15_000,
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
      const employee = employeeOptions.find(option => option.id === raw.employeeId);
      save.mutate({ url: '/assets/allocations', body: { ...raw, employeeName: employee?.name, assetId: form?.row?.id } });
    }
    if (mode === 'return') save.mutate({ url: `/assets/allocations/${form?.row?.id}/return`, body: { ...raw, needsRepair: raw.needsRepair === 'on' } });
    if (mode === 'repair') save.mutate({ url: '/assets/repairs', body: { ...raw, assetId: form?.row?.id } });
    if (mode === 'recharge') save.mutate({ url: `/assets/mobile/${form?.row?.id}/recharges`, body: raw });
  };

  return <div className="inventory-management space-y-3 pb-4 pt-0 text-[var(--text-primary)] sm:pb-6 lg:pb-8">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start"><h1 className="apex-page-title">Inventory Management</h1>{!isAdmin && <div className="flex flex-wrap gap-2 self-start sm:self-auto"><button type="button" onClick={() => setSummaryOpen(true)} className="apex-btn apex-btn-primary inline-flex items-center gap-2 rounded-control"><BarChart3 size={14} /> Asset summary</button><button type="button" onClick={() => { setTab('registry'); setCustomAssetType(false); setForm({ mode: 'asset' }); }} className="apex-btn apex-btn-secondary inline-flex items-center gap-2 rounded-control"><Package size={14} /> Register asset</button><button type="button" onClick={() => setSendFormOpen(true)} className="apex-btn apex-btn-primary inline-flex items-center gap-2 rounded-control"><Send size={14} /> Send asset form</button></div>}{isAdmin && <div className="flex flex-wrap items-start gap-2 self-start sm:self-auto"><button type="button" onClick={() => setSummaryOpen(true)} className="apex-btn apex-btn-primary inline-flex items-center gap-2 rounded-control"><BarChart3 size={14} /> Asset summary</button><details ref={quickActionsRef} className="group relative"><summary className="apex-btn apex-btn-primary flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold marker:content-none">Quick actions <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /></summary><div className="absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-xl border border-[var(--border-primary)] bg-[var(--surface-card)] p-1.5 shadow-xl"><button type="button" onClick={() => { quickActionsRef.current?.removeAttribute('open'); setSendFormOpen(true); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"><Send className="h-4 w-4 text-blue-600" /> Send asset form</button><button type="button" onClick={() => { quickActionsRef.current?.removeAttribute('open'); setTab('registry'); setCustomAssetType(false); setForm({ mode: 'asset' }); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"><Package className="h-4 w-4 text-blue-600" /> Register asset</button><button type="button" onClick={() => { quickActionsRef.current?.removeAttribute('open'); setImportOpen(true); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"><Upload className="h-4 w-4 text-blue-600" /> Import workbook</button><button type="button" onClick={() => { quickActionsRef.current?.removeAttribute('open'); setIssuersOpen(true); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"><UserCheck className="h-4 w-4 text-blue-600" /> Who issues assets</button><button type="button" onClick={() => { quickActionsRef.current?.removeAttribute('open'); exportCsv(); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"><Download className="h-4 w-4 text-blue-600" /> Export</button></div></details></div>}</header>
    <div className="!mt-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-[var(--border-primary)]"><nav className="flex min-w-0 max-w-full gap-1 overflow-x-auto">{visibleTabs.map(t => <button key={t.id} onMouseEnter={() => { if (t.id !== 'forms') void qc.prefetchQuery({ queryKey: ['asset-management', t.id], queryFn: () => loadSection(t.id as DataTab), staleTime: 30_000 }); }} onClick={() => { setTab(t.id); setQuery(''); setShowHistory(false); }} className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${activeTab === t.id ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>{t.label}{t.id === 'requests' && pendingAssetTickets > 0 && <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-xs font-semibold leading-5 text-white" aria-label={`${pendingAssetTickets} waiting for a decision`}>{pendingAssetTickets}</span>}</button>)}</nav>{activeTab !== 'registry' && <div className="mb-2 flex w-full items-center gap-2 sm:w-auto">{activeTab === 'allocations' && <button type="button" aria-pressed={showHistory} onClick={() => { setShowHistory(v => !v); setQuery(''); }} title={showHistory ? 'Back to assets held now and recent returns' : 'Returns older than 3 months, assignments before 1 April 2026 and people not in Apex'} className={`apex-btn ${showHistory ? 'apex-btn-primary' : 'apex-btn-secondary'} inline-flex items-center gap-2 rounded-control`}><History size={14} /> {showHistory ? 'Back to current' : 'History'}</button>}<label className="relative block min-w-0 flex-1 sm:w-72 sm:flex-none"><span className="sr-only">Search inventory records</span><Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder={inHistory ? 'Search history…' : `Search ${tabs.find(t => t.id === activeTab)?.label.toLowerCase()}…`} className="apex-input w-full rounded-xl py-2 pr-3 text-sm" style={{ paddingLeft: '2.5rem' }} /></label></div>}</div>
    {data.needsCheck.length > 0 && activeTab !== 'forms' && <div role="note" className="!mt-4 flex gap-3 rounded-card border border-[var(--danger-fill)] bg-[var(--surface-card)] p-4 text-sm">
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger-text)]" />
      <div className="min-w-0">
        <p className="font-semibold text-[var(--danger-text)]">{data.needsCheck.length === 1 ? '1 asset has' : `${data.needsCheck.length} assets have`} an unclear record. Check with HR before changing {data.needsCheck.length === 1 ? 'it' : 'them'}.</p>
        <p className="mt-0.5 text-[var(--text-secondary)]">Find out what really happened (ask the person or check the asset), then press Resolve to record it.</p>
        <ul className="mt-2 space-y-2 text-[var(--text-secondary)]">{data.needsCheck.map((row: any) => <li key={row.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <span className="min-w-0 flex-1"><span className="font-semibold text-[var(--text-primary)]">{row.asset?.assetCode}</span> · {row.employeeName}{row.remarks ? ` · ${row.remarks.replace(/^Unclear record:\s*/i, '').replace(/\s*Check with HR\.?$/i, '')}` : ''}</span>
          <button type="button" onClick={() => setRecordDialog({ mode: 'resolve', row })} className="apex-btn apex-btn-secondary shrink-0 rounded-control">Resolve</button>
        </li>)}</ul>
      </div>
    </div>}
    {activeTab === 'registry' && <section className="!mt-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <label className="relative block min-w-[240px] flex-1 xl:max-w-sm"><span className="sr-only">Search inventory records</span><Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${tabs.find(t => t.id === activeTab)?.label.toLowerCase()}…`} className="apex-input w-full rounded-xl py-2 pr-3 text-sm" style={{ paddingLeft: '2.5rem' }} /></label>
        {activeTab === 'registry' && <>
          <label><span className="sr-only">Filter by employee name</span><select aria-label="Filter by employee name" value={registryFilters.name} onChange={e => setRegistryFilters(current => ({ ...current, name: e.target.value }))} className="apex-input min-w-[165px] rounded-xl px-3 py-2 text-sm"><option value="">All employees</option>{registryFilterOptions.names.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
          <label><span className="sr-only">Filter by ownership</span><select aria-label="Filter by ownership" value={registryFilters.ownership} onChange={e => setRegistryFilters(current => ({ ...current, ownership: e.target.value }))} className="apex-input min-w-[145px] rounded-xl px-3 py-2 text-sm"><option value="">Owned or rented</option>{registryFilterOptions.ownerships.map(ownership => <option key={ownership} value={ownership}>{ownership}</option>)}</select></label>
          <label><span className="sr-only">Filter by asset type</span><select aria-label="Filter by asset type" value={registryFilters.type} onChange={e => setRegistryFilters(current => ({ ...current, type: e.target.value }))} className="apex-input min-w-[145px] rounded-xl px-3 py-2 text-sm"><option value="">All asset types</option>{registryFilterOptions.types.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label><span className="sr-only">Filter by asset status</span><select aria-label="Filter by asset status" value={registryFilters.status} onChange={e => setRegistryFilters(current => ({ ...current, status: e.target.value }))} className="apex-input min-w-[135px] rounded-xl px-3 py-2 text-sm"><option value="">All statuses</option>{registryFilterOptions.statuses.map(status => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}</select></label>
          {registryFiltersActive && <button type="button" onClick={clearRegistryFilters} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-sm font-semibold text-[var(--accent-text)] hover:bg-[var(--bg-tertiary)]"><X className="h-4 w-4" /> Clear</button>}
        </>}
      </div>
    </section>}
    <div className="!mt-5">{(activeTab === 'forms' ? formsQuery.isLoading : dataQuery.isLoading) ? <div className="h-80 animate-pulse rounded-2xl bg-[var(--bg-secondary)]" /> : rowsForTab.length === 0 ? <Empty label={inHistory ? 'history' : tabs.find(t => t.id === activeTab)!.label.toLowerCase()} onImport={!isAdmin || inHistory || activeTab === 'requests' || activeTab === 'forms' ? undefined : () => setImportOpen(true)} description={inHistory ? 'Returns older than 3 months and records from before 1 April 2026 appear here.' : activeTab === 'forms' ? 'Send an asset form to an employee. It appears here and updates as they fill it in.' : activeTab === 'requests' ? 'Employee asset request, return, replacement, repair and damage tickets will appear here as soon as they are raised.' : undefined} /> : <>
      {activeTab === 'registry' && <Table rows={filteredAssets} onRowClick={x => setEditRow({ section: 'registry', row: x })} columns={[{ key: 'assetCode', label: 'Asset ID', render: x => <AssetCode code={x.assetCode} unclear={x.allocations?.[0]?.workflowStatus === CHECK_WITH_HR} note={x.allocations?.[0]?.remarks} /> }, { key: 'assetType', label: 'Type', render: x => x.assetType?.name ?? '—' }, { key: 'brandModel', label: 'Brand / Model' }, { key: 'specification', label: 'Specification' }, { key: 'modelNumber', label: 'Model No.' }, { key: 'ownership', label: 'Owned / Rent' }, { key: 'vendorName', label: 'Vendor' }, { key: 'acquisitionDate', label: 'Purchase / Intake', render: x => formatDate(x.acquisitionDate) }, { key: 'issuedOn', label: 'Issued On', render: x => formatDate(x.allocations?.[0]?.fromDate) }, { key: 'vendorReturnDate', label: 'Vendor Return', render: x => formatDate(x.vendorReturnDate) }, { key: 'purchaseCost', label: 'Purchase Cost', render: x => formatMoney(x.purchaseCost) }, { key: 'monthlyRent', label: 'Monthly Rent', render: x => formatMoney(x.monthlyRent) }, { key: 'status', label: 'Status', render: x => <Status value={x.status} /> }, { key: 'employee', label: 'Current Employee', render: x => x.allocations?.[0]?.employeeName ?? '—' }]} actions={!isAdmin ? undefined : x => <div className="flex gap-2">{!['ALLOCATED', 'RESERVED', 'RETURN_PENDING', ...LEFT_COMPANY].includes(x.status) &&<button onClick={() => setForm({ mode: 'allocation', row: x })} className="font-semibold text-blue-700">Assign</button>}{!LEFT_COMPANY.includes(x.status) && <button onClick={() => setForm({ mode: 'repair', row: x })} className="font-semibold text-amber-700">Repair</button>}</div>} />}
      {activeTab === 'allocations' && <Table rows={filtered(data.allocations)} onRowClick={x => { const flagged = !x.returned && x.workflowStatus === CHECK_WITH_HR; setRecordDialog(flagged ? { mode: 'resolve', row: data.needsCheck.find((n: any) => n.id === x.id) ?? x } : { mode: 'edit', row: x }); }} columns={[{ key: 'asset', label: 'Asset ID', render: x => <AssetCode code={x.asset?.assetCode} unclear={!x.returned && x.workflowStatus === CHECK_WITH_HR} note={x.remarks} /> }, { key: 'employeeName', label: 'Employee' }, { key: 'branch', label: 'Branch' }, { key: 'fromDate', label: 'From', render: x => formatDate(x.fromDate) }, { key: 'toDate', label: 'To', render: x => formatDate(x.toDate) }, { key: 'returned', label: 'Returned', render: x => x.returned ? 'Yes' : 'No' }, { key: 'conditionAtIssue', label: 'Issue condition' }, { key: 'conditionAtReturn', label: 'Return condition' }, { key: 'hodManagerName', label: 'HOD / Manager' }, { key: 'workflowStatus', label: 'Workflow', render: x => <Status value={x.workflowStatus} /> }, ...(inHistory ? [{ key: 'historyReason', label: 'Why in history' }] : [])]} actions={x => {
        const flagged = !x.returned && x.workflowStatus === CHECK_WITH_HR;
        const full = data.needsCheck.find((n: any) => n.id === x.id) ?? x;
        return <div className="flex gap-3">
          {flagged && <button onClick={() => setRecordDialog({ mode: 'resolve', row: full })} className="font-semibold text-[var(--danger-text)]">Resolve</button>}
          {isAdmin && !inHistory && !x.returned && !flagged && <button onClick={() => setForm({ mode: 'return', row: x })} className="inline-flex items-center gap-1 font-semibold text-blue-700"><RotateCcw className="h-4 w-4" /> Return</button>}
          <button onClick={() => setRecordDialog({ mode: 'edit', row: x })} className="font-semibold text-[var(--accent-text)]">Edit</button>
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
      ]} actions={(x: AssetForm) => <OpenAssetForm form={x} className="font-semibold text-[var(--accent-text)]">{x.purpose === 'HANDOVER' && x.status === 'SUBMITTED' ? 'Check in' : x.status === 'SIGNED_COPY_RECEIVED' ? 'Check copy' : 'Open'}</OpenAssetForm>} />}
      {activeTab === 'requests' && <Table rows={filtered(data.requests)} rowClass={x => waitingForHr(x) ? 'inventory-row-attention' : ''} columns={[{ key: 'requestCode', label: 'Ticket ID' }, { key: 'requestType', label: 'Request Type', render: x => requestTypeLabel(x.requestType) }, { key: 'employeeName', label: 'Raised By' }, { key: 'department', label: 'Department' }, { key: 'requestedItems', label: 'Asset(s)', render: requestedItemsLabel }, { key: 'reason', label: 'Request / Issue' }, { key: 'priority', label: 'Priority' }, { key: 'status', label: 'Status', render: x => <Status value={x.status} /> }, { key: 'createdAt', label: 'Raised On', render: x => formatDate(x.createdAt) }]} actions={x => x.ticketId ? <Link href={`/tickets/${x.ticketId}`} className="font-semibold text-[var(--accent-text)]">Open</Link> : x.status === 'SUBMITTED' && <div className="flex gap-2"><button onClick={() => save.mutate({ url: `/assets/requests/${x.id}`, patch: true, body: { status: 'APPROVED', adminOwner: user?.name } })} className="font-semibold text-emerald-700">Approve</button><button onClick={() => save.mutate({ url: `/assets/requests/${x.id}`, patch: true, body: { status: 'REJECTED', adminOwner: user?.name } })} className="font-semibold text-red-700">Reject</button></div>} />}
      {activeTab === 'rentals' && <Table rows={filtered(data.rentals)} onRowClick={x => setEditRow({ section: 'rentals', row: x })} columns={[{ key: 'periodMonth', label: 'Month', render: x => formatDate(x.periodMonth) }, { key: 'asset', label: 'Asset ID', render: x => x.asset?.assetCode }, { key: 'assetDetails', label: 'Specific Asset', render: x => x.asset ? `${x.asset.brandModel}${x.asset.modelNumber ? ` · ${x.asset.modelNumber}` : ''}` : '—' }, { key: 'ownership', label: 'Ownership', render: x => x.asset?.ownership ?? '—' }, { key: 'vendorName', label: 'Vendor' }, { key: 'employeeName', label: 'Employee' }, { key: 'branch', label: 'Branch' }, { key: 'monthlyRent', label: 'Monthly Rent', render: x => formatMoney(x.monthlyRent) }, { key: 'approvedBy', label: 'Approved By' }, { key: 'paid', label: 'Paid', render: x => x.paid ? <Status value="PAID" /> : <Status value="UNPAID" /> }]} actions={x => !x.paid && <button onClick={() => save.mutate({ url: `/assets/rentals/${x.id}`, patch: true, body: { paid: true, approvedBy: x.approvedBy || user?.name } })} className="font-semibold text-emerald-700">Mark paid</button>} />}
      {activeTab === 'mobile' && <Table rows={filtered(data.mobile)} onRowClick={x => setEditRow({ section: 'mobile', row: x })} columns={[{ key: 'employeeName', label: 'Employee' }, { key: 'branch', label: 'Branch' }, { key: 'model', label: 'Model' }, { key: 'simProvider', label: 'SIM Provider' }, { key: 'phoneNumber', label: 'Assigned Number' }, { key: 'plan', label: 'Plan' }, { key: 'amount', label: 'Amount', render: x => formatMoney(x.amount) }, { key: 'lastRechargeDate', label: 'Last Recharge', render: x => formatDate(x.lastRechargeDate) }, { key: 'dueDate', label: 'Due Date', render: x => formatDate(x.dueDate) }, { key: 'status', label: 'Status', render: x => <Status value={x.status} /> }]} actions={x => <div className="flex gap-2"><button onClick={() => setForm({ mode: 'recharge', row: x })} className="font-semibold text-blue-700">Recharge</button><button onClick={() => save.mutate({ url: `/assets/mobile/${x.id}`, patch: true, body: { status: x.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' } })} className="font-semibold text-slate-700">{x.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}</button></div>} />}
      {activeTab === 'repairs' && <Table rows={filtered(data.repairs)} onRowClick={x => setEditRow({ section: 'repairs', row: x })} columns={[{ key: 'asset', label: 'Asset ID', render: x => x.asset?.assetCode ?? 'Unmatched' }, { key: 'brand', label: 'Company / Brand' }, { key: 'specification', label: 'Specification' }, { key: 'issues', label: 'Issues' }, { key: 'repairingDate', label: 'Repair Date', render: x => formatDate(x.repairingDate) }, { key: 'repairVendor', label: 'Vendor' }, { key: 'finalCost', label: 'Cost', render: x => formatMoney(x.finalCost ?? x.estimatedCost) }, { key: 'status', label: 'Status', render: x => <Status value={x.status} /> }]} actions={x => x.status !== 'COMPLETED' && <button onClick={() => save.mutate({ url: `/assets/repairs/${x.id}`, patch: true, body: { status: 'COMPLETED', completedDate: new Date().toISOString() } })} className="font-semibold text-emerald-700">Complete</button>} />}
    </>}</div>

    {recordDialog?.mode === 'resolve' && <ResolveRecordDialog row={recordDialog.row} onClose={() => setRecordDialog(null)} onDone={async () => { setRecordDialog(null); await refresh(); }} />}
    {recordDialog?.mode === 'edit' && <EditRecordDialog row={recordDialog.row} onClose={() => setRecordDialog(null)} onDone={async () => { setRecordDialog(null); await refresh(); }} />}
    {editRow && <EditRowDialog section={editRow.section} row={editRow.row} types={data.types} onClose={() => setEditRow(null)} onDone={async () => { setEditRow(null); await refresh(); }} />}
    {summaryOpen && <AssetSummaryDialog stock={(summaryQuery.data as AssetData | undefined)?.stock ?? []} loading={summaryQuery.isLoading} onClose={() => setSummaryOpen(false)} />}
    {issuersOpen && <IssuersDialog onClose={() => setIssuersOpen(false)} />}
    {sendFormOpen && <SendAssetFormDialog onClose={() => setSendFormOpen(false)} onSent={async () => { setSendFormOpen(false); setTab('forms'); await qc.invalidateQueries({ queryKey: ['asset-forms'] }); await qc.invalidateQueries({ queryKey: ['asset-management'] }); }} />}
    {importOpen && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-4 backdrop-blur-[3px] sm:p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="inventory-import-title" className="inventory-modal my-auto max-h-[calc(100vh-2rem)] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-primary)] shadow-[0_28px_90px_rgba(2,6,23,0.45)]">
        <div className="flex items-start justify-between border-b border-[var(--border-subtle)] px-6 py-5 sm:px-7">
          <div className="flex gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"><Upload className="h-5 w-5" /></span><div><h2 id="inventory-import-title" className="text-xl font-bold">Import inventory workbook</h2></div></div>
          <button aria-label="Close import dialog" className="rounded-xl p-2 text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]" onClick={closeImport}><X className="h-5 w-5" /></button>
        </div>

        <div className="space-y-4 px-6 py-5 sm:px-7">

          <label className={`group flex cursor-pointer items-center gap-4 rounded-2xl border-2 border-dashed p-5 transition ${selectedFile ? 'border-blue-300 bg-blue-50/70 dark:border-blue-800 dark:bg-blue-950/25' : 'border-[var(--border-primary)] bg-[var(--bg-secondary)] hover:border-[var(--accent)]'}`}>
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-emerald-700 shadow-sm dark:bg-slate-900"><FileSpreadsheet className="h-7 w-7" /></span>
            <span className="min-w-0 flex-1 text-left">{selectedFile ? <><span className="block truncate font-semibold text-[var(--text-primary)]">{selectedFile.name}</span><span className="mt-0.5 block text-xs text-[var(--text-secondary)]">{(selectedFile.size / 1024 / 1024).toFixed(2)} MB · Click to choose a different workbook</span></> : <><span className="block font-semibold">Choose an Excel workbook</span><span className="mt-0.5 block text-xs text-[var(--text-secondary)]">.xlsx · Maximum 20 MB · Stored only in the configured local database</span></>}</span>
            <span className="apex-btn apex-btn-secondary shrink-0 rounded-xl px-3 py-2 text-xs font-semibold">Browse</span>
            <input ref={fileRef} type="file" accept=".xlsx" className="sr-only" onChange={event => chooseImportFile(event.target.files?.[0])} />
          </label>

          {analyzeImport.isPending && <div className="flex items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200"><span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />Analyzing sheets, headers and records…</div>}
          {importAnalysis?.canImport && <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950/35"><div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-200"><CheckCircle2 className="h-4 w-4" />Ready to import</div><div className="mt-2 grid gap-1 sm:grid-cols-2">{importAnalysis.sheets.map(sheet => <div key={`${sheet.name}-${sheet.category}`} className="flex items-center justify-between gap-3 rounded-lg bg-white/70 px-2.5 py-1.5 text-xs text-emerald-950 dark:bg-slate-950/25 dark:text-emerald-100"><span className="truncate">{sheet.name}</span><b>{sheet.rows} rows</b></div>)}</div></div>}
          {importAnalysis?.canImport && importAnalysis.assignments && <AssignmentPreviewPanel preview={importAnalysis.assignments} />}
          {importError && <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/35 dark:text-red-200"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><div><b>Import needs attention</b><p className="mt-0.5 leading-5">{importError}</p></div></div>}
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <button onClick={downloadTemplate} className="apex-btn apex-btn-secondary inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"><Download className="h-4 w-4" /> Download template</button>
          <div className="flex justify-end gap-2"><button onClick={closeImport} className="apex-btn apex-btn-secondary rounded-xl px-4 py-2.5 text-sm font-semibold">Cancel</button><button disabled={!selectedFile || !importAnalysis?.canImport || analyzeImport.isPending || upload.isPending} onClick={() => selectedFile && upload.mutate(selectedFile)} className="apex-btn apex-btn-primary min-w-32 rounded-xl px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">{upload.isPending ? 'Importing…' : 'Import data'}</button></div>
        </div>
      </div>
    </div>}

    {form && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4"><form onSubmit={submit} className="inventory-modal my-6 w-full max-w-2xl rounded-2xl border border-[var(--border-primary)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)] shadow-2xl"><div className="mb-5 flex justify-between"><div><h2 className="text-xl font-bold">{{ asset: 'Register asset', allocation: `Assign ${form.row?.assetCode}`, return: `Return ${form.row?.asset?.assetCode}`, repair: `Record repair for ${form.row?.assetCode}`, recharge: `Record recharge for ${form.row?.phoneNumber}` }[form.mode]}</h2></div><button className="rounded-lg p-1 hover:bg-[var(--bg-tertiary)]" type="button" onClick={() => setForm(null)}><X /></button></div><div className="grid gap-4 sm:grid-cols-2">
      {form.mode === 'asset' && <><Field name="assetCode" label="Asset ID"><input name="assetCode" maxLength={40} placeholder={nextCode ?? 'Given automatically'} className="apex-input rounded-xl px-3 py-2.5 uppercase" /><span className="text-xs font-normal text-[var(--text-secondary)]">{assetCodeHint}</span></Field><Field name="brandModel" label="Brand / Model" required /><Field name="assetTypeId" label="Asset Type" required><select name="assetTypeId" required onChange={event => { setCustomAssetType(event.target.value === '__OTHER__'); setTypeChoice({ form: form!, id: event.target.value }); }} className="apex-input rounded-xl px-3 py-2.5"><option value="">Select asset type</option>{data.types.filter(x => x.isActive).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="__OTHER__">OTHER — ADD NEW TYPE</option></select></Field>{customAssetType && <Field name="customAssetType" label="New Asset Type" required><input name="customAssetType" required autoFocus placeholder="Enter the new asset type" className="apex-input rounded-xl px-3 py-2.5 uppercase" /></Field>}{customAssetType && <Field name="codePrefix" label="Asset ID prefix"><input name="codePrefix" maxLength={6} pattern="[A-Za-z]{1,6}" title="1 to 6 letters, like L or CPU" placeholder="e.g. TAB for tablets" className="apex-input rounded-xl px-3 py-2.5 uppercase" /><span className="text-xs font-normal text-[var(--text-secondary)]">New assets of this type get IDs like TAB-01, TAB-02.</span></Field>}<Field name="ownership" label="Owned / Rent" required><select name="ownership" required className="apex-input rounded-xl px-3 py-2.5"><option value="OWNED">Owned</option><option value="RENTED">Rented</option></select></Field><Field name="specification" label="Specification" /><Field name="modelNumber" label="Model Number" /><Field name="vendorName" label="Vendor Name" /><Field name="acquisitionDate" label="Purchase / Issue Date" type="date" /><Field name="vendorReturnDate" label="Vendor Return Date" type="date" /><Field name="purchaseCost" label="Purchase Cost" type="number" /><Field name="monthlyRent" label="Monthly Rent" type="number" /><Field name="chargerIncluded" label="Charger (Yes / No)"><select name="chargerIncluded" className="apex-input rounded-xl px-3 py-2.5"><option value="false">No</option><option value="true">Yes</option></select></Field></>}
      {form.mode === 'allocation' && <><Field name="employeeId" label="Employee" required><select name="employeeId" required className="apex-input rounded-xl px-3 py-2.5"><option value="">Select employee</option>{employeeOptions.map(employee => <option key={employee.id} value={employee.id}>{employee.name}{employee.employeeId ? ` · ${employee.employeeId}` : ''}</option>)}</select></Field><Field name="branch" label="Branch" /><Field name="fromDate" label="From Date" type="date" required /><Field name="conditionAtIssue" label="Condition at Issue" /><Field name="hodManagerName" label="HOD / Manager" /><Field name="remarks" label="Remarks" /></>}
      {form.mode === 'return' && <><Field name="toDate" label="Return Date" type="date" required /><Field name="conditionAtReturn" label="Condition at Return" /><Field name="repairingCost" label="Repairing Cost" type="number" /><Field name="repairingDate" label="Repairing Date" type="date" /><label className="flex items-center gap-2 text-sm"><input name="needsRepair" type="checkbox" /> Send asset for repair</label><Field name="remarks" label="Remarks" /></>}
      {form.mode === 'repair' && <><input type="hidden" name="brand" value={form.row?.brandModel ?? ''} /><Field name="issues" label="Issues" required /><Field name="specification" label="Specification"><input name="specification" defaultValue={form.row?.specification ?? ''} className="rounded-xl border px-3 py-2.5" /></Field><Field name="reportedDate" label="Reported Date" type="date" /><Field name="repairingDate" label="Repairing Date" type="date" /><Field name="repairVendor" label="Repair Vendor" /><Field name="estimatedCost" label="Estimated Cost" type="number" /></>}
      {form.mode === 'recharge' && <><Field name="billingMonth" label="Billing Month" type="month" required /><Field name="rechargeDate" label="Recharge Date" type="date" required /><Field name="dueDate" label="Next Due Date" type="date" /><Field name="plan" label="Plan"><input name="plan" defaultValue={form.row?.plan ?? ''} className="rounded-xl border px-3 py-2.5" /></Field><Field name="amount" label="Amount" type="number" required /></>}
    </div><div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setForm(null)} className="apex-btn apex-btn-secondary rounded-xl px-4 py-2 text-sm font-semibold">Cancel</button><button disabled={save.isPending} className="apex-btn apex-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2 text-sm font-semibold disabled:opacity-50">Save <ChevronRight className="h-4 w-4" /></button></div></form></div>}
  </div>;
}
