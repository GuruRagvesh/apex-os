'use client';

import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { aiApi, taskTypesApi, workdayApi } from '@/lib/api';
import { usersApi } from '@apex/core-users/api';
import { ticketsApi, ticketTemplatesApi } from '@apex/operations-tickets-lifecycle/api';
import { departmentsApi } from '@apex/core-organization-departments/api';
import { projectsApi } from '@apex/operations-projects/api';
import { useAuthStore } from '@apex/core-identity';
import toast from 'react-hot-toast';
import { AlertTriangle, Check, ChevronDown, Clock, Copy, FileSpreadsheet, Info, Layers, Loader2, Plus, SlidersHorizontal, Sparkles, Trash2, Upload, User, X } from 'lucide-react';
import { TicketDefaultsPanel, DEFAULT_TICKET_DEFAULTS, readTicketDefaults, type TicketDefaults } from '@/components/settings/TicketDefaultsPanel';
import { formatRole } from '@apex/operations-tickets-lifecycle/shared/ticket-vocabulary';
import { cn, getInitials } from '@apex/shared-utilities';
import { ImportFormats } from '@/components/ui/import-formats';
import { MultiSelect } from '@apex/shared-ui/components/multi-select';
import { SearchableSelect, Select, TicketTag } from '@apex/shared-ui';
import { useTicketCreationGate } from '@apex/operations-tickets-lifecycle/components/ticket-creation-gate';
import {
  isActiveWorkdayRequiredError,
  PUNCH_IN_TO_CREATE_MESSAGE,
  WORKDAY_TODAY_QUERY_KEY,
} from '@apex/operations-tickets-lifecycle/shared/ticket-creation-gate';
import {
  companyDateTimeLocalToIso,
  companyPlanningNow,
  companyWallClockToIso,
  withStartDate,
} from '@apex/operations-tickets-lifecycle/shared/ticket-planning-date';
import {
  NO_RECURRENCE,
  RECURRENCE_END_PRESETS,
  RECURRENCE_OPTIONS,
  recurrencePayload,
  type RecurrenceChoice,
} from '@apex/operations-tickets-lifecycle/shared/ticket-recurrence';
import { draftRowFrom } from '@apex/operations-tickets-lifecycle/shared/ticket-nav-state';
import { useTicketNavState } from '@apex/operations-tickets-lifecycle/components/use-ticket-nav-state';
import { AssetTicketFields, assetDraftErrors, assetDraftPayload, emptyAssetDraft, useAssetTicketOptions, type AssetDraft } from './asset-ticket-fields';
import { api, unwrap } from '@apex/shared-auth';
import { QuickTicketTags, type QuickTicketTagsHandle, type QuickTicketTemplate } from '@apex/operations-tickets-lifecycle/components/quick-ticket-tags';

// ─── Request Types ──────────────────────────────────────────────────────────
// Task / Query / Help are real Ticket.type enum values (stored honestly). The
// labels below adapt a few fields per type to match the user's intent; anything
// not overridden falls back to the TASK label.
const REQUEST_TYPES = ['TASK', 'QUERY', 'HELP'] as const;
type RequestType = typeof REQUEST_TYPES[number];

const TYPE_META: Record<RequestType, { label: string; hint: string }> = {
  TASK:  { label: 'Task',  hint: 'Work to be done' },
  QUERY: { label: 'Query', hint: 'A question / clarification needed' },
  HELP:  { label: 'Help',  hint: 'Support / unblocking needed' },
};

const COMMON_LABELS = {
  title: 'Title', assignee: 'Assigned to', due: 'Due date',
  estimate: 'Estimated time', taskType: 'Task type',
};
const TYPE_LABELS: Record<RequestType, Partial<typeof COMMON_LABELS>> = {
  TASK:  {},
  QUERY: { title: 'Query', assignee: 'Ask / route to', due: 'Needed by', estimate: 'Expected effort', taskType: 'Query type' },
  HELP:  { title: 'What do you need help with?', assignee: 'Help from', due: 'Needed by', estimate: 'Expected effort', taskType: 'Help type' },
};
const labelFor = (type: RequestType, key: keyof typeof COMMON_LABELS) =>
  TYPE_LABELS[type][key] ?? COMMON_LABELS[key];

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const PRIORITY_COLORS: Record<string, string> = {
  LOW: 'text-slate-500', MEDIUM: 'text-blue-600', HIGH: 'text-orange-600', URGENT: 'text-red-600',
};
const EST_MINUTE_STEPS = [0, 5, 10, 15, 20, 30, 45];

// ─── Look (DESIGN.md) ────────────────────────────────────────────────────────
// Boxes 20px, inputs/buttons 12px corners, 40px fields, 12px grey labels.
// Colours come from the theme variables so every theme keeps working.
const BOX = 'rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] sm:p-5';
const BTN = 'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border text-[14px] font-semibold leading-5 transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const BTN_MD = `${BTN} h-10 px-4`;
const BTN_SM = `${BTN} h-8 px-3`;
/** Heading-row buttons, one size smaller (owner, 17 Dec 2026): 32px tall, 12px text. */
const BTN_XS = BTN.replace('text-[14px]', 'text-[12px]').replace('leading-5', 'leading-4') + ' h-8 px-3';
const OUTLINE = 'border-[var(--accent)] bg-[var(--surface-card)] text-[var(--accent)] enabled:hover:bg-[var(--accent-subtle)]';
const PRIMARY = 'border-[var(--accent)] bg-[var(--accent)] text-white enabled:hover:border-[var(--accent-hover)] enabled:hover:bg-[var(--accent-hover)]';
const DANGER = 'border-[#B91C1C] bg-[#B91C1C] text-white';
const ICON_CLOSE = 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]';
const FIELD = 'apex-input !rounded-[12px] !border-[var(--border-primary)] !bg-[var(--surface-card)] text-[14px] focus:!border-[var(--accent)]';
const INPUT = `${FIELD} h-10`;
const TEXTAREA = `${FIELD} min-h-[88px]`;
const LOCKED = 'apex-input h-10 cursor-not-allowed !rounded-[12px] !border-[var(--border-primary)] !bg-[var(--bg-tertiary)] text-[14px] !text-[var(--text-secondary)]';
const LABEL = 'mb-1.5 block text-[12px] font-bold leading-4 text-[var(--text-secondary)]';
const SEG = 'inline-flex w-max max-w-full flex-wrap gap-0.5 rounded-[12px] border border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-[3px]';
const segOpt = (on: boolean) => `inline-flex h-8 items-center whitespace-nowrap rounded-[10px] px-3 text-[14px] font-semibold transition-colors ${on ? 'bg-[var(--surface-card)] text-[var(--accent)] shadow-[0_1px_2px_rgba(0,11,43,.08)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`;
// Banners: amber = wait/warning, red = error, wash/blue = info.
const BANNER = 'flex items-start gap-2.5 rounded-[14px] border px-3.5 py-3 text-[14px] leading-5';
const WARN = 'border-[#F3E6B3] bg-[#FFFCEB] text-[#7A5A12]';
const ERR = 'border-[#F8DCDC] bg-[#FEF6F6] text-[#8F2F2F]';
const INFO = 'border-[var(--border-primary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]';

// Date / time inputs carry no timezone. They are company wall-clock values
// (Asia/Kolkata), the same on every browser, like the Excel import: a date +
// time is read in the company timezone, and a date alone keeps the system
// convention (18:30 IST = 13:00 UTC).
const localDateTimeInputToIso = companyDateTimeLocalToIso;
const combineDueDateTime = companyWallClockToIso;

interface TicketRow {
  key: string;
  type: RequestType;
  title: string;
  description: string;
  departmentId: string;
  taskTypeId: string;
  taskSubtypeId: string; // '' | id | '__custom__'
  customSubtype: string;
  assigneeIds: string[];
  targetDepartmentId: string; // QUERY/HELP only — cross-department routing target
  priority: string;
  outputTargetMinutes: string;
  startDate: string;
  startTime: string;
  dueDate: string;
  dueTime: string;
  estHours: string;
  estMinutes: string;
  projectId: string;
  scheduledEndAt: string;
  notes: string;
  recurrence: RecurrenceChoice;
  showAdvanced: boolean;
  errors: string[];
  /** Help only: an asset request to HR instead of general help. */
  asset: AssetDraft | null;
  aiReason?: string;
  aiBusy?: boolean;
}

let rowSeq = 0;
const newKey = () => `row-${Date.now()}-${rowSeq++}`;

export default function CreateTicketsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromUrl = searchParams.get('from');
  const preselectedProjectId = searchParams.get('projectId') || '';
  const preselectedProjectName = searchParams.get('projectName')
    ? decodeURIComponent(searchParams.get('projectName')!) : null;
  const { user } = useAuthStore();
  const qc = useQueryClient();

  const roleName = (user?.role as any)?.name ?? user?.role ?? '';
  const isTL = roleName === 'TEAM_LEAD';
  const isEmployee = roleName === 'EMPLOYEE' || roleName === 'INTERN';
  const canAssignAcrossDepartments = ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  const myDeptId = user?.department?.id ?? '';
  const lockDept = isTL || isEmployee;     // department fixed to own dept
  const lockAssignee = isEmployee;          // always self-assigned — TASK only, see isSelfLockedRow
  const [ticketDefaults, setTicketDefaults] = useState<TicketDefaults>(DEFAULT_TICKET_DEFAULTS);
  const [showTicketDefaults, setShowTicketDefaults] = useState(false);
  // Employee/Intern self-assign applies to TASK rows only — QUERY/HELP are requests
  // directed at someone else (often in another department), so a row's type decides
  // whether the self-lock actually applies, not just the creator's role.
  const isSelfLockedRow = (row: TicketRow) => lockAssignee && row.type === 'TASK';

  const makeRow = (): TicketRow => ({
    key: newKey(),
    type: 'TASK',
    title: '', description: '',
    departmentId: lockDept ? myDeptId : '',
    taskTypeId: '',
    taskSubtypeId: '',
    customSubtype: '',
    assigneeIds: (lockAssignee || (ticketDefaults.autoAssign && lockDept && myDeptId)) && user?.id ? [user.id] : [],
    targetDepartmentId: '',
    priority: ticketDefaults.defaultPriority,
    outputTargetMinutes: '',
    // Planning default: now, in company time. Editable and clearable; it starts
    // no timer and never sets actualStartAt (the ticket is created OPEN).
    startDate: companyPlanningNow().date, startTime: companyPlanningNow().time,
    dueDate: '', dueTime: '',
    estHours: '', estMinutes: '',
    projectId: preselectedProjectId,
    scheduledEndAt: '',
    notes: '',
    recurrence: NO_RECURRENCE,
    showAdvanced: false,
    errors: [],
    asset: null,
  });

  const [rows, setRows] = useState<TicketRow[]>([makeRow()]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let mounted = true;
    usersApi.getPreferences().then((raw: any) => {
      if (!mounted) return;
      const defaults = readTicketDefaults(raw);
      setTicketDefaults(defaults);
      setRows((current) => current.map((row) => row.title || row.description || row.notes || row.priority !== 'MEDIUM' || (row.assigneeIds.length > 0 && !(lockAssignee && row.assigneeIds.length === 1 && row.assigneeIds[0] === user.id))
        ? row : { ...row, priority: defaults.defaultPriority, assigneeIds: (lockAssignee || (defaults.autoAssign && lockDept && myDeptId)) ? [user.id] : [] }));
    }).catch(() => { /* Keep safe defaults if the preference service is unavailable. */ });
    return () => { mounted = false; };
  }, [user?.id, lockAssignee, lockDept, myDeptId]);

  // ── Unsaved draft (this tab, 30 minutes) ───────────────────────────────────
  // Only the non-text fields survive navigation and refresh: type, priority,
  // dates, estimate, recurrence and selected ids. Title, description, notes
  // and the custom subtype text are never stored. Submit or Cancel clears it.
  const draftPath = `/tickets/new${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
  const draft = useTicketNavState('ticket-new', draftPath, user?.id);
  const draftLoaded = useRef(false);
  useEffect(() => {
    if (!draft.checked || draftLoaded.current) return;
    draftLoaded.current = true;
    const saved = draft.restored;
    if (!saved) return;
    setRows(saved.rows.map((d) => {
      const row: TicketRow = {
        ...makeRow(), ...d, recurrence: { ...d.recurrence } as RecurrenceChoice,
        departmentId: lockDept ? myDeptId : d.departmentId,
      };
      if (isSelfLockedRow(row) && user?.id) row.assigneeIds = [user.id];
      return row;
    }));
  }, [draft.checked]); // eslint-disable-line react-hooks/exhaustive-deps
  // Runs on mount (skipped: nothing loaded yet) and then when rows change.
  useEffect(() => {
    if (!draftLoaded.current) return;
    draft.save({ rows: rows.map((r) => draftRowFrom(r)) });
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  // Creation needs an active workday. The backend enforces it; this mirrors
  // its answer so the page says why instead of failing on submit.
  const isAssetRow = (row: TicketRow) => row.type === 'HELP' && Boolean(row.asset);
  const assetOptions = useAssetTicketOptions(rows.some((row) => row.type === 'HELP'));
  const creationGate = useTicketCreationGate();
  const canCreate = creationGate.allowed;

  // ── Reference data ─────────────────────────────────────────────────────────
  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: () => departmentsApi.getAll() as Promise<any[]> });
  const { data: projectsRaw } = useQuery({ queryKey: ['projects'], queryFn: () => projectsApi.getAll() as Promise<any> });
  const { data: usersData } = useQuery({ queryKey: ['users'], queryFn: () => usersApi.getAll() as Promise<any> });
  const { data: creationAssigneesData } = useQuery({
    queryKey: ['ticket-creation-assignees'],
    queryFn: () => ticketsApi.getCreationAssignees() as Promise<any[]>,
    enabled: canAssignAcrossDepartments,
  });
  const { data: quickTagsData } = useQuery({
    queryKey: ['quick-ticket-templates'],
    queryFn: () => ticketTemplatesApi.list() as Promise<any>,
  });

  const projectList = useMemo(() => {
    if (!projectsRaw) return [];
    if (Array.isArray(projectsRaw)) return projectsRaw;
    if (Array.isArray(projectsRaw?.projects)) return projectsRaw.projects;
    return [];
  }, [projectsRaw]);
  const userList: any[] = usersData?.users ?? (Array.isArray(usersData) ? usersData : []);
  const creationAssignees: any[] = Array.isArray(creationAssigneesData) ? creationAssigneesData : [];

  // Task types are dept-scoped and rows can span departments, so fetch per dept on demand.
  const [taskTypesByDept, setTaskTypesByDept] = useState<Record<string, any[]>>({});
  const loadingDepts = useRef<Set<string>>(new Set());
  const ensureTaskTypes = useCallback((departmentId: string) => {
    if (!departmentId || taskTypesByDept[departmentId] || loadingDepts.current.has(departmentId)) return;
    loadingDepts.current.add(departmentId);
    taskTypesApi.getByDepartment(departmentId)
      .then((taskTypes: any) => {
        setTaskTypesByDept((previous) => ({
          ...previous,
          [departmentId]: Array.isArray(taskTypes) ? taskTypes : [],
        }));
      })
      .catch(() => {
        setTaskTypesByDept((previous) => ({ ...previous, [departmentId]: [] }));
      })
      .finally(() => loadingDepts.current.delete(departmentId));
  }, [taskTypesByDept]);

  useEffect(() => {
    const deptIds = new Set<string>();
    rows.forEach((row) => { if (row.departmentId) deptIds.add(row.departmentId); });
    (quickTagsData?.templates ?? []).forEach((template: any) => {
      if (template.departmentId) deptIds.add(template.departmentId);
    });
    deptIds.forEach(ensureTaskTypes);
  }, [rows, quickTagsData, ensureTaskTypes]);

  const taskTypesFor = (deptId: string): any[] => taskTypesByDept[deptId] ?? [];
  const subtypesFor = (deptId: string, taskTypeId: string): any[] =>
    taskTypesFor(deptId).find((t: any) => t.id === taskTypeId)?.subtypes ?? [];
  const usersFor = (deptId: string): any[] => {
    if (canAssignAcrossDepartments) return creationAssignees;
    const scoped = deptId ? userList.filter((u: any) => u.departmentId === deptId) : userList;
    if (isEmployee) return scoped.filter((u: any) => u.id === user?.id);
    return scoped;
  };
  const deptName = (id: string) => (Array.isArray(departments) ? departments.find((d: any) => d.id === id)?.name : '') ?? '';

  // Selectable TARGET departments for QUERY/HELP — fetched per type, never from
  // departmentsApi.getAll() (which is scoped to the caller's own/managed
  // department(s) for every non-admin role — exactly the list a QUERY/HELP
  // requester must NOT be limited to, since the whole point is asking a
  // department they don't belong to).
  const [targetDepartmentsByType, setTargetDepartmentsByType] = useState<Record<string, any[]>>({});
  const loadingTargetDeptTypes = useRef<Set<string>>(new Set());
  useEffect(() => {
    const types = new Set<string>();
    rows.forEach((row) => { if (row.type !== 'TASK') types.add(row.type); });
    types.forEach((type) => {
      if (targetDepartmentsByType[type] || loadingTargetDeptTypes.current.has(type)) return;
      loadingTargetDeptTypes.current.add(type);
      ticketsApi.getRoutingDepartments(type as 'QUERY' | 'HELP')
        .then((depts: any) => {
          setTargetDepartmentsByType((prev) => ({ ...prev, [type]: Array.isArray(depts) ? depts : [] }));
          // Safe to clear here too: targetDepartmentsByType[type] is now populated,
          // so the guard above already blocks a re-fetch via its other branch.
          loadingTargetDeptTypes.current.delete(type);
        })
        .catch((error: any) => {
          // Never cache a failure as "[]" — that would look identical to a
          // legitimately empty department list and permanently block retries.
          console.error('[tickets/new] Failed to load routing departments', { type, error });
          loadingTargetDeptTypes.current.delete(type);
        });
    });
  }, [rows, targetDepartmentsByType]);
  const targetDepartmentsFor = (type: RequestType): any[] => targetDepartmentsByType[type] ?? [];

  // QUERY/HELP routing recipients — fetched per (type, targetDepartmentId) combination,
  // never from usersApi.getAll(). The backend applies its own role-based visibility
  // (e.g. Employee/Intern QUERY is funneled to TL/Manager of the target department),
  // so the options this returns are already exactly what the current user may pick.
  const [routingOptionsByKey, setRoutingOptionsByKey] = useState<Record<string, any[]>>({});
  const loadingRoutingKeys = useRef<Set<string>>(new Set());
  useEffect(() => {
    const keys = new Set<string>();
    rows.forEach((row) => {
      if (row.type !== 'TASK' && row.targetDepartmentId) {
        keys.add(`${row.type}:${row.targetDepartmentId}`);
      }
    });
    keys.forEach((key) => {
      if (routingOptionsByKey[key] || loadingRoutingKeys.current.has(key)) return;
      loadingRoutingKeys.current.add(key);
      const [type, targetDepartmentId] = key.split(':');
      ticketsApi.getRoutingOptions(type as 'QUERY' | 'HELP', targetDepartmentId)
        .then((options: any) => setRoutingOptionsByKey((prev) => ({ ...prev, [key]: Array.isArray(options) ? options : [] })))
        .catch(() => setRoutingOptionsByKey((prev) => ({ ...prev, [key]: [] })));
    });
  }, [rows, routingOptionsByKey]);
  const routingOptionsFor = (type: RequestType, targetDepartmentId: string): any[] =>
    routingOptionsByKey[`${type}:${targetDepartmentId}`] ?? [];

  // ── Row handlers ─────────────────────────────────────────────────────────────
  const patchRow = (key: string, patch: Partial<TicketRow>) =>
    setRows((rs) => rs.map((row) => (row.key === key ? { ...row, ...patch, errors: [] } : row)));

  const setRowField = (key: string, field: keyof TicketRow, value: any) => {
    setRows((rs) => rs.map((row) => {
      if (row.key !== key) return row;
      const patch: any = { [field]: value, errors: [] };
      // Clearing Start Date clears Start Time too: a time needs a day.
      if (field === 'startDate') patch.startTime = withStartDate(row, value).startTime;
      return { ...row, ...patch };
    }));
  };

  const changeRowDepartment = (key: string, value: string) =>
    setRows((rs) => rs.map((row) => (row.key === key ? {
      ...row,
      departmentId: value,
      taskTypeId: '', taskSubtypeId: '', customSubtype: '',
      outputTargetMinutes: '',
      // Requesting-department change only clears the TASK assignee list (dept-scoped);
      // QUERY/HELP recipients are chosen from the separate Target Department, unaffected.
      assigneeIds: row.type === 'TASK' ? (lockAssignee || (ticketDefaults.autoAssign && value === myDeptId && user?.id) ? [user!.id] : []) : row.assigneeIds,
      errors: [],
    } : row)));

  // Switching Request Type resets the fields that only make sense for the previous
  // type: TASK's department-scoped assignee vs QUERY/HELP's target department + routed
  // recipient. Prevents e.g. a QUERY's cross-department pick silently surviving a
  // switch back to TASK.
  const changeRowType = (key: string, type: RequestType) =>
    setRows((rs) => rs.map((row) => (row.key === key ? {
      ...row,
      type,
      asset: null,
      targetDepartmentId: '',
      outputTargetMinutes: type === 'TASK' ? row.outputTargetMinutes : '',
      assigneeIds: ((isEmployee || (ticketDefaults.autoAssign && row.departmentId === myDeptId)) && type === 'TASK' && user?.id) ? [user.id] : [],
      errors: [],
    } : row)));

  // Changing the target department invalidates whatever recipient was picked for
  // the PREVIOUS target department (routing-options is keyed by targetDepartmentId,
  // so a stale assigneeIds selection would silently point at someone in the wrong
  // department otherwise).
  const changeRowTargetDepartment = (key: string, targetDepartmentId: string) =>
    setRows((rs) => rs.map((row) => (row.key === key ? {
      ...row,
      targetDepartmentId,
      assigneeIds: [],
      errors: [],
    } : row)));

  const changeRowTaskType = (key: string, value: string) =>
    setRows((rs) => rs.map((row) => (row.key === key ? {
      ...row, taskTypeId: value, taskSubtypeId: '', customSubtype: '', errors: [],
    } : row)));

  const addRow = () => setRows((rs) => [...rs, makeRow()]);
  const duplicateRow = (key: string) => setRows((rs) => {
    const idx = rs.findIndex((r) => r.key === key);
    if (idx === -1) return rs;
    const copy: TicketRow = { ...rs[idx], key: newKey(), errors: [], aiReason: '', aiBusy: false };
    return [...rs.slice(0, idx + 1), copy, ...rs.slice(idx + 1)];
  });
  const removeRow = (key: string) => setRows((rs) => (rs.length <= 1 ? rs : rs.filter((r) => r.key !== key)));

  const hasMeaningfulTicketData = rows.length > 1 || rows.some((row) =>
    Boolean(
      row.title.trim() || row.description.trim() || row.dueDate || row.dueTime ||
      row.estHours || row.estMinutes || row.notes.trim() || row.scheduledEndAt ||
      row.outputTargetMinutes || row.targetDepartmentId || row.recurrence.mode !== 'none' ||
      (!isSelfLockedRow(row) && row.assigneeIds.length > 0)
    ),
  );

  // The template editor may start from the parent ticket's current selections,
  // but these values are not applied to other ticket rows. Additional tickets
  // remain independent unless the user explicitly duplicates a ticket.
  const quickTagInitialDefaults = useMemo(() => {
    const parent = rows[0];
    return {
      departmentId: parent?.departmentId ?? (lockDept ? myDeptId : ''),
      taskTypeId: parent?.taskTypeId ?? '',
      taskSubtypeId: parent?.taskSubtypeId ?? '',
      priority: parent?.priority ?? 'MEDIUM',
      projectId: parent?.projectId ?? preselectedProjectId,
    };
  }, [rows, lockDept, myDeptId, preselectedProjectId]);

  const applyQuickTag = (template: QuickTicketTemplate) => {
    setRows((current) => current.map((row, index) => index !== 0 ? row : {
      ...row,
      type: 'TASK',
      title: template.title,
      description: template.description ?? '',
      departmentId: template.departmentId,
      taskTypeId: template.taskTypeId,
      taskSubtypeId: template.taskSubtypeId ?? '',
      customSubtype: '',
      assigneeIds: template.assigneeIds ?? [],
      targetDepartmentId: '',
      priority: template.priority ?? 'MEDIUM',
      outputTargetMinutes: '',
      startDate: '',
      startTime: '',
      dueDate: '',
      dueTime: '',
      estHours: template.estimatedMinutes ? String(Math.floor(template.estimatedMinutes / 60)) : '',
      estMinutes: template.estimatedMinutes ? String(template.estimatedMinutes % 60) : '',
      projectId: template.projectId ?? '',
      scheduledEndAt: '',
      notes: '',
      recurrence: NO_RECURRENCE,
      showAdvanced: false,
      errors: [],
    }));
    toast.success(`Applied Default Ticket: ${template.name}`);
  };

  const suggestPriority = async (key: string) => {
    const row = rows.find((r) => r.key === key);
    if (!row || !row.title.trim()) { toast.error('Enter a title first'); return; }
    patchRow(key, { aiBusy: true, aiReason: '' });
    try {
      const result = await aiApi.suggestPriority(row.title, row.description) as any;
      if (result?.priority) {
        setRows((rs) => rs.map((r) => (r.key === key
          ? { ...r, priority: result.priority, aiReason: result.reason ?? '', aiBusy: false }
          : r)));
        if (!result.disabled) toast.success(`AI suggests: ${result.priority}`, { icon: '✨' });
      } else {
        patchRow(key, { aiBusy: false, aiReason: result?.reason ?? '' });
      }
    } catch {
      patchRow(key, { aiBusy: false });
    }
  };

  // ── Validation + payload ─────────────────────────────────────────────────────
  const validateRow = (row: TicketRow): string[] => {
    const e: string[] = [];
    if (!row.title.trim()) e.push('Title is required');
    // An asset request needs only a title and its asset details; HR receives it.
    if (isAssetRow(row)) return [...e, ...assetDraftErrors(row.asset!)];
    if (!row.departmentId) e.push('Department is required');
    if (!row.taskTypeId) e.push('Task Type is required');
    if (row.type !== 'TASK' && !row.targetDepartmentId) e.push('Target Department is required');
    if (!isSelfLockedRow(row) && row.assigneeIds.length === 0) e.push(`${labelFor(row.type, 'assignee')} is required`);
    if (!row.dueDate) e.push('Due Date is required');
    if (row.taskSubtypeId === '__custom__' && !row.customSubtype.trim()) e.push('Custom subtype text is required');
    if (row.outputTargetMinutes) {
      const outputMinutes = Number(row.outputTargetMinutes);
      if (!Number.isInteger(outputMinutes) || outputMinutes < 1 || outputMinutes > 1440) {
        e.push('Minutes of output per day must be a whole number from 1 to 1440');
      }
    }
    if (row.recurrence.mode === 'custom_time' && !row.recurrence.oneTimeAt) e.push('Pick the reminder date and time');
    if (row.recurrence.mode !== 'none' && row.recurrence.mode !== 'custom_time' &&
        row.recurrence.endPreset === 'custom' && !row.recurrence.endDate) e.push('Pick the date the reminders end');
    // Start (scheduledStartAt) must not be after Due, and the advanced Scheduled End
    // must be after Start. Compare as real instants so timezone is respected.
    const startIso = combineDueDateTime(row.startDate, row.startTime);
    const dueIso = combineDueDateTime(row.dueDate, row.dueTime);
    if (startIso && dueIso && new Date(startIso).getTime() > new Date(dueIso).getTime()) {
      e.push('Start Date/Time cannot be after Due Date/Time');
    }
    if (row.scheduledEndAt && startIso) {
      const endIso = localDateTimeInputToIso(row.scheduledEndAt);
      if (endIso && new Date(endIso).getTime() <= new Date(startIso).getTime()) {
        e.push('Scheduled End must be after the Start Date/Time');
      }
    }
    return e;
  };

  const rowToPayload = (row: TicketRow) => {
    const estTotal = (parseInt(row.estHours || '0', 10) || 0) * 60 + (parseInt(row.estMinutes || '0', 10) || 0);
    const isCustom = row.taskSubtypeId === '__custom__';
    return {
      type: row.type,
      title: row.title.trim(),
      description: row.description.trim() || undefined,
      category: 'OPERATIONS',
      departmentId: row.departmentId || undefined,
      taskTypeId: row.taskTypeId || undefined,
      taskSubtypeId: (!isCustom && row.taskSubtypeId) ? row.taskSubtypeId : undefined,
      customSubtypeText: isCustom ? (row.customSubtype.trim() || undefined) : undefined,
      assignedToId: row.assigneeIds[0] || (isSelfLockedRow(row) ? user?.id : undefined) || undefined,
      assigneeIds: row.assigneeIds.length ? row.assigneeIds : (isSelfLockedRow(row) && user?.id ? [user.id] : undefined),
      // Cross-department routing target — backend derives requestingDepartmentId/
      // isCrossDepartment/team ids from this + departmentId; TASK never sends it.
      targetDepartmentId: row.type !== 'TASK' ? (row.targetDepartmentId || undefined) : undefined,
      priority: row.priority,
      outputTargetMinutes: row.outputTargetMinutes ? Number(row.outputTargetMinutes) : undefined,
      dueDate: combineDueDateTime(row.dueDate, row.dueTime),
      estimatedMinutes: estTotal > 0 ? estTotal : undefined,
      projectId: row.projectId || undefined,
      // Start Date + Start Time → scheduledStartAt (same timezone-safe combiner as Due;
      // date-only start uses the system's 18:30 IST convention, exactly like Due Date).
      scheduledStartAt: combineDueDateTime(row.startDate, row.startTime),
      scheduledEndAt: localDateTimeInputToIso(row.scheduledEndAt),
      scheduledNote: row.notes.trim() || undefined,
      // Existing reminder schedule fields (scheduler + ticket page already use them).
      ...recurrencePayload(row.recurrence),
    };
  };

  const handleBack = () => router.push(fromUrl ? decodeURIComponent(fromUrl) : '/tickets');
  const handleCancel = () => { draft.clear(); handleBack(); };

  const applyRowErrors = (rowErrors: { row: number; error: string }[]) => {
    setRows((rs) => rs.map((row, i) => {
      const match = rowErrors.find((re) => re.row === i + 1);
      return match ? { ...row, errors: match.error.split('; ') } : row;
    }));
  };

  const onSuccess = (created: any[]) => {
    draft.clear();
    const ids = created.map((t: any) => t.ticketId).filter(Boolean);
    const summary = created.length === 1
      ? `Created ticket ${ids[0] ?? ''}`.trim()
      : `Created ${created.length} tickets: ${ids.join(', ')}`;
    toast.success(summary, { duration: 6000 });
    qc.invalidateQueries({ queryKey: ['tickets'] });
    if (created.length === 1 && created[0]?.id) {
      router.push(fromUrl ? decodeURIComponent(fromUrl) : `/tickets/${created[0].id}`);
    } else {
      router.push(fromUrl ? decodeURIComponent(fromUrl) : '/tickets');
    }
  };

  const handleActiveWorkdayRequired = (err: any): boolean => {
    if (!isActiveWorkdayRequiredError(err)) return false;
    toast.error(err?.message || PUNCH_IN_TO_CREATE_MESSAGE);
    qc.invalidateQueries({ queryKey: WORKDAY_TODAY_QUERY_KEY });
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !canCreate) return;

    // Validate every row first; surface row-level errors without creating anything.
    const validated = rows.map((row) => ({ ...row, errors: validateRow(row) }));
    setRows(validated);
    const invalid = validated.filter((r) => r.errors.length > 0);
    if (invalid.length > 0) {
      toast.error(`Fix ${invalid.length} ticket${invalid.length > 1 ? 's' : ''} before creating`);
      return;
    }

    setSubmitting(true);
    try {
      // Asset requests go to HR through their own endpoint; the rest are created together as before.
      const created: any[] = [];
      for (const row of rows.filter(isAssetRow)) {
        try {
          const result = await unwrap<{ ticketId: string; ticketCode: string }>(api.post('/asset-tickets', {
            title: row.title.trim(), description: row.description.trim() || undefined, priority: row.priority, ...assetDraftPayload(row.asset!),
          }));
          created.push({ id: result.ticketId, ticketId: result.ticketCode });
          setRows((rs) => rs.filter((r) => r.key !== row.key || rows.length === 1));
        } catch (err: any) {
          // Not punched in: the outer handler explains it, as for every other ticket.
          if (isActiveWorkdayRequiredError(err)) throw err;
          setRows((rs) => rs.map((r) => (r.key === row.key ? { ...r, errors: [err?.message || 'Could not raise the asset request'] } : r)));
          toast.error(err?.message || 'Could not raise the asset request');
          if (created.length) toast.success(`Created ${created.map((t) => t.ticketId).join(', ')}`);
          return;
        }
      }
      const others = rows.filter((row) => !isAssetRow(row));
      if (others.length) created.push(...(await ticketsApi.createBulk(others.map(rowToPayload)) as any[]));
      onSuccess(created);
    } catch (err: any) {
      if (handleActiveWorkdayRequired(err)) return;
      if (Array.isArray(err?.errors)) {
        applyRowErrors(err.errors);
        toast.error(err.message || 'Some rows are invalid — no tickets were created');
      } else {
        toast.error(err?.message || 'Failed to create tickets');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ── Excel import ─────────────────────────────────────────────────────────────
  const fileInputRef = useRef<HTMLInputElement>(null);
  const defaultTicketsRef = useRef<QuickTicketTagsHandle>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [importing, setImporting] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importError, setImportError] = useState('');

  const onFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file
    if (!file) return;
    setImporting(true);
    setImportError('');
    try {
      const result = await ticketsApi.previewImport(file) as any;
      setImportOpen(false);
      setPreview(result);
    } catch (err: any) {
      setImportError(err?.message || 'Could not read that file');
    } finally {
      setImporting(false);
    }
  };

  const createFromPreview = async () => {
    if (!preview || preview.errorCount > 0 || submitting || !canCreate) return;
    setSubmitting(true);
    try {
      const payloads = preview.rows.map((row: any) => row.payload);
      const created = await ticketsApi.createBulk(payloads) as any[];
      setPreview(null);
      onSuccess(created);
    } catch (err: any) {
      if (handleActiveWorkdayRequired(err)) return;
      toast.error(err?.message || 'Failed to create tickets from the file');
    } finally {
      setSubmitting(false);
    }
  };

  const submitLabel = rows.length === 1 ? 'Create ticket' : `Create ${rows.length} tickets`;
  const inputCls = INPUT;
  const labelCls = LABEL;

  return (
    <div className="apex-tickets apex-green-section w-full min-w-0 pb-10">
      {/* ── Header ──────────────────────────────────────────────────────────── */}
      {/* Buttons on the heading row (owner, 17 Dec 2026); they wrap below it on narrow screens. */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[28px] font-bold leading-9 text-[var(--text-primary)]">Create tickets</h1>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={() => setShowTicketDefaults((value) => !value)} className={`${BTN_XS} ${OUTLINE}`} aria-expanded={showTicketDefaults}><SlidersHorizontal size={14} strokeWidth={1.8} aria-hidden="true" /> My ticket defaults</button>
          <button type="button" onClick={() => defaultTicketsRef.current?.openCreate()}
            aria-label="Create Default Tickets" title="Create Default Tickets" className={`${BTN_XS} ${OUTLINE}`}>
            <Layers size={14} strokeWidth={1.8} aria-hidden="true" /> Default tickets
          </button>
          <button type="button" onClick={() => { setImportError(''); setImportOpen(true); }} className={`${BTN_XS} ${OUTLINE}`}>
            <Upload size={14} strokeWidth={1.8} aria-hidden="true" /> Import tickets
          </button>
        </div>
      </div>

      {showTicketDefaults && <TicketDefaultsPanel value={ticketDefaults} onSaved={setTicketDefaults} onClose={() => setShowTicketDefaults(false)} />}

      {!canCreate && creationGate.reason && (
        <div role="status" className={`${BANNER} ${WARN} mb-4`}>
          <Clock size={16} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 font-semibold">{creationGate.reason}</span>
        </div>
      )}

      {preselectedProjectName && (
        <div className={`${BANNER} ${INFO} mb-4`}>
          <Info size={16} strokeWidth={1.8} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">New tickets will link to project: <strong>{preselectedProjectName}</strong></span>
        </div>
      )}

      <QuickTicketTags
        ref={defaultTicketsRef}
        departments={Array.isArray(departments) ? departments : []}
        projects={projectList}
        assigneesFor={usersFor}
        departmentLocked={lockDept}
        assigneeLocked={lockAssignee}
        taskTypesFor={taskTypesFor}
        ensureTaskTypes={ensureTaskTypes}
        currentUser={user}
        initialDefaults={quickTagInitialDefaults}
        hasExistingData={hasMeaningfulTicketData}
        onApply={applyQuickTag}
      />

      {/* ── Ticket rows ─────────────────────────────────────────────────────── */}
      <form onSubmit={handleSubmit} className="space-y-4">
        {rows.map((row, idx) => {
          const rowTaskTypes = taskTypesFor(row.departmentId);
          const rowSubtypes = subtypesFor(row.departmentId, row.taskTypeId);
          const rowUsers = usersFor(row.departmentId);
          const rowRoutingUsers = row.type !== 'TASK' ? routingOptionsFor(row.type, row.targetDepartmentId) : [];
          const isLast = idx === rows.length - 1;
          // Unique per row: every control gets an id, a name and a label pointing at it.
          const fid = (field: string) => `${row.key}-${field}`;
          return (
            <section key={row.key} aria-label={`Ticket ${idx + 1}`} className={cn(BOX, 'min-w-0', row.errors.length > 0 && '!border-[#B91C1C]')}>
              {/* Title row, then the type toggle (left) with Duplicate / Remove (right) */}
              <h2 className="m-0 text-[20px] font-bold leading-7 text-[var(--text-primary)]">Ticket {idx + 1}</h2>
              <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                <div className={cn(SEG, 'mr-auto')} role="group" aria-label="Request type">
                  {REQUEST_TYPES.map((t) => (
                    <button key={t} type="button" onClick={() => changeRowType(row.key, t)} aria-pressed={row.type === t}
                      className={segOpt(row.type === t)} title={TYPE_META[t].hint}>
                      {TYPE_META[t].label}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => duplicateRow(row.key)} title="Duplicate This Ticket" aria-label="Duplicate This Ticket"
                  className={`${BTN_SM} ${OUTLINE}`}>
                  <Copy size={16} strokeWidth={1.8} aria-hidden="true" /> Duplicate
                </button>
                <button type="button" onClick={() => removeRow(row.key)} disabled={rows.length <= 1} title="Remove"
                  className={`${BTN_SM} ${DANGER}`}>
                  <Trash2 size={16} strokeWidth={1.8} aria-hidden="true" /> Remove
                </button>
              </div>

              {/* Row errors — red line at the top of the box */}
              {row.errors.length > 0 && (
                <div role="alert" className={`${BANNER} ${ERR} mt-4`}>
                  <AlertTriangle size={16} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1 break-words">{row.errors.map((er, i) => <p key={i} className="m-0">{er}</p>)}</div>
                </div>
              )}

              <div className="mt-4 space-y-4">
              {row.type === 'HELP' && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2" role="radiogroup" aria-label="Help type">
                  {([['general', 'General help'], ['asset', 'Asset request']] as const).map(([value, label]) => {
                    const active = value === 'asset' ? Boolean(row.asset) : !row.asset;
                    return (
                      <button key={value} type="button" role="radio" aria-checked={active}
                        onClick={() => patchRow(row.key, { asset: value === 'asset' ? (row.asset ?? emptyAssetDraft()) : null, errors: [] })}
                        className="inline-flex min-h-8 items-center gap-2 rounded-[12px] text-[14px] text-[var(--text-primary)]">
                        <span aria-hidden="true" className={cn('h-[18px] w-[18px] shrink-0 rounded-full bg-[var(--surface-card)]', active ? 'border-[5px] border-[var(--accent)]' : 'border-[1.5px] border-[var(--border-primary)]')} />
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Title + Description */}
                <div>
                  <label className={labelCls} htmlFor={fid('title')}>{labelFor(row.type, 'title')} *</label>
                  <input id={fid('title')} name={fid('title')} type="text" value={row.title} onChange={(e) => setRowField(row.key, 'title', e.target.value)} className={inputCls}
                    placeholder="Short summary…" />
                </div>
                <div>
                  <label className={labelCls} htmlFor={fid('description')}>Description</label>
                  <textarea id={fid('description')} name={fid('description')} value={row.description} onChange={(e) => setRowField(row.key, 'description', e.target.value)} className={`${TEXTAREA} resize-none`} rows={2} placeholder="More detail (optional)…" />
                </div>

                {isAssetRow(row) ? (
                  <>
                    <AssetTicketFields id={fid} draft={row.asset!} onChange={(asset) => patchRow(row.key, { asset, errors: [] })} options={assetOptions.data} loading={assetOptions.isLoading} />
                    <div className="md:w-1/2">
                      <label htmlFor={fid('priority')} className={labelCls}>Priority *</label>
                      <Select className="w-full" id={fid('priority')} name={fid('priority')} value={row.priority} onChange={(e) => setRowField(row.key, 'priority', e.target.value)} triggerClassName={cn(inputCls, 'font-semibold', PRIORITY_COLORS[row.priority])}>
                        {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                      </Select>
                    </div>
                  </>
                ) : (<>
                {/* Department / Task Type / Subtype */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={fid('department')}>Department *</label>
                    {lockDept ? (
                      <input id={fid('department')} name={fid('department')} readOnly value={deptName(row.departmentId) || 'Your department'} className={LOCKED} />
                    ) : (
                      <Select className="w-full" id={fid('department')} name={fid('department')} value={row.departmentId} onChange={(e) => changeRowDepartment(row.key, e.target.value)} triggerClassName={inputCls}>
                        <option value="">Select…</option>
                        {Array.isArray(departments) && departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </Select>
                    )}
                  </div>
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={fid('task-type')}>{labelFor(row.type, 'taskType')} *</label>
                    <Select className="w-full" id={fid('task-type')} name={fid('task-type')} value={row.taskTypeId} onChange={(e) => changeRowTaskType(row.key, e.target.value)} triggerClassName={inputCls} disabled={!row.departmentId}>
                      <option value="">{row.departmentId ? 'Select…' : 'Pick department first'}</option>
                      {rowTaskTypes.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </Select>
                  </div>
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={fid('subtype')}>Subtype</label>
                    {row.taskTypeId && rowSubtypes.length > 0 ? (
                      <>
                        <Select className="w-full" id={fid('subtype')} name={fid('subtype')} value={row.taskSubtypeId} onChange={(e) => setRowField(row.key, 'taskSubtypeId', e.target.value)} triggerClassName={inputCls}>
                          <option value="">None</option>
                          {rowSubtypes.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          <option value="__custom__">Custom…</option>
                        </Select>
                        {row.taskSubtypeId === '__custom__' && (
                          <input id={fid('custom-subtype')} name={fid('custom-subtype')} aria-label="Custom subtype" type="text" value={row.customSubtype} onChange={(e) => setRowField(row.key, 'customSubtype', e.target.value)}
                            className={`${inputCls} mt-2`} placeholder="Describe the subtype…" maxLength={80} />
                        )}
                      </>
                    ) : (
                      <input id={fid('subtype')} name={fid('subtype')} readOnly value="—" className={LOCKED} />
                    )}
                  </div>
                </div>

                {/* Target Department — QUERY/HELP only. Separate from the Department field
                    above, which stays the requesting department (task-type scoping, own-dept
                    lock rules unchanged). Sourced from the unscoped routing-departments
                    endpoint (every department in the company), NOT departmentsApi.getAll()
                    (scoped to the caller's own/managed department). Picking a target
                    department loads that department's routable people from the backend,
                    replacing the TASK assignee dropdown. */}
                {row.type !== 'TASK' && (
                  <div>
                    <label className={labelCls} htmlFor={fid('target-department')}>{row.type === 'QUERY' ? 'Target department' : 'Help from department'} *</label>
                    <Select className="w-full" id={fid('target-department')} name={fid('target-department')} value={row.targetDepartmentId}
                      onChange={(e) => changeRowTargetDepartment(row.key, e.target.value)}
                      triggerClassName={inputCls}>
                      <option value="">Select…</option>
                      {targetDepartmentsFor(row.type).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </Select>
                  </div>
                )}

                {/* Assignee + Priority */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={isSelfLockedRow(row) ? undefined : fid('assignees')}>{labelFor(row.type, 'assignee')} {!isSelfLockedRow(row) && '*'}</label>
                    {isSelfLockedRow(row) ? (
                      <div className="flex h-10 min-w-0 items-center gap-2 rounded-[12px] border border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-3 text-[14px] text-[var(--text-primary)]">
                        <span aria-hidden="true" className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[12px] font-bold text-white">{getInitials(user?.name ?? '') || <User size={14} strokeWidth={1.8} />}</span>
                        <span className="truncate">Assigned to you</span>
                      </div>
                    ) : (
                      <MultiSelect
                        id={fid('assignees')}
                        name={fid('assignees')}
                        label={labelFor(row.type, 'assignee')}
                        options={(row.type === 'TASK' ? rowUsers : rowRoutingUsers).map((u: any) => ({
                          value: u.id,
                          label: u.name,
                          sublabel: [formatRole(u.role), u.departmentName].filter(Boolean).join(' • '),
                          avatar: u.avatar,
                        }))}
                        value={row.assigneeIds}
                        onChange={(v) => setRowField(row.key, 'assigneeIds', v)}
                        disabled={row.type !== 'TASK' && !row.targetDepartmentId}
                        placeholder={
                          row.type === 'TASK'
                            ? (row.departmentId ? 'Select…' : 'Pick department first')
                            : (row.targetDepartmentId ? 'Select…' : 'Pick target department first')
                        }
                      />
                    )}
                    {!isSelfLockedRow(row) && row.assigneeIds.length > 0 && <LeaveWarning assigneeIds={row.assigneeIds} />}
                  </div>
                  <div className="min-w-0">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label htmlFor={fid('priority')} className="block text-[12px] font-bold leading-4 text-[var(--text-secondary)]">Priority *</label>
                      <button type="button" onClick={() => suggestPriority(row.key)} disabled={row.aiBusy || !row.title.trim()}
                        className="inline-flex h-4 items-center gap-1 text-[12px] font-semibold leading-4 text-[var(--accent)] hover:underline disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline">
                        {row.aiBusy ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> …</> : <><Sparkles size={14} strokeWidth={1.8} aria-hidden="true" /> Suggest</>}
                      </button>
                    </div>
                    <Select className="w-full" id={fid('priority')} name={fid('priority')} value={row.priority} onChange={(e) => setRowField(row.key, 'priority', e.target.value)} triggerClassName={cn(inputCls, 'font-semibold', PRIORITY_COLORS[row.priority])}>
                      {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                    </Select>
                    {row.aiReason && <p className="mt-1 flex items-start gap-1 text-[12px] leading-4 text-[var(--text-secondary)]"><Sparkles size={12} strokeWidth={1.8} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" /> <span className="min-w-0 break-words">{row.aiReason}</span></p>}
                  </div>
                </div>

                {row.type === 'TASK' && ['content', 'content sales'].includes(deptName(row.departmentId).trim().toLowerCase()) && (
                  <div>
                    <label className={labelCls} htmlFor={fid('output-minutes')} title="Output target only; this does not change estimates, timers, SLA, review, or rework.">Minutes of output per day (optional)</label>
                    <input
                      id={fid('output-minutes')}
                      name={fid('output-minutes')}
                      type="number"
                      min={1}
                      max={1440}
                      step={1}
                      value={row.outputTargetMinutes}
                      onChange={(e) => setRowField(row.key, 'outputTargetMinutes', e.target.value)}
                      className={inputCls}
                      placeholder="1 to 1440"
                      title="Output target only; this does not change estimates, timers, SLA, review, or rework."
                    />
                  </div>
                )}

                {/* Start date/time + Due date/time */}
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={fid('start-date')}>Start date</label>
                    <input id={fid('start-date')} name={fid('start-date')} type="date" value={row.startDate} onChange={(e) => setRowField(row.key, 'startDate', e.target.value)} className={inputCls} min={companyPlanningNow().date} />
                  </div>
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={fid('start-time')}>Start time</label>
                    <input id={fid('start-time')} name={fid('start-time')} type="time" value={row.startTime} onChange={(e) => setRowField(row.key, 'startTime', e.target.value)} className={inputCls} disabled={!row.startDate} />
                  </div>
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={fid('due-date')}>{labelFor(row.type, 'due')} *</label>
                    <input id={fid('due-date')} name={fid('due-date')} type="date" value={row.dueDate} onChange={(e) => setRowField(row.key, 'dueDate', e.target.value)} className={inputCls} min={row.startDate || companyPlanningNow().date} />
                  </div>
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={fid('due-time')}>Due time</label>
                    <input id={fid('due-time')} name={fid('due-time')} type="time" value={row.dueTime} onChange={(e) => setRowField(row.key, 'dueTime', e.target.value)} className={inputCls} />
                  </div>
                </div>

                {/* Estimated Time + Project */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={fid('estimated-hours')}>{labelFor(row.type, 'estimate')}</label>
                    <div className="flex min-w-0 items-center gap-2">
                      <input id={fid('estimated-hours')} name={fid('estimated-hours')} aria-label={`${labelFor(row.type, 'estimate')} hours`} type="number" min="0" max="99" value={row.estHours} onChange={(e) => setRowField(row.key, 'estHours', e.target.value)} className={`${inputCls} min-w-0 flex-1`} placeholder="0" />
                      <span className="shrink-0 text-[12px] text-[var(--text-secondary)]">h</span>
                      <Select className="min-w-0 flex-1" id={fid('estimated-minutes')} name={fid('estimated-minutes')} aria-label={`${labelFor(row.type, 'estimate')} minutes`} value={row.estMinutes} onChange={(e) => setRowField(row.key, 'estMinutes', e.target.value)} triggerClassName={`${inputCls} min-w-0 flex-1`}>
                        {EST_MINUTE_STEPS.map((m) => <option key={m} value={m === 0 ? '' : String(m)}>{m}</option>)}
                      </Select>
                      <span className="shrink-0 text-[12px] text-[var(--text-secondary)]">m</span>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <label className={labelCls} htmlFor={fid('project')}>Project</label>
                    <SearchableSelect className="w-full" searchPlaceholder="Type a project…" id={fid('project')} name={fid('project')} value={row.projectId} onChange={(e) => setRowField(row.key, 'projectId', e.target.value)} triggerClassName={inputCls}>
                      <option value="">No project</option>
                      {projectList.map((p: any) => <option key={p.id} value={p.id}>{p.projectId} — {p.name}</option>)}
                    </SearchableSelect>
                  </div>
                </div>

                {/* Advanced scheduling */}
                <div className="border-t border-[var(--border-primary)] pt-3">
                  <button type="button" onClick={() => patchRow(row.key, { showAdvanced: !row.showAdvanced })} aria-expanded={row.showAdvanced}
                    aria-label="Advanced Scheduling"
                    className="flex h-10 w-full items-center justify-between gap-2 rounded-[12px] text-left text-[14px] font-semibold text-[var(--accent)]">
                    <span>Advanced scheduling</span>
                    <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" className={cn('shrink-0 transition-transform', row.showAdvanced && 'rotate-180')} />
                  </button>
                  {row.showAdvanced && (
                    <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                      {/* Start Date/Time live in the basic fields above; this is the optional
                          end of the scheduled window. */}
                      <div className="min-w-0">
                        <label className={labelCls} htmlFor={fid('scheduled-end')}>Scheduled end</label>
                        <input id={fid('scheduled-end')} name={fid('scheduled-end')} type="datetime-local" value={row.scheduledEndAt} onChange={(e) => setRowField(row.key, 'scheduledEndAt', e.target.value)} className={inputCls} min={`${companyPlanningNow().date}T${companyPlanningNow().time}`} />
                      </div>
                      <div className="min-w-0">
                        <label className={labelCls} htmlFor={fid('notes')}>Notes</label>
                        <input id={fid('notes')} name={fid('notes')} type="text" value={row.notes} onChange={(e) => setRowField(row.key, 'notes', e.target.value)} className={inputCls} placeholder="Internal note (optional)…" />
                      </div>
                      {/* Reminder schedule — the existing recurrence the scheduler already runs. */}
                      <div className="min-w-0">
                        <label className={labelCls} htmlFor={`${row.key}-recurrence`}>Reminder schedule</label>
                        <Select className="w-full" id={`${row.key}-recurrence`} name={`${row.key}-recurrence`} value={row.recurrence.mode}
                          onChange={(e) => setRowField(row.key, 'recurrence', { ...row.recurrence, mode: e.target.value })}
                          triggerClassName={inputCls}>
                          {RECURRENCE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </Select>
                      </div>
                      {row.recurrence.mode === 'custom_time' ? (
                        <div className="min-w-0">
                          <label className={labelCls} htmlFor={`${row.key}-remind-at`}>Remind at</label>
                          <input id={`${row.key}-remind-at`} name={`${row.key}-remind-at`} type="datetime-local" value={row.recurrence.oneTimeAt}
                            onChange={(e) => setRowField(row.key, 'recurrence', { ...row.recurrence, oneTimeAt: e.target.value })}
                            className={inputCls} min={`${companyPlanningNow().date}T${companyPlanningNow().time}`} />
                        </div>
                      ) : row.recurrence.mode !== 'none' ? (
                        <div className="grid min-w-0 grid-cols-2 gap-2">
                          <div className="min-w-0">
                            <label className={labelCls} htmlFor={`${row.key}-remind-until`}>Remind until</label>
                            <Select className="w-full" id={`${row.key}-remind-until`} name={`${row.key}-remind-until`} value={row.recurrence.endPreset}
                              onChange={(e) => setRowField(row.key, 'recurrence', { ...row.recurrence, endPreset: e.target.value })}
                              triggerClassName={inputCls}>
                              {RECURRENCE_END_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                            </Select>
                          </div>
                          {row.recurrence.endPreset === 'custom' && (
                            <div className="min-w-0">
                              <label className={labelCls} htmlFor={`${row.key}-remind-end`}>End date</label>
                              <input id={`${row.key}-remind-end`} name={`${row.key}-remind-end`} type="date" value={row.recurrence.endDate}
                                onChange={(e) => setRowField(row.key, 'recurrence', { ...row.recurrence, endDate: e.target.value })}
                                className={inputCls} min={companyPlanningNow().date} />
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
                </>)}

                {/* Add another / Cancel / Create — inside the last ticket box, under Advanced scheduling */}
                {isLast && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-primary)] pt-4">
                    <button type="button" onClick={addRow} className={`${BTN_MD} ${OUTLINE}`}>
                      <Plus size={16} strokeWidth={1.8} aria-hidden="true" /> Add another ticket
                    </button>
                    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                      <button type="button" onClick={handleCancel} className={`${BTN_MD} ${OUTLINE}`}>
                        Cancel
                      </button>
                      <button type="submit" disabled={submitting || !canCreate}
                        title={!canCreate ? creationGate.reason ?? undefined : undefined}
                        className={`${BTN_MD} ${PRIMARY}`}>
                        {submitting ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Creating…</> : submitLabel}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </form>

      {/* ── Import pop-up: templates, AI prompts, the file ─────────────────── */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(0,11,43,0.4)] p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="ticket-import-title">
          <div className="flex max-h-[85vh] w-full min-w-0 max-w-2xl flex-col overflow-hidden rounded-[20px] bg-[var(--surface-card)] shadow-[0_16px_40px_rgba(0,11,43,0.16)]">
            <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] px-5 py-4">
              <FileSpreadsheet size={20} strokeWidth={1.8} className="shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <h3 id="ticket-import-title" className="m-0 min-w-0 flex-1 text-[16px] font-bold leading-6 text-[var(--text-primary)]">Import tickets</h3>
              <button type="button" onClick={() => setImportOpen(false)} disabled={importing} aria-label="Close" className={ICON_CLOSE}><X size={16} strokeWidth={1.8} /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-5 text-[14px] text-[var(--text-primary)]">
              <ImportFormats busy={importing} onFail={setImportError} loadPrompts={ticketsApi.importPrompts} download={ticketsApi.downloadTemplate} buttonClass={`${BTN_SM} ${OUTLINE}`} />
              <label className={cn('flex items-center gap-3 rounded-[12px] border-2 border-dashed border-[var(--border-primary)] p-4', canCreate && !importing ? 'cursor-pointer' : 'cursor-not-allowed opacity-60')}>
                <span className="min-w-0 flex-1">
                  <b className="block">Choose a file</b>
                  <small className="text-[12px] text-[var(--text-secondary)]">{!canCreate ? creationGate.reason : 'Excel, CSV or JSON · up to 100 tickets'}</small>
                </span>
                <span className={`${BTN_MD} ${OUTLINE}`}>{importing ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Reading…</> : 'Browse'}</span>
                <input ref={fileInputRef} id="ticket-import-file" name="ticketImportFile" aria-label="Ticket file" type="file" accept=".xlsx,.csv,.json" className="sr-only" disabled={importing || !canCreate} onChange={onFilePicked} />
              </label>
              {importError && <p role="alert" className="m-0 mt-3 text-[14px] font-semibold text-[#B91C1C]">{importError}</p>}
            </div>
            <div className="flex justify-end border-t border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-5 py-3.5">
              <button type="button" onClick={() => setImportOpen(false)} disabled={importing} className={`${BTN_MD} ${OUTLINE}`}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Import preview overlay ──────────────────────────────────────────── */}
      {preview && (
        <ImportPreview
          preview={preview}
          submitting={submitting || !canCreate}
          onClose={() => setPreview(null)}
          onCreate={createFromPreview}
        />
      )}
    </div>
  );
}

// ─── Leave warning (per row) ─────────────────────────────────────────────────
function LeaveWarning({ assigneeIds }: { assigneeIds: string[] }) {
  const { data: teamStatus } = useQuery({ queryKey: ['workday-team'], queryFn: () => workdayApi.getTeam() as Promise<any[]>, staleTime: 60000 });
  const onLeave = (Array.isArray(teamStatus) ? teamStatus : []).filter(
    (m: any) => assigneeIds.includes(m.id) && (m.onLeaveToday || m.workStatus === 'ON_LEAVE'));
  if (onLeave.length === 0) return null;
  return (
    <div className={`${BANNER} ${WARN} mt-2`}>
      <AlertTriangle size={16} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 break-words">
        {onLeave.map((m: any) => (
          <p key={m.id} className="m-0"><strong>{m.name}</strong> is on approved leave today.</p>
        ))}
      </div>
    </div>
  );
}

// ─── Import preview table ────────────────────────────────────────────────────
function ImportPreview({ preview, submitting, onClose, onCreate }: {
  preview: any; submitting: boolean; onClose: () => void; onCreate: () => void;
}) {
  const canCreate = preview.errorCount === 0 && preview.totalRows > 0 && !submitting;
  const th = 'whitespace-nowrap border-b border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-3 py-2.5 text-left text-[12px] font-bold uppercase leading-4 tracking-[0.06em] text-[var(--text-secondary)]';
  const td = 'border-b border-[var(--border-primary)] px-3 py-3 align-top text-[14px]';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(0,11,43,0.4)] p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label="Import preview" onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}>
      <div className="flex max-h-[85vh] w-full min-w-0 max-w-5xl flex-col overflow-hidden rounded-[20px] bg-[var(--surface-card)] shadow-[0_16px_40px_rgba(0,11,43,0.16)]">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] px-5 py-4">
          <FileSpreadsheet size={20} strokeWidth={1.8} className="shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <h3 className="m-0 min-w-0 flex-1 text-[16px] font-bold leading-6 text-[var(--text-primary)]">Import preview</h3>
          <button type="button" onClick={onClose} aria-label="Close" className={ICON_CLOSE}><X size={16} strokeWidth={1.8} /></button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto p-5">
          <div className="flex flex-wrap items-center gap-2">
            <TicketTag>{preview.totalRows} row{preview.totalRows !== 1 ? 's' : ''}</TicketTag>
            <TicketTag className="!text-[#1C6B45]">{preview.validCount} valid</TicketTag>
            <TicketTag className={preview.errorCount > 0 ? '!text-[#B91C1C]' : ''}>{preview.errorCount} with errors</TicketTag>
          </div>
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full border-separate border-spacing-0">
              <thead>
                <tr>
                  <th className={`${th} rounded-tl-[14px]`}>#</th>
                  <th className={th}>Type</th>
                  <th className={th}>Title</th>
                  <th className={th}>Department</th>
                  <th className={th}>Task type</th>
                  <th className={th}>Assignee</th>
                  <th className={th}>Priority</th>
                  <th className={th}>Due</th>
                  <th className={`${th} rounded-tr-[14px]`}>Status</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row: any) => (
                  <tr key={row.row}>
                    <td className={`${td} text-[var(--text-secondary)]`}>{row.row}{row.display.source ? <small className="block whitespace-nowrap text-[12px]">{row.display.source}</small> : null}</td>
                    <td className={td}>{row.display.type ? <TicketTag>{row.display.type}</TicketTag> : '—'}</td>
                    <td className={`${td} text-[var(--text-primary)]`}>{row.display.title || <span className="text-[#B91C1C]">—</span>}</td>
                    <td className={`${td} text-[var(--text-secondary)]`}>{row.display.department || '—'}</td>
                    <td className={`${td} text-[var(--text-secondary)]`}>{row.display.taskType || '—'}</td>
                    <td className={`${td} text-[var(--text-secondary)]`}>{row.display.assignee || '—'}</td>
                    <td className={`${td} text-[var(--text-secondary)]`}>{row.display.priority}</td>
                    <td className={`${td} whitespace-nowrap text-[var(--text-secondary)]`}>{row.display.dueDate || '—'}</td>
                    <td className={td}>
                      {row.valid
                        ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-semibold text-[#1C6B45]"><Check size={14} strokeWidth={1.8} aria-hidden="true" /> Ready</span>
                        : <span className="inline-flex items-start gap-1.5 text-[12px] font-semibold text-[#B91C1C]"><AlertTriangle size={14} strokeWidth={1.8} className="mt-px shrink-0" aria-hidden="true" /> {row.error}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.issueCount > 0 && (
            <details className="rounded-[12px] border border-[var(--border-primary)] px-3 py-2 text-[14px]">
              <summary className="cursor-pointer font-semibold">Doubts the AI listed ({preview.issueCount}) · not imported; check them in the original sheet</summary>
              <ul className="m-0 mt-2 pl-5 text-[12px] text-[var(--text-secondary)]">
                {preview.issues.map((x: any, i: number) => <li key={i}>{[x.sheet, x.row && `row ${x.row}`].filter(Boolean).join(' ')}{x.problem ? `: ${x.problem}` : ''}</li>)}
              </ul>
            </details>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-5 py-3.5">
          <p className="m-0 min-w-0 flex-1 text-[12px] leading-4 text-[var(--text-secondary)]">
            {preview.errorCount > 0
              ? `Fix ${preview.errorCount} row${preview.errorCount > 1 ? 's' : ''} in your file and re-import — it's all-or-nothing.`
              : 'All rows are valid and ready to create.'}
          </p>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={onClose} className={`${BTN_MD} ${OUTLINE}`}>Cancel</button>
            <button type="button" onClick={onCreate} disabled={!canCreate} className={`${BTN_MD} ${PRIMARY}`}>
              {submitting ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Creating…</> : `Create all tickets${preview.validCount ? ` (${preview.validCount})` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
