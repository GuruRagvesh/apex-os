'use client';

import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, ChevronDown, ChevronUp, Copy, Eye, EyeOff, Layers,
  Pencil, Pin, PinOff, Plus, Search, Settings2, Trash2, User, X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { ticketTemplatesApi } from '../api/tickets-api';
import { MultiSelect } from '@apex/shared-ui/components/multi-select';
import { SearchableSelect, Select, useConfirmDialog } from '@apex/shared-ui';

// Look (DESIGN.md): boxes 20px, buttons/inputs 12px corners and 40/32px high,
// chips round, 12px grey labels. Colours come from the theme variables.
const BOX = 'rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] sm:p-5';
const BTN = 'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border text-[14px] font-semibold leading-5 transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const BTN_MD = `${BTN} h-10 px-4`;
const BTN_SM = `${BTN} h-8 px-3`;
const OUTLINE = 'border-[var(--accent)] bg-[var(--surface-card)] text-[var(--accent)] enabled:hover:bg-[var(--accent-subtle)]';
const PRIMARY = 'border-[var(--accent)] bg-[var(--accent)] text-white enabled:hover:border-[var(--accent-hover)] enabled:hover:bg-[var(--accent-hover)]';
const CHIP = 'inline-flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors';
const CHIP_PLAIN = 'border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]';
const CHIP_AMBER = 'border-[var(--nm-yellow-line,#F3E6B3)] bg-[var(--nm-yellow-bg,#FFFCEB)] text-[var(--nm-yellow,#7A5A12)]';
const FIELD = 'apex-input !rounded-[12px] !border-[var(--border-primary)] !bg-[var(--surface-card)] text-[14px] focus:!border-[var(--accent)]';
const INPUT = `${FIELD} h-10`;
const TEXTAREA = `${FIELD} min-h-24`;
const LABEL = 'mb-1.5 block text-[12px] font-bold leading-4 text-[var(--text-secondary)]';
/** The Default tickets strip shows at most this many; "View all" opens every one. */
const STRIP_MAX = 4;

export type QuickTicketTemplate = {
  id: string;
  code: string;
  name: string;
  title: string;
  description?: string | null;
  departmentId?: string | null;
  taskTypeId?: string | null;
  taskSubtypeId?: string | null;
  assigneeIds: string[];
  priority?: string | null;
  estimatedMinutes?: number | null;
  projectId?: string | null;
  isVisible: boolean;
  isPinned: boolean;
  displayOrder: number;
  validation: { status: 'READY' | 'NEEDS_UPDATE'; invalidFields: string[]; messages: string[] };
};

type FormState = {
  name: string; title: string; description: string; departmentId: string;
  taskTypeId: string; taskSubtypeId: string; assigneeIds: string[];
  priority: string; hours: string; minutes: string; projectId: string;
};

type Props = {
  departments: any[];
  projects: any[];
  assigneesFor: (departmentId: string) => any[];
  departmentLocked: boolean;
  assigneeLocked: boolean;
  taskTypesFor: (departmentId: string) => any[];
  ensureTaskTypes: (departmentId: string) => void;
  currentUser: any;
  initialDefaults: { departmentId: string; taskTypeId: string; taskSubtypeId: string; priority: string; projectId: string };
  hasExistingData: boolean;
  onApply: (template: QuickTicketTemplate) => void;
};

const EMPTY: FormState = {
  name: '', title: '', description: '', departmentId: '', taskTypeId: '', taskSubtypeId: '',
  assigneeIds: [], priority: '', hours: '', minutes: '', projectId: '',
};

export type QuickTicketTagsHandle = {
  openCreate: () => void;
};

export const QuickTicketTags = forwardRef<QuickTicketTagsHandle, Props>(function QuickTicketTags(props, ref) {
  const qc = useQueryClient();
  const [editor, setEditor] = useState<QuickTicketTemplate | 'new' | null>(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const [pendingApply, setPendingApply] = useState<QuickTicketTemplate | null>(null);
  const [search, setSearch] = useState('');

  const query = useQuery({
    queryKey: ['quick-ticket-templates'],
    queryFn: () => ticketTemplatesApi.list() as Promise<{ templates: QuickTicketTemplate[]; preference: { visibleCount: number } }>,
  });
  const templates = query.data?.templates ?? [];
  const visibleCount = query.data?.preference?.visibleCount ?? 5;
  // Same visibility/pin/order rules as before; the strip is capped at STRIP_MAX.
  // The stored "Visible tickets" preference is not changed.
  const visible = templates.filter((template) => template.isVisible).slice(0, Math.min(visibleCount, STRIP_MAX));
  const { confirm, dialog } = useConfirmDialog();
  const showManagementActions = templates.length > 3;

  useImperativeHandle(ref, () => ({
    openCreate: () => setEditor('new'),
  }), []);

  const refresh = async () => qc.invalidateQueries({ queryKey: ['quick-ticket-templates'] });
  const action = useMutation({
    mutationFn: async (run: () => Promise<any>) => run(),
    onSuccess: refresh,
    onError: (error: any) => toast.error(error?.message || 'Default Ticket update failed'),
  });

  const requestApply = (template: QuickTicketTemplate) => {
    if (template.validation.status !== 'READY') {
      toast.error(template.validation.messages[0] || 'This Default Ticket needs an update');
      setEditor(template);
      return;
    }
    if (props.hasExistingData) setPendingApply(template);
    else props.onApply(template);
  };

  return (
    <>
      {query.isLoading ? null : visible.length ? (
        <section className={`${BOX} mb-4 flex flex-wrap items-center gap-2`} aria-label="Default Tickets">
          <h2 className="m-0 mr-2 text-[20px] font-bold leading-7 text-[var(--text-primary)]">Default tickets</h2>
          {visible.map((template) => {
            const needsUpdate = template.validation.status === 'NEEDS_UPDATE';
            return (
              <button key={template.id} type="button" onClick={() => requestApply(template)}
                title={needsUpdate ? (template.validation.messages[0] || 'Needs update') : template.title}
                className={`${CHIP} ${needsUpdate ? CHIP_AMBER : CHIP_PLAIN}`}
                aria-label={`Apply Default Ticket ${template.name}`}>
                {needsUpdate
                  ? <AlertTriangle size={14} strokeWidth={1.8} aria-label="Needs update" className="shrink-0" />
                  : template.isPinned ? <Pin size={14} strokeWidth={1.8} aria-hidden="true" className="shrink-0" /> : <Layers size={14} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />}
                <span className="min-w-0 truncate">{template.name} · {needsUpdate ? 'needs update' : template.code}</span>
              </button>
            );
          })}
          {showManagementActions && (
            <div className="ml-auto flex flex-nowrap items-center gap-2">
              <button type="button" onClick={() => setManagerOpen(true)} title="View All Default Tickets" className={`${BTN_SM} ${OUTLINE}`}>
                View all
              </button>
              <button type="button" onClick={() => setManagerOpen(true)} className={`${BTN_SM} ${OUTLINE}`}>
                Customize
              </button>
            </div>
          )}
        </section>
      ) : null}

      {editor && (
        <TemplateEditor
          template={editor === 'new' ? null : editor}
          {...props}
          onClose={() => setEditor(null)}
          onSaved={async () => { setEditor(null); await refresh(); }}
        />
      )}

      {managerOpen && (
        <ManagerModal
          templates={templates}
          visibleCount={visibleCount}
          search={search}
          setSearch={setSearch}
          busy={action.isPending}
          onClose={() => setManagerOpen(false)}
          onEdit={(template) => setEditor(template)}
          onCreate={() => setEditor('new')}
          onDuplicate={(id) => action.mutate(() => ticketTemplatesApi.duplicate(id))}
          onDelete={async (id) => {
            const ok = await confirm({
              title: 'Delete this Default Ticket?',
              message: 'Existing tickets will not be changed.',
              confirmLabel: 'Delete',
              tone: 'danger',
            });
            if (ok) action.mutate(() => ticketTemplatesApi.remove(id));
          }}
          onVisible={(template) => action.mutate(() => ticketTemplatesApi.setVisibility(template.id, !template.isVisible))}
          onPin={(template) => action.mutate(() => ticketTemplatesApi.setPin(template.id, !template.isPinned))}
          onMove={(id, direction) => {
            const ordered = [...templates].sort((a, b) => a.displayOrder - b.displayOrder);
            const index = ordered.findIndex((template) => template.id === id);
            const target = index + direction;
            if (index < 0 || target < 0 || target >= ordered.length) return;
            [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
            action.mutate(() => ticketTemplatesApi.reorder(ordered.map((template) => template.id)));
          }}
          onVisibleCount={(count) => action.mutate(() => ticketTemplatesApi.updatePreference(count))}
        />
      )}

      {pendingApply && (
        <Modal title="Apply this Default Ticket?" icon={<Layers size={20} strokeWidth={1.8} />} onClose={() => setPendingApply(null)}
          footer={<>
            <button type="button" onClick={() => setPendingApply(null)} className={`${BTN_MD} ${OUTLINE}`}>Cancel</button>
            <button type="button" onClick={() => { props.onApply(pendingApply); setPendingApply(null); }} className={`${BTN_MD} ${PRIMARY}`}>Apply Default</button>
          </>}>
          <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)]">Some information already entered in the ticket form will be replaced.</p>
        </Modal>
      )}

      {dialog}
    </>
  );
});

function TemplateEditor({ template, departments, projects, assigneesFor, departmentLocked, assigneeLocked, taskTypesFor, ensureTaskTypes, currentUser, initialDefaults, onClose, onSaved }: Props & {
  template: QuickTicketTemplate | null; onClose: () => void; onSaved: () => void;
}) {
  const initial = useMemo<FormState>(() => template ? {
    name: template.name, title: template.title, description: template.description ?? '',
    departmentId: template.departmentId ?? '', taskTypeId: template.taskTypeId ?? '',
    taskSubtypeId: template.taskSubtypeId ?? '',
    assigneeIds: assigneeLocked && currentUser?.id ? [currentUser.id] : (template.assigneeIds ?? []),
    priority: template.priority ?? '', hours: template.estimatedMinutes ? String(Math.floor(template.estimatedMinutes / 60)) : '',
    minutes: template.estimatedMinutes ? String(template.estimatedMinutes % 60) : '', projectId: template.projectId ?? '',
  } : {
    ...EMPTY, ...initialDefaults,
    assigneeIds: assigneeLocked && currentUser?.id ? [currentUser.id] : [],
  }, [template, initialDefaults, assigneeLocked, currentUser]);
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    ensureTaskTypes(form.departmentId);
  }, [form.departmentId, ensureTaskTypes]);
  const taskTypes = taskTypesFor(form.departmentId);
  const subtypes = taskTypes.find((type: any) => type.id === form.taskTypeId)?.subtypes ?? [];
  // Reuse the normal TASK form's role-aware resolver so Default Tickets cannot
  // drift from the existing department and assignee hierarchy.
  const assignees = assigneesFor(form.departmentId);
  const activeProjects = projects.filter((project: any) => !project.status || project.status === 'ACTIVE');
  const set = (key: keyof FormState, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const save = async () => {
    const hasEstimatedTime = form.hours.trim() !== '' || form.minutes.trim() !== '';
    const hours = form.hours.trim() === '' ? 0 : Number(form.hours);
    const minutes = form.minutes.trim() === '' ? 0 : Number(form.minutes);
    if (hasEstimatedTime && (!Number.isInteger(hours) || hours < 0 || !Number.isInteger(minutes) || minutes < 0 || minutes > 59)) {
      toast.error('Hours must be non-negative and minutes must be from 0 to 59'); return;
    }
    const estimatedMinutes = hasEstimatedTime ? (hours * 60) + minutes : null;
    if (hasEstimatedTime && estimatedMinutes! < 1) { toast.error('Estimated time must be greater than zero when provided'); return; }
    setSaving(true);
    try {
      const payload = {
        ...form,
        departmentId: form.departmentId || null,
        taskTypeId: form.taskTypeId || null,
        taskSubtypeId: form.taskSubtypeId || null,
        assigneeIds: assigneeLocked && currentUser?.id ? [currentUser.id] : form.assigneeIds,
        priority: form.priority || null,
        estimatedMinutes,
        projectId: form.projectId || null,
      };
      if (template) await ticketTemplatesApi.update(template.id, payload);
      else await ticketTemplatesApi.create(payload);
      toast.success(template ? 'Default Ticket updated' : 'Default Ticket created');
      onSaved();
    } catch (error: any) {
      toast.error(error?.message || 'Could not save Default Ticket');
    } finally { setSaving(false); }
  };

  return (
    <Modal title={template ? `Edit ${template.code}` : 'Create Default Ticket'} icon={<Layers size={20} strokeWidth={1.8} />} onClose={onClose} wide
      footer={<>
        <button type="button" onClick={onClose} className={`${BTN_MD} ${OUTLINE}`}>Cancel</button>
        <button type="button" onClick={save} disabled={saving} className={`${BTN_MD} ${PRIMARY}`}>{saving ? 'Saving…' : template ? 'Save Default Ticket' : 'Create Default Ticket'}</button>
      </>}>
      {template?.validation.status === 'NEEDS_UPDATE' && (
        <div className="mb-4 flex items-start gap-2.5 rounded-[14px] border border-[var(--nm-yellow-line,#F3E6B3)] bg-[var(--nm-yellow-bg,#FFFCEB)] px-3.5 py-3 text-[14px] leading-5 text-[var(--nm-yellow,#7A5A12)]">
          <AlertTriangle size={16} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words"><strong>Needs Update:</strong> {template.validation.messages.join('; ')}</span>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Default Ticket Name" htmlFor="default-ticket-name"><input id="default-ticket-name" name="defaultTicketName" aria-required="true" className={INPUT} value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Ticket Title" htmlFor="default-ticket-title"><input id="default-ticket-title" name="title" aria-required="true" className={INPUT} value={form.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <div className="md:col-span-2"><Field label="Description" htmlFor="default-ticket-description"><textarea id="default-ticket-description" name="description" className={TEXTAREA} value={form.description} onChange={(e) => set('description', e.target.value)} /></Field></div>
        <Field label="Department" htmlFor="default-ticket-department"><Select id="default-ticket-department" name="departmentId" className="w-full" triggerClassName={INPUT} value={form.departmentId} disabled={departmentLocked} onChange={(e) => setForm((current) => ({ ...current, departmentId: e.target.value, taskTypeId: '', taskSubtypeId: '', assigneeIds: [] }))}><option value="">Select…</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</Select></Field>
        <Field label="Task Type" htmlFor="default-ticket-task-type"><Select id="default-ticket-task-type" name="taskTypeId" className="w-full" triggerClassName={INPUT} value={form.taskTypeId} disabled={!form.departmentId} onChange={(e) => setForm((current) => ({ ...current, taskTypeId: e.target.value, taskSubtypeId: '' }))}><option value="">Select…</option>{taskTypes.map((type: any) => <option key={type.id} value={type.id}>{type.name}</option>)}</Select></Field>
        <Field label="Subtype" htmlFor="default-ticket-subtype"><Select id="default-ticket-subtype" name="taskSubtypeId" className="w-full" triggerClassName={INPUT} value={form.taskSubtypeId} disabled={!form.taskTypeId || !subtypes.length} onChange={(e) => set('taskSubtypeId', e.target.value)}><option value="">None</option>{subtypes.map((subtype: any) => <option key={subtype.id} value={subtype.id}>{subtype.name}</option>)}</Select></Field>
        <Field label="Assigned To" htmlFor={assigneeLocked ? undefined : "default-ticket-assignees"}>{assigneeLocked ? (
          <div className="flex h-10 min-w-0 items-center gap-2 rounded-[12px] border border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-3 text-[14px] text-[var(--text-primary)]">
            <User size={16} strokeWidth={1.8} aria-hidden="true" className="shrink-0 text-[var(--accent)]" /><span className="truncate">Assigned to you</span>
          </div>
        ) : (
          <MultiSelect id="default-ticket-assignees" name="assigneeIds" label="Assigned To" options={assignees.map((user: any) => ({ value: user.id, label: user.name, sublabel: user.departmentName, avatar: user.avatar }))} value={form.assigneeIds} onChange={(assigneeIds) => setForm((current) => ({ ...current, assigneeIds }))} disabled={!form.departmentId} placeholder={form.departmentId ? 'Select…' : 'Pick department first'} />
        )}</Field>
        <Field label="Priority" htmlFor="default-ticket-priority"><Select id="default-ticket-priority" name="priority" className="w-full" triggerClassName={INPUT} value={form.priority} onChange={(e) => set('priority', e.target.value)}><option value="">None</option>{['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((priority) => <option key={priority}>{priority}</option>)}</Select></Field>
        <Field label="Project (optional)" htmlFor="default-ticket-project"><SearchableSelect id="default-ticket-project" name="projectId" className="w-full" searchPlaceholder="Type a project…" triggerClassName={INPUT} value={form.projectId} onChange={(e) => set('projectId', e.target.value)}><option value="">No project</option>{activeProjects.map((project: any) => <option key={project.id} value={project.id}>{project.projectId} — {project.name}</option>)}</SearchableSelect></Field>
        <Field label="Estimated Hours" htmlFor="default-ticket-estimated-hours"><input id="default-ticket-estimated-hours" name="estimatedHours" type="number" min="0" step="1" className={INPUT} value={form.hours} onChange={(e) => set('hours', e.target.value)} /></Field>
        <Field label="Estimated Minutes" htmlFor="default-ticket-estimated-minutes"><input id="default-ticket-estimated-minutes" name="estimatedMinutes" type="number" min="0" max="59" step="1" className={INPUT} value={form.minutes} onChange={(e) => set('minutes', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function ManagerModal({ templates, visibleCount, search, setSearch, busy, onClose, onEdit, onCreate, onDuplicate, onDelete, onVisible, onPin, onMove, onVisibleCount }: any) {
  const filtered = templates.filter((template: QuickTicketTemplate) => `${template.name} ${template.code}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <Modal title="Manage Default Tickets" icon={<Settings2 size={20} strokeWidth={1.8} />} onClose={onClose} wide>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-52"><label htmlFor="default-ticket-manager-search" className="sr-only">Search Default Tickets</label><Search size={16} strokeWidth={1.8} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-[var(--text-secondary)]" /><input id="default-ticket-manager-search" name="defaultTicketSearch" type="search" className={`${INPUT} !pl-9`} placeholder="Search name or code" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <label htmlFor="default-ticket-visible-count" className="flex shrink-0 items-center gap-2 text-[12px] font-bold text-[var(--text-secondary)]">Visible tickets <SearchableSelect id="default-ticket-visible-count" name="visibleCount" className="w-20" searchPlaceholder="Type a number…" triggerClassName={`${INPUT} !w-20`} value={visibleCount} onChange={(e) => onVisibleCount(Number(e.target.value))}>{Array.from({ length: 20 }, (_, i) => i + 1).map((count) => <option key={count}>{count}</option>)}</SearchableSelect></label>
        <button type="button" onClick={onCreate} className={`${BTN_MD} ${PRIMARY}`}><Plus size={16} strokeWidth={1.8} aria-hidden="true" /> Create</button>
      </div>
      <div className="space-y-2">
        {filtered.map((template: QuickTicketTemplate) => (
          <div key={template.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-3.5 py-3">
            <span className={`shrink-0 ${template.isPinned ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`} aria-hidden="true">{template.isPinned ? <Pin size={16} strokeWidth={1.8} /> : <Layers size={16} strokeWidth={1.8} />}</span>
            <div className="min-w-0 flex-1 basis-40">
              <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-bold leading-5 text-[var(--text-primary)]">
                <span className="min-w-0 break-words">{template.name} · {template.code}</span>
                {template.validation.status !== 'READY' && <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full bg-[var(--nm-yellow-bg,#FFFCEB)] px-2.5 text-[12px] font-semibold text-[var(--nm-yellow,#7A5A12)]">Needs update</span>}
              </p>
              <p className={`m-0 truncate text-[12px] leading-4 ${template.validation.status === 'READY' ? 'text-[var(--text-secondary)]' : 'text-[var(--nm-yellow,#7A5A12)]'}`}>{template.validation.status === 'READY' ? template.title : `Needs Update — ${template.validation.messages.join('; ')}`}</p>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-0.5">
              <IconButton label="Move up" onClick={() => onMove(template.id, -1)}><ChevronUp size={16} strokeWidth={1.8} /></IconButton>
              <IconButton label="Move down" onClick={() => onMove(template.id, 1)}><ChevronDown size={16} strokeWidth={1.8} /></IconButton>
              <IconButton label={template.isPinned ? 'Unpin' : 'Pin'} onClick={() => onPin(template)}>{template.isPinned ? <PinOff size={16} strokeWidth={1.8} /> : <Pin size={16} strokeWidth={1.8} />}</IconButton>
              <IconButton label={template.isVisible ? 'Hide' : 'Show'} onClick={() => onVisible(template)}>{template.isVisible ? <Eye size={16} strokeWidth={1.8} /> : <EyeOff size={16} strokeWidth={1.8} />}</IconButton>
              <IconButton label="Edit" onClick={() => onEdit(template)}><Pencil size={16} strokeWidth={1.8} /></IconButton>
              <IconButton label="Duplicate" onClick={() => onDuplicate(template.id)}><Copy size={16} strokeWidth={1.8} /></IconButton>
              <IconButton label="Delete" onClick={() => onDelete(template.id)} danger><Trash2 size={16} strokeWidth={1.8} /></IconButton>
            </div>
          </div>
        ))}
        {!filtered.length && <p className="py-8 text-center text-[14px] text-[var(--text-secondary)]">No Default Tickets found.</p>}
      </div>
      {busy && <p className="mt-3 text-[12px] text-[var(--text-secondary)]">Saving changes…</p>}
    </Modal>
  );
}

/** DESIGN.md pop-up: white, 20px corners, pop-up shadow, 16px title with × on its row, wash footer. */
function Modal({ title, onClose, wide, icon, footer, children }: { title: string; onClose: () => void; wide?: boolean; icon?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(0,11,43,0.4)] p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`flex max-h-[90vh] w-full min-w-0 ${wide ? 'max-w-[640px]' : 'max-w-[400px]'} flex-col overflow-hidden rounded-[20px] bg-[var(--surface-card)] shadow-[0_16px_40px_rgba(0,11,43,0.16)]`}>
        <div className="flex items-center gap-2.5 border-b border-[var(--border-primary)] px-5 py-4">
          {icon && <span className="shrink-0 text-[var(--accent)]" aria-hidden="true">{icon}</span>}
          <h3 className="m-0 min-w-0 flex-1 break-words text-[16px] font-bold leading-6 text-[var(--text-primary)]">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"><X size={16} strokeWidth={1.8} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-5 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

/** A visible label tied to its control by htmlFor (not only by wrapping), so every control has a programmatic name. */
function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return <div className="block min-w-0">{htmlFor ? <label htmlFor={htmlFor} className={LABEL}>{label}</label> : <span className={LABEL}>{label}</span>}{children}</div>;
}
function IconButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) { return <button type="button" title={label} aria-label={label} onClick={onClick} className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] hover:bg-[var(--bg-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${danger ? 'text-[var(--nm-red,#B91C1C)]' : 'text-[var(--text-secondary)]'}`}>{children}</button>; }
