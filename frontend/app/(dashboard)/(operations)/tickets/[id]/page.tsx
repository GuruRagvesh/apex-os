'use client';

import { AssetTicketHistory, AssetTicketView, type AssetHistoryEvent, type AssetTicket } from './asset-ticket-panel';
import {
  usePageCrumbs, TicketStatus, TicketPriority, TicketTag, ticketTypeLabel, useConfirmDialog, Select,
} from '@apex/shared-ui';
import { useState, useRef, useMemo, useEffect } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { commentsApi, workdayApi } from '@/lib/api';
import { ticketsApi } from '@apex/operations-tickets-lifecycle/api';
import { useAuthStore } from '@apex/core-identity';
import { formatRole } from '@apex/operations-tickets-lifecycle/shared/ticket-vocabulary';
import { cn, formatDate, formatRelativeTime } from '@apex/shared-utilities';
import { computeClientTimingState, computeWorkBudget, dueCountdownText, pauseLabel } from '@apex/operations-tickets-sla';
import { SkeletonTicketDetail } from '@apex/shared-ui/components/skeleton';
import { SearchableSelect } from '@apex/shared-ui/components/searchable-select';
import { reviewControls, reviewDecisionLabel, formatHoursMinutes } from '@apex/operations-tickets-lifecycle/shared/review-controls';
import {
  ACTIVE_TIMER_QUERY_KEY, NO_CURRENT_PROOF_MESSAGE, SUBMIT_PROOF_PROMPT,
  attachmentProtectionLabel, attachmentPurposeLabel, groupAttachments, previewKind,
  reviewStartPrompt, shouldOpenEvidenceFirst, uploadPurposeFor,
  type ReviewStartPrompt, type TicketAttachment,
} from '@apex/operations-tickets-lifecycle/shared/review-workspace';
import { useActiveTimer } from '@apex/operations-tickets-lifecycle/components/active-review-banner';
import { WORKDAY_TODAY_QUERY_KEY } from '@apex/operations-tickets-lifecycle/shared/ticket-creation-gate';
import { useSocket } from '@/hooks/useSocket';
import { LinkifiedText } from '@apex/operations-tickets-lifecycle/components/linkified-text';
import { buildTicketEditPayload } from '@apex/operations-tickets-lifecycle/shared/ticket-edit-payload';
import { formatCompanyDate } from '@/lib/company-date';
import toast from 'react-hot-toast';
import { useTicketBackOrigin } from '@apex/operations-tickets-lifecycle/components/use-ticket-nav-state';
import {
  Send, Trash2, Copy, History, Paperclip, Upload, FileText, Loader2, Download, Eye, Edit2, Ban,
  Star, Lock, ArrowDown, MessageCircle, Pause, Play, ClipboardCheck, Clock, Check,
} from 'lucide-react';
import Link from 'next/link';
import { api as authApi, pollWhileHealthy, unwrap } from '@apex/shared-auth';
import {
  Box, BoxTitle, Popup, Banner, ProgressStepper, DetailsGrid, AssigneeCell, Avatar,
  BTN_PRIMARY, BTN_OUTLINE, BTN_TEXT, BTN_DANGER, BTN_MD, BTN_SM, ICON_BTN,
  LABEL_CAPS, FIELD_LABEL, INPUT, TEXTAREA, type StepView, type DetailCell,
} from './ticket-detail-ui';

const RECURRENCE_LABELS: Record<string, string> = {
  daily_morning: 'Every day — Morning (9 AM)',
  daily_evening: 'Every day — Evening (6 PM)',
  weekly: 'Every week',
  monthly: 'Every month',
  '1_month': 'Daily for 1 month',
  '6_months': 'Daily for 6 months',
};

/** Time spent as days, hours and minutes, e.g. "7d 16h 31m". A day is 24 hours, as in the ticket's other timers. */
function formatSpent(totalMins: number): string {
  const parts = [[Math.floor(totalMins / 1440), 'd'], [Math.floor(totalMins / 60) % 24, 'h'], [totalMins % 60, 'm']] as const;
  return parts.filter(([value]) => value > 0).map(([value, unit]) => `${value}${unit}`).join(' ');
}

// ─── Work timer status (display only) ─────────────────────────────────────────
// "Running" comes only from the backend ledger (timers.activeClock), never from
// ticket.status: an IN_PROGRESS ticket is paused while its assignee is on break,
// has ended the day, has punched out or is timing another ticket.
function workTimerStatus(ticket: any): { label: string } {
  if (ticket?.isBlocked) return { label: 'Paused (blocked)' };
  switch (ticket?.status) {
    case 'IN_PROGRESS':
      // A paused label always says why (the assignee's break, punch out, another ticket).
      return ticket?.timers?.activeClock === 'EMPLOYEE_WORK'
        ? { label: 'Running' }
        : { label: pauseLabel(ticket) ?? 'Paused' };
    // Under review only while a reviewer's clock actually runs (ledger), never from status alone.
    case 'REVIEW':      return ticket?.timers?.activeClock === 'REVIEWER_WORK'
        ? { label: 'Under review' }
        : { label: 'Waiting for review' };
    case 'DONE':        return { label: 'Completed' };
    // CLOSED is a cancellation or administrative close, not a completion.
    case 'CLOSED':      return { label: 'Closed' };
    case 'OPEN':
    default:            return { label: 'Not started' };
  }
}

const hm = (seconds: number) => `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
const shortStamp = (value: string | Date) =>
  new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
// Days, hours and minutes (from staging, e.g. "7d 16h 31m"), so long tickets don't read as hundreds of hours.
const minutesText = (totalMins: number) => formatSpent(totalMins) || '0m';

/** "49 days late" / "5h late" / "20m late" from the overdue minutes. */
function lateText(minutes: number) {
  if (minutes >= 1440) {
    const d = Math.floor(minutes / 1440);
    return `${d} day${d === 1 ? '' : 's'} late`;
  }
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h late`;
  if (minutes > 0) return `${minutes}m late`;
  return 'Late';
}

// ─── Copyable Ticket ID ───────────────────────────────────────────────────────
function CopyableId({ ticketId }: { ticketId: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(ticketId).then(() =>
          toast.success(`Copied ${ticketId}`, { duration: 2000 }),
        );
      }}
      className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-primary)] bg-[var(--surface-card)] px-2.5 text-[12px] font-semibold tabular-nums text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
      title="Click to copy"
    >
      {ticketId}
      <Copy size={12} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}

// ─── History helpers ──────────────────────────────────────────────────────────
const FIELD_LABELS: Record<string, string> = {
  status: 'status',
  assignedToId: 'assignee',
  priority: 'priority',
  title: 'title',
  project: 'project',
  dueDate: 'due date',
};

const STATUS_DISPLAY: Record<string, string> = {
  OPEN: 'Open', IN_PROGRESS: 'In Progress', REVIEW: 'Under Review', DONE: 'Done', CLOSED: 'Closed',
};

// A HELP/QUERY ticket is a cross-department request, not ordinary assigned work —
// the assignee label says so plainly.
function assigneeLabelFor(type: string): string {
  if (type === 'QUERY') return 'Routed to';
  if (type === 'HELP') return 'Help from';
  return 'Assigned to';
}

function humanValue(field: string, value: string | null) {
  if (!value) return 'none';
  if (field === 'status') return STATUS_DISPLAY[value] ?? value;
  if (field === 'dueDate') return formatCompanyDate(new Date(value), 'd MMM yyyy');
  return value;
}

const ASSET_KIND_LABEL: Record<string, string> = { NEW: 'New', RETURN: 'Return', REPLACE: 'Replace' };

// ─── Attachment card ──────────────────────────────────────────────────────────
// Capabilities come from the backend: canDelete is true only for the uploader
// of an attachment that is not locked evidence. Nothing here derives it from a
// role, from being a participant, or from owning the ticket.
function AttachmentCard({ att, ticketId, onDelete, highlight, inlinePreview }: {
  att: TicketAttachment & Record<string, any>;
  ticketId: string;
  /** Asks for confirmation itself (in-app pop-up), then deletes. */
  onDelete?: (id: string, filename?: string) => void;
  /** The latest proof of the current review cycle. */
  highlight?: boolean;
  /** Show the image or PDF itself under the card (never a download). */
  inlinePreview?: boolean;
}) {
  const kind = previewKind(att);
  const isImage = kind === 'image';
  const isPdf = kind === 'pdf';
  const sizeKb = att.size ? Math.round(att.size / 1024) : null;
  const purposeLabel = attachmentPurposeLabel(att);
  const protection = attachmentProtectionLabel(att);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  // Images always get a thumbnail; a PDF is fetched only when shown inline.
  const wantsPreview = isImage || (isPdf && Boolean(inlinePreview));

  useEffect(() => {
    if (!wantsPreview) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    setLoadingPreview(true);
    ticketsApi.fetchAttachmentBlob(ticketId, att.id, 'inline')
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => setPreviewUrl(null))
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [att.id, wantsPreview, ticketId]);

  const openBlob = async (mode: 'inline' | 'download') => {
    try {
      const blob = await ticketsApi.fetchAttachmentBlob(ticketId, att.id, mode);
      const url = URL.createObjectURL(blob);
      if (mode === 'download') {
        const a = document.createElement('a');
        a.href = url;
        a.download = att.filename;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Attachment could not be loaded');
    }
  };

  const handleView = () => openBlob('inline');
  const handleDownload = () => openBlob('download');

  return (
    <div
      className={cn(
        'min-w-0 rounded-[14px] border bg-[var(--bg-tertiary)] transition-colors',
        highlight ? 'border-[var(--accent)] shadow-[0_0_0_1px_var(--accent)]' : 'border-[var(--border-primary)]',
      )}
    >
      <div className="flex flex-wrap items-center gap-3 p-3">
        {/* Thumbnail / Icon */}
        <div className="flex h-10 w-10 flex-none items-center justify-center overflow-hidden rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)]">
          {isImage && previewUrl ? (
            <img src={previewUrl} alt={att.filename} className="h-full w-full object-cover" />
          ) : wantsPreview && loadingPreview ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <FileText size={18} strokeWidth={1.8} />
          )}
        </div>

        {/* Info */}
        <div className="min-w-[140px] flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="m-0 min-w-0 text-[14px] font-semibold leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere]" title={att.filename}>{att.filename}</p>
            {purposeLabel && <TicketTag>{purposeLabel}</TicketTag>}
            {highlight && <TicketTag>Latest</TicketTag>}
            {att.cycleNo ? <TicketTag>Cycle {att.cycleNo}</TicketTag> : null}
            {protection && (
              <span className="inline-flex items-center text-[var(--text-secondary)]" title={protection}>
                {/* The reason is read once, from the visible line below. */}
                <Lock size={12} strokeWidth={1.8} aria-hidden="true" />
              </span>
            )}
          </div>
          <p className="m-0 mt-0.5 text-[12px] leading-4 text-[var(--text-secondary)]">
            {sizeKb ? `${sizeKb} KB · ` : ''}
            {att.createdAt ? new Date(att.createdAt).toLocaleDateString() : ''}
            {att.uploadedBy?.name ? ` · by ${att.uploadedBy.name}` : att.legacyProtected ? ' · uploader not recorded' : ''}
          </p>
          {protection && (
            <p className="m-0 mt-0.5 text-[12px] leading-4 text-[var(--text-secondary)]">{protection}</p>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-none items-center gap-1.5">
          <button type="button" onClick={handleView} title="View" aria-label={`View ${att.filename}`} className={cn(BTN_OUTLINE, BTN_SM)}>
            <Eye size={16} strokeWidth={1.8} /> View
          </button>
          <button type="button" onClick={handleDownload} title="Download" aria-label={`Download ${att.filename}`} className={cn(ICON_BTN, 'text-[var(--accent)]')}>
            <Download size={16} strokeWidth={1.8} />
          </button>
          {att.canDelete === true && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(att.id, att.filename)}
              title="Delete"
              aria-label={`Delete ${att.filename}`}
              className={cn(ICON_BTN, 'text-[var(--nm-red,#B91C1C)]')}
            >
              <Trash2 size={16} strokeWidth={1.8} />
            </button>
          )}
        </div>
      </div>

      {/* Inline preview: images and PDFs only; other formats use View / Download. */}
      {inlinePreview && previewUrl && isImage && (
        <div className="px-3 pb-3">
          <img src={previewUrl} alt={att.filename} className="max-h-96 w-full rounded-[12px] bg-[var(--surface-card)] object-contain" />
        </div>
      )}
      {inlinePreview && previewUrl && isPdf && (
        <div className="px-3 pb-3">
          <iframe src={previewUrl} title={`Preview of ${att.filename}`} className="h-96 w-full rounded-[12px] border border-[var(--border-primary)]" />
        </div>
      )}
    </div>
  );
}

// ─── Review-start gate ────────────────────────────────────────────────────────
// Shown to an authorized reviewer who is not timing this review. Opening the
// page changed no timer; only Start Review does, through the backend, which
// pauses the reviewer's running ticket and starts the review together.
function ReviewStartGate({ prompt, starting, onStart, onViewOnly, onGoBack }: {
  prompt: ReviewStartPrompt;
  starting: boolean;
  onStart: () => void;
  onViewOnly: () => void;
  onGoBack: () => void;
}) {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { firstRef.current?.focus(); }, []);
  return (
    <Popup
      title={prompt.title}
      icon={<ClipboardCheck size={20} strokeWidth={1.8} />}
      labelledBy="review-gate-title"
      describedBy="review-gate-message"
      // ×, Escape and a click outside all mean View Only, as Escape did before.
      onClose={onViewOnly}
      dismissPolicy="informational"
      closeLabel="View only"
      maxWidth={440}
      footer={(
        <>
          <button type="button" onClick={onGoBack} className={cn(BTN_OUTLINE, BTN_MD)}>Go back</button>
          <button ref={prompt.canStart ? undefined : firstRef} type="button" onClick={onViewOnly} className={cn(BTN_OUTLINE, BTN_MD)}>View only</button>
          <button
            ref={prompt.canStart ? firstRef : undefined}
            type="button"
            onClick={onStart}
            disabled={!prompt.canStart || starting}
            aria-busy={starting}
            className={cn(BTN_PRIMARY, BTN_MD)}
          >
            {starting ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} strokeWidth={1.8} />}
            {starting ? 'Starting…' : prompt.startLabel}
          </button>
        </>
      )}
    >
      <div id="review-gate-message" className="space-y-2">
        {prompt.message && <p className="m-0 text-[14px] leading-5 text-[var(--text-primary)]">{prompt.message}</p>}
        <p className="m-0 text-[12px] leading-4 text-[var(--text-secondary)]">
          View Only lets you read the ticket and its attachments. Approve and Send Back need a started review.
        </p>
      </div>
    </Popup>
  );
}

// ─── POC Upload Modal ─────────────────────────────────────────────────────────
function PocUploadModal({
  ticketId: _ticketId,
  onUploadAndSubmit,
  onSkip,
  onClose,
  isUploading,
}: {
  ticketId: string;
  onUploadAndSubmit: (file: File) => void;
  onSkip: () => void;
  onClose: () => void;
  isUploading: boolean;
}) {
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = (file: File) => {
    if (file.size > 5 * 1024 * 1024) { toast.error('File must be under 5 MB'); return; }
    setSelectedFile(file);
  };

  return (
    <Popup
      title="Submit for review"
      icon={<Paperclip size={20} strokeWidth={1.8} />}
      // Closing while the submission is in flight would hide its result.
      onClose={isUploading ? undefined : onClose}
      maxWidth={460}
      footer={(
        <>
          <button
            type="button"
            onClick={onSkip}
            disabled={isUploading}
            title="Submit for review without an attachment"
            className={cn(BTN_OUTLINE, BTN_MD)}
          >
            Skip for now
          </button>
          <button
            type="button"
            onClick={() => selectedFile && onUploadAndSubmit(selectedFile)}
            disabled={!selectedFile || isUploading}
            className={cn(BTN_PRIMARY, BTN_MD)}
          >
            {isUploading ? (
              <><Loader2 size={16} className="animate-spin" /> Uploading…</>
            ) : (
              <><Upload size={16} strokeWidth={1.8} /> Upload &amp; submit</>
            )}
          </button>
        </>
      )}
    >
      <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)]">{SUBMIT_PROOF_PROMPT}</p>
      {/* Drop zone */}
      <div
        role="button"
        tabIndex={0}
        className={cn(
          'flex cursor-pointer flex-col items-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed bg-[var(--bg-tertiary)] p-6 text-center text-[var(--text-secondary)] transition-colors',
          dragOver ? 'border-[var(--accent)]' : 'border-[var(--border-primary)] hover:border-[var(--accent)]',
        )}
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = e.dataTransfer.files[0];
          if (file) handleFile(file);
        }}
      >
        {selectedFile ? (
          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-2">
            <FileText size={18} strokeWidth={1.8} className="flex-none text-[var(--accent)]" />
            <span className="min-w-0 text-[14px] font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">
              {selectedFile.name}
            </span>
            <span className="text-[12px]">({Math.round(selectedFile.size / 1024)} KB)</span>
          </div>
        ) : (
          <>
            <Upload size={20} strokeWidth={1.8} />
            <b className="text-[14px] text-[var(--text-primary)]">Drop files here or click to upload</b>
            <span className="text-[12px] leading-4">Optional · images, PDF, Word, Excel, CSV, text or ZIP (max 5 MB)</span>
          </>
        )}
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
        />
      </div>
    </Popup>
  );
}

/** Five blue stars (read-only), with the number for screen readers and on hover. */
function StarsRead({ value }: { value?: number | null }) {
  const n = Number(value ?? 0);
  return (
    <span className="inline-flex items-center gap-0.5" title={`${n} of 5`} aria-label={`${n} of 5`}>
      {[1, 2, 3, 4, 5].map((s) => (
        <Star key={s} size={16} strokeWidth={1.8} className={s <= n ? 'text-[var(--accent)]' : 'text-[var(--border-primary)]'} fill={s <= n ? 'currentColor' : 'none'} aria-hidden="true" />
      ))}
    </span>
  );
}

/** Five blue stars to pick a rating. */
function StarsPick({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="group" aria-label={label}>
      {[1, 2, 3, 4, 5].map((s) => (
        <button key={s} type="button" onClick={() => onChange(s)} aria-label={`${s} of 5`} aria-pressed={s <= value}
          className={cn('rounded-[12px] p-0.5', s <= value ? 'text-[var(--accent)]' : 'text-[var(--border-primary)] hover:text-[var(--accent)]')}>
          <Star size={20} strokeWidth={1.8} fill={s <= value ? 'currentColor' : 'none'} />
        </button>
      ))}
    </span>
  );
}

const DECISION_DOT: Record<string, string> = {
  APPROVED: '#6CC08B', REWORK: '#C25555', WITHDRAWN: 'var(--nm-grey, #646C7C)', CANCELLED: 'var(--nm-grey, #646C7C)',
};

// ─── Main Page ────────────────────────────────────────────────────────────────
type Tab = 'comments' | 'history' | 'attachments' | 'reviews';

export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromContext = searchParams.get('from');
  const fromProjectId = searchParams.get('projectId');
  const fromProjectName = searchParams.get('projectName')
    ? decodeURIComponent(searchParams.get('projectName')!)
    : null;
  const { user } = useAuthStore();
  const qc = useQueryClient();
  // In-app confirm pop-up (replaces window.confirm); {dialog} is rendered once below.
  const { confirm, dialog } = useConfirmDialog();

  const [comment, setComment] = useState('');
  const [activeTab, setActiveTab] = useState<Tab>('comments');
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectComment, setRejectComment] = useState('');
  // Optional estimate for the rework cycle, in hours (sent as minutes).
  const [reworkEstimateHours, setReworkEstimateHours] = useState('');
  const [taskEfficiencyRating, setTaskEfficiencyRating] = useState(0);
  const [employeePerformanceRating, setEmployeePerformanceRating] = useState(0);
  const [employeeAttitudeRating, setEmployeeAttitudeRating] = useState(0);
  const [ratingComment, setRatingComment] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  // POC upload modal state
  const [showPocModal, setShowPocModal] = useState(false);
  const [pocUploading, setPocUploading] = useState(false);
  // The reviewer chose View Only on the review-start prompt (no timer started).
  const [viewOnly, setViewOnly] = useState(false);
  useEffect(() => { setViewOnly(false); }, [id]);
  // Edit modal state
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  // Block modal state
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [blockReason, setBlockReason] = useState('');

  const { data: ticket, isLoading, isError: ticketLoadFailed } = useQuery({
    queryKey: ['ticket', id],
    queryFn: () => ticketsApi.getOne(id) as Promise<any>,
    // The work timer is paused/resumed by the assignee's own workday (break, end
    // day, punch), which no mutation on this page sees. Poll so the ledger-backed
    // timer state stays current.
    refetchInterval: pollWhileHealthy(30_000),
    refetchOnWindowFocus: true,
  });
  // A Help ticket to HR with asset details is an asset ticket: it gets its own layout and stages.
  const { data: assetTicket } = useQuery({
    queryKey: ['asset-ticket', ticket?.id],
    queryFn: () => unwrap<AssetTicket | null>(authApi.get(`/asset-tickets/by-ticket/${ticket!.id}`)),
    enabled: ticket?.type === 'HELP',
    refetchOnWindowFocus: true,
  });
  const isAsset = Boolean(assetTicket);
  // Request to HR: History is the whole request, step by step (under 'asset-ticket' so every action on it refreshes this too).
  const assetHistory = useQuery({
    queryKey: ['asset-ticket', 'history', ticket?.id],
    queryFn: () => unwrap<AssetHistoryEvent[]>(authApi.get(`/asset-tickets/by-ticket/${ticket!.id}/history`)),
    enabled: isAsset && activeTab === 'history',
    refetchOnWindowFocus: true,
  });

  // The viewer's running clock, from the ledger: names the ticket a review start would pause.
  const { data: activeTimer, isSuccess: activeTimerKnown, isError: activeTimerFailed } = useActiveTimer();
  // The shared workday answer: a review cannot start while the person's day
  // is IDLE (only sessions from before idle detection was retired can be).
  const { data: workdayToday } = useQuery({
    queryKey: WORKDAY_TODAY_QUERY_KEY,
    queryFn: () => workdayApi.getToday() as Promise<any>,
    staleTime: 15_000,
  });
  const workdayIdle = (workdayToday as any)?.session?.status === 'IDLE';

  // Active people this person may assign to, every one of them (GET /users stops at 50 names and holds people who left).
  const { data: assignablePeople } = useQuery({
    queryKey: ['ticket-assignable-people', user?.id ?? null],
    queryFn: () => ticketsApi.getAssignablePeople() as Promise<Array<{ id: string; name: string; role: string | null }>>,
    enabled: Boolean(user?.id),
    staleTime: 60_000,
  });

  // QUERY/HELP tickets carry a targetDepartmentId (raw column, always returned) but
  // findOne() doesn't include the targetDepartment relation, so the name isn't on
  // the ticket response — resolve it frontend-only via the existing, unmodified
  // routing-departments endpoint instead of touching the backend include list.
  const { data: targetDepartments } = useQuery({
    queryKey: ['ticket-target-departments', ticket?.type],
    queryFn: () => ticketsApi.getRoutingDepartments(ticket.type as 'QUERY' | 'HELP') as Promise<any[]>,
    enabled: Boolean(ticket && ticket.type !== 'TASK' && ticket.targetDepartmentId),
  });
  const targetDepartmentName = Array.isArray(targetDepartments)
    ? targetDepartments.find((d: any) => d.id === ticket?.targetDepartmentId)?.name
    : undefined;

  const { data: history } = useQuery({
    queryKey: ['ticket-history', id],
    queryFn: () => ticketsApi.getHistory(id) as Promise<any[]>,
    enabled: activeTab === 'history',
  });

  // The request's own steps already say these.
  const shownHistory = (history ?? []).filter((h: any) => !isAsset || !(h.field === 'managerDecision' || (h.field === 'status' && ['DONE', 'CLOSED'].includes(h.newValue))));

  const resolveUserName = (userIdOrName: string | null) => {
    if (!userIdOrName) return 'none';
    const known = [...(assignablePeople ?? []), ticket?.assignedTo, ticket?.createdBy, ...(ticket?.assignees ?? []).map((a: any) => a.user)];
    const found = known.find((u: any) => u?.id === userIdOrName);
    return found ? found.name : userIdOrName;
  };

  const formatHistoryItem = (h: any) => {
    const actor = h.changedBy?.name || 'Someone';
    const field = h.field;
    const oldVal = h.oldValue;
    const newVal = h.newValue;

    if (field === 'status') {
      return (
        <span className="text-[14px] leading-5 text-[var(--text-primary)]">
          <span className="font-semibold text-[var(--text-primary)]">{actor}</span>
          {' moved ticket to '}
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{STATUS_DISPLAY[newVal] || newVal}</span>
        </span>
      );
    }
    if (field === 'assignedToId') {
      const newName = h.newName ?? resolveUserName(newVal);
      return (
        <span className="text-[14px] leading-5 text-[var(--text-primary)]">
          <span className="font-semibold text-[var(--text-primary)]">{actor}</span>
          {newVal ? (
            <>
              {' reassigned the ticket to '}
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{newName}</span>
            </>
          ) : (
            ' unassigned the ticket'
          )}
        </span>
      );
    }
    if (field === 'secondaryAssignee') {
      const name = (newVal ? h.newName : h.oldName) ?? resolveUserName(newVal ? newVal : oldVal);
      return (
        <span className="text-[14px] leading-5 text-[var(--text-primary)]">
          <span className="font-semibold text-[var(--text-primary)]">{actor}</span>
          {newVal ? (
            <>
              {' added '}
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{name}</span>
              {' as a collaborator'}
            </>
          ) : (
            <>
              {' removed '}
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{name}</span>
              {' from the ticket'}
            </>
          )}
        </span>
      );
    }
    if (field === 'priority') {
      return (
        <span className="text-[14px] leading-5 text-[var(--text-primary)]">
          <span className="font-semibold text-[var(--text-primary)]">{actor}</span>
          {' changed priority to '}
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{newVal}</span>
        </span>
      );
    }
    return (
      <span className="text-[14px] leading-5 text-[var(--text-primary)]">
        <span className="font-semibold text-[var(--text-primary)]">{actor}</span>
        {' updated '}
        <span className="font-medium">{FIELD_LABELS[field] || field}</span>
        {' from '}
        <span className="line-through" style={{ color: 'var(--text-tertiary)' }}>{humanValue(field, oldVal)}</span>
        {' → '}
        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{humanValue(field, newVal)}</span>
      </span>
    );
  };

  useSocket({
    onTicketStatusChanged: ({ ticketId: changedId, newStatus }) => {
      if (ticket && changedId === ticket.id) {
        qc.invalidateQueries({ queryKey: ['ticket', id] });
        qc.invalidateQueries({ queryKey: ['ticket-history', id] });
        toast(`Status changed to ${newStatus.replace('_', ' ')}`, { icon: '🔄', duration: 3000 });
      }
    },
  });

  // Everything a ticket change can affect: this ticket and its history, the
  // ticket lists and counts, the approval queues and their reminders, and the
  // viewer's own clock and workday. So the details, the list and Pending
  // Approvals never disagree after an action taken here.
  const refreshTicketViews = () => {
    qc.invalidateQueries({ queryKey: ['ticket', id] });
    qc.invalidateQueries({ queryKey: ['ticket-history', id] });
    qc.invalidateQueries({ queryKey: ['tickets'] });
    qc.invalidateQueries({ queryKey: ['ticket-stats'] });
    qc.invalidateQueries({ queryKey: ['ticket-pending-approvals'] });
    qc.invalidateQueries({ queryKey: ['approval-reminders-pending-approvals'] });
    qc.invalidateQueries({ queryKey: ['approval-reminders-unread-notifications'] });
    qc.invalidateQueries({ queryKey: ACTIVE_TIMER_QUERY_KEY });
    qc.invalidateQueries({ queryKey: WORKDAY_TODAY_QUERY_KEY });
  };

  const updateStatus = useMutation({
    mutationFn: (status: string) => ticketsApi.updateStatus(ticket.id, status),
    onSuccess: (_data, status) => {
      refreshTicketViews();
      toast.success(status === 'CLOSED' ? 'Ticket closed' : 'Status updated');
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to update status'),
  });

  // Intercept REVIEW click to show POC modal
  const handleStatusClick = (status: string) => {
    if (status === 'REVIEW') {
      setShowPocModal(true);
    } else {
      updateStatus.mutate(status);
    }
  };

  // One request: the submission and its optional proof commit together, or
  // nothing is submitted and nothing is attached.
  const submitForReview = async (file: File | null) => {
    setPocUploading(true);
    try {
      await ticketsApi.submitForReview(ticket.id, file);
      refreshTicketViews();
      toast.success(file ? 'Submitted for review with proof of completion' : 'Submitted for review');
      setShowPocModal(false);
    } catch (e: any) {
      toast.error(e?.message || 'Could not submit for review. Nothing was submitted or attached.');
    } finally {
      setPocUploading(false);
    }
  };

  const handlePocUploadAndSubmit = (file: File) => submitForReview(file);
  const handlePocSkip = () => submitForReview(null);

  const assignMutation = useMutation({
    mutationFn: (assignedToId: string) => ticketsApi.assign(ticket.id, assignedToId),
    onSuccess: () => {
      refreshTicketViews();
      toast.success('Assigned!');
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to assign'),
  });

  const invalidateAfterUnassign = () => {
    refreshTicketViews();
    qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
  };

  const unassignPrimaryMutation = useMutation({
    mutationFn: () => ticketsApi.unassignPrimary(ticket.id),
    onSuccess: () => {
      invalidateAfterUnassign();
      toast.success('Primary assignee unassigned');
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to unassign'),
  });

  const removeAssigneeMutation = useMutation({
    mutationFn: (userId: string) => ticketsApi.removeAssignee(ticket.id, userId),
    onSuccess: () => {
      invalidateAfterUnassign();
      toast.success('Assignee removed');
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to remove assignee'),
  });

  const handleUnassignPrimary = async () => {
    const ok = await confirm({
      title: ticket.assignedTo?.name ? `Unassign ${ticket.assignedTo.name}?` : 'Unassign primary assignee?',
      message: 'The ticket will be unassigned.' + (ticket.status === 'IN_PROGRESS' ? ' Since this ticket is In Progress, it will be moved back to Open.' : ''),
      confirmLabel: 'Unassign',
    });
    if (!ok) return;
    unassignPrimaryMutation.mutate();
  };

  const handleRemoveAssignee = async (userId: string, name?: string) => {
    const ok = await confirm({
      title: `Remove ${name || 'this assignee'}?`,
      message: `${name || 'This assignee'} will no longer be on this ticket.`,
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    removeAssigneeMutation.mutate(userId);
  };

  const addComment = useMutation({
    mutationFn: () => commentsApi.create(id, comment),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ticket', id] });
      toast.success('Comment added');
      setComment('');
    },
    onError: () => toast.error('Failed to add comment'),
  });

  const deleteTicket = useMutation({
    mutationFn: () => ticketsApi.remove(ticket.id),
    onSuccess: () => { refreshTicketViews(); router.push('/tickets'); toast.success('Ticket deleted'); },
    onError: () => toast.error('Failed to delete ticket'),
  });

  const approveCreationMutation = useMutation({
    mutationFn: () => ticketsApi.approveTicketCreation(ticket.id),
    onSuccess: () => {
      refreshTicketViews();
      toast.success('Task approved and created');
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to approve task'),
  });

  const rejectCreationMutation = useMutation({
    mutationFn: () => ticketsApi.rejectTicketCreation(ticket.id, rejectComment),
    onSuccess: () => {
      refreshTicketViews();
      toast.success('Task creation rejected');
      setRejectMode(false);
      setRejectComment('');
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to reject task'),
  });

  const approveMutation = useMutation({
    // Self-assigned TASK tickets are comment-only — never send star ratings.
    // QUERY creator and HELP requester can submit full ratings.
    mutationFn: () => {
      const ratingsAllowed = !ticket.selfAssigned;
      return ticketsApi.approve(ticket.id, ratingsAllowed
        ? { taskEfficiencyRating, employeePerformanceRating, employeeAttitudeRating, ratingComment }
        : { ratingComment });
    },
    onSuccess: () => {
      refreshTicketViews();
      toast.success('Ticket approved ✓');
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to approve ticket'),
  });

  const rejectMutation = useMutation({
    mutationFn: () => {
      const hours = parseFloat(reworkEstimateHours);
      const minutes = Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : null;
      return ticketsApi.reject(ticket.id, rejectComment, minutes);
    },
    onSuccess: () => {
      refreshTicketViews();
      toast.success('Ticket sent back to In Progress');
      setRejectMode(false);
      setRejectComment('');
      setReworkEstimateHours('');
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to reject ticket'),
  });

  // Review clock and withdrawal. After success the ticket, its history, the
  // ticket lists and the workday (the clocks it reports) are all refreshed.
  const refreshAfterReviewAction = refreshTicketViews;
  const startReviewMutation = useMutation({
    mutationFn: () => ticketsApi.startReview(ticket.id),
    onSuccess: () => { refreshAfterReviewAction(); toast.success('Review started'); },
    // The backend's safe message (e.g. "Punch In before starting a review.").
    onError: (e: any) => { refreshAfterReviewAction(); toast.error(e?.message || 'Could not start the review'); },
  });
  const pauseReviewMutation = useMutation({
    mutationFn: () => ticketsApi.pauseReview(ticket.id),
    onSuccess: () => { refreshAfterReviewAction(); toast.success('Review paused'); },
    onError: (e: any) => { refreshAfterReviewAction(); toast.error(e?.message || 'Could not pause the review'); },
  });
  const withdrawMutation = useMutation({
    mutationFn: () => ticketsApi.withdraw(ticket.id),
    onSuccess: () => { refreshAfterReviewAction(); toast.success('Submission withdrawn — the ticket is back In Progress'); },
    onError: (e: any) => { refreshAfterReviewAction(); toast.error(e?.message || 'Could not withdraw the submission'); },
  });

  const editMutation = useMutation({
    mutationFn: (data: any) => ticketsApi.update(ticket.id, data),
    onSuccess: () => {
      refreshTicketViews();
      toast.success('Ticket updated');
      setEditing(false);
    },
    onError: (e: any) => toast.error(e?.message || 'Update failed'),
  });

  const uploadMutation = useMutation({
    // The backend records the viewer as the uploader and re-checks the purpose.
    mutationFn: (file: File) => ticketsApi.uploadAttachment(ticket.id, file, false, uploadPurposeFor(ticket, user?.id)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ticket', id] });
      toast.success('File uploaded');
      setActiveTab('attachments');
    },
    onError: (e: any) => toast.error(e?.message || 'Upload failed'),
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attId: string) => ticketsApi.deleteAttachment(ticket.id, attId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ticket', id] });
      toast.success('Attachment deleted');
    },
    // The backend's safe reason (not the uploader, locked evidence, legacy).
    onError: (e: any) => toast.error(e?.message || 'Failed to delete attachment'),
  });

  const blockMutation = useMutation({
    mutationFn: () => ticketsApi.blockTicket(ticket.id, blockReason.trim()),
    onSuccess: () => {
      refreshTicketViews();
      toast.success('Ticket blocked');
      setShowBlockModal(false);
      setBlockReason('');
    },
    // Surface the backend authorization / validation message — never hide it
    onError: (e: any) => toast.error(e?.message || 'Failed to block ticket'),
  });

  const unblockMutation = useMutation({
    mutationFn: () => ticketsApi.unblockTicket(ticket.id),
    onSuccess: () => {
      refreshTicketViews();
      toast.success('Ticket unblocked');
    },
    onError: (e: any) => toast.error(e?.message || 'Failed to unblock ticket'),
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast.error('File must be under 5 MB'); return; }
    uploadMutation.mutate(file);
    e.target.value = '';
  };

  // Evidence first: once the reviewer is in this review (started it, or chose
  // View Only), current-cycle proof opens the Attachments tab. Once per review
  // cycle, so the reviewer can still move between tabs freely.
  const evidenceShownFor = useRef<string | null>(null);
  useEffect(() => {
    if (!ticket || ticket.status !== 'REVIEW' || ticket.viewerCanApprove !== true) return;
    const entered = viewOnly || reviewControls(ticket, user?.id, { isLoading: false, isError: false }).reviewRunningForViewer;
    const key = `${ticket.id}:${ticket.currentReviewCycle?.id ?? ''}`;
    if (!entered || evidenceShownFor.current === key) return;
    evidenceShownFor.current = key;
    if (shouldOpenEvidenceFirst(ticket)) setActiveTab('attachments');
  }, [ticket, viewOnly, user?.id]);

  // Opened straight from the Tickets list or Kanban: Back is the browser's
  // Back, so that page returns with its filters, view and scroll. Anything
  // else (a direct link, a refresh, a notification) goes to /tickets.
  const backOrigin = useTicketBackOrigin(id, user?.id);
  // The same origin names the shared "← Back to …" button: Tickets (with its filters) or Kanban Board.
  const [originPath, setOriginPath] = useState<string | null>(null);
  useEffect(() => { setOriginPath(backOrigin()); }, [backOrigin]);

  const breadcrumbs = useMemo(() => {
    if (fromContext === 'project' && fromProjectId && fromProjectName) {
      return [
        { label: 'Projects', href: '/projects' },
        { label: fromProjectName, href: `/projects/${fromProjectId}` },
        { label: ticket?.ticketId || 'Ticket', href: null },
      ];
    }
    if (originPath?.startsWith('/kanban')) {
      return [
        { label: 'Kanban Board', href: originPath },
        { label: ticket?.ticketId || 'Ticket', href: null },
      ];
    }
    return [
      { label: 'Tickets', href: originPath?.startsWith('/tickets') ? originPath : '/tickets' },
      { label: ticket?.ticketId || 'Ticket', href: null },
    ];
  }, [fromContext, fromProjectId, fromProjectName, ticket, originPath]);
  // The shared breadcrumb row above the page shows this trail.
  usePageCrumbs(breadcrumbs.map((crumb) => ({ label: crumb.label, href: crumb.href ?? undefined })));

  const handleBack = () => {
    if (fromContext === 'project' && fromProjectId) {
      router.push(`/projects/${fromProjectId}`);
    } else if (backOrigin()) {
      router.back();
    } else {
      router.push('/tickets');
    }
  };

  if (isLoading) return <div className="apex-tickets apex-green-section"><SkeletonTicketDetail /></div>;
  if (!ticket) return <div className="apex-tickets apex-green-section text-center py-12" style={{ color: 'var(--text-secondary)' }}>This ticket could not be located</div>;

  const roleName = (user?.role as any)?.name ?? (user?.role as any) ?? '';
  const isManagerPlus = ['MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  const isParticipant = ticket.createdById === user?.id || ticket.assignedToId === user?.id;
  const canEdit = isManagerPlus || isParticipant;
  const canDelete = isManagerPlus;
  const isTeamLeadPlus = ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  // Backend is the source of truth: `selfAssigned` and `viewerCanApprove` are computed
  // server-side (hierarchy chain). The frontend only mirrors them — it never decides policy.
  const isSelfAssigned = Boolean(ticket.selfAssigned);
  const ratingsAllowed = !isSelfAssigned && ticket.type !== 'HELP';
  const canApprove = Boolean(ticket.viewerCanApprove) && ticket.status === 'REVIEW';
  const review = reviewControls(ticket, user?.id, { isLoading, isError: ticketLoadFailed });
  const reviewActionPending =
    startReviewMutation.isPending || pauseReviewMutation.isPending || withdrawMutation.isPending ||
    approveMutation.isPending || rejectMutation.isPending;
  // Mandatory before any decision; shown once the running clock is known so the
  // prompt can name the ticket a start would pause.
  const showReviewGate = review.needsReviewStart && !viewOnly && !workdayIdle && (activeTimerKnown || activeTimerFailed);
  const grouped = groupAttachments(ticket.attachments, ticket.currentReviewCycle?.id);
  const attachmentDelete = async (attId: string, filename?: string) => {
    const ok = await confirm({
      title: 'Delete attachment?',
      message: `${filename || 'This attachment'} will be deleted.`,
      confirmLabel: 'Delete',
    });
    if (ok) deleteAttachmentMutation.mutate(attId);
  };
  // The self-assigned worker is in REVIEW but must wait for their reporting hierarchy.
  const isSelfWorkerAwaitingReview =
    isSelfAssigned && ticket.createdById === user?.id && ticket.status === 'REVIEW' && !canApprove;
  const isDone = ticket.status === 'DONE' || ticket.status === 'CLOSED';
  // Block/unblock: backend (TicketAccessService.assertCanBlockTicket) is the final authority.
  // This is a client-side approximation so we don't show the action to users who clearly cannot use it.
  // Board 12 (2026-11-25): everyone, interns included, may block their own tickets; leads and above
  // see the button too and the server checks team scope / hierarchy (see assertCanBlockTicket).
  const canToggleBlock = isTeamLeadPlus || isParticipant;

  const submitComment = () => { if (comment.trim()) addComment.mutate(); };

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: 'comments', label: 'Comments', count: ticket.comments?.length ?? 0 },
    ...(isAsset ? [] : [{ key: 'reviews' as Tab, label: 'Reviews', count: ticket.reviewCycles?.length ?? 0 }]),
    { key: 'history', label: 'History' },
    { key: 'attachments', label: 'Attachments', count: ticket.attachments?.length ?? 0 },
  ];

  // ── Confirmed actions (in-app confirm, same follow-up as before) ──────────
  const handleDeleteTicket = async () => {
    const ok = await confirm({
      title: 'Delete ticket?',
      message: `${ticket.ticketId} will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
    });
    if (ok) deleteTicket.mutate();
  };
  const handleCloseTicket = async () => {
    const ok = await confirm({
      title: 'Close ticket?',
      message: 'A closed ticket cannot be reopened or edited.',
      confirmLabel: 'Close ticket',
    });
    if (ok) updateStatus.mutate('CLOSED');
  };
  const openEdit = () => {
    setEditForm({
      title: ticket.title,
      description: ticket.description ?? '',
      priority: ticket.priority,
      dueDate: ticket.dueDate ? new Date(ticket.dueDate).toISOString().split('T')[0] : '',
      estimatedMinutes: ticket.estimatedMinutes ? String(ticket.estimatedMinutes) : '',
    });
    setEditing(true);
  };

  // ── Progress (same click rules as the old vertical stepper) ───────────────
  const STEPS = ['OPEN', 'IN_PROGRESS', 'REVIEW', 'DONE'];
  const STEP_LABEL: Record<string, string> = { OPEN: 'Open', IN_PROGRESS: 'In progress', REVIEW: 'Under review', DONE: 'Done' };
  const currentIdx = STEPS.indexOf(ticket.status);
  const isClosed = ticket.status === 'CLOSED';
  const stepDate: Record<string, string | null> = {
    OPEN: ticket.createdAt ? shortStamp(ticket.createdAt) : null,
    // "Started" is the real work start; never while OPEN.
    IN_PROGRESS: ticket.actualStartAt && ticket.status !== 'OPEN' ? `Started ${shortStamp(ticket.actualStartAt)}` : null,
    REVIEW: ticket.submittedAt ? `Submitted ${shortStamp(ticket.submittedAt)}` : null,
    DONE: ticket.actualCompletedAt ? shortStamp(ticket.actualCompletedAt) : null,
  };
  // A closed ticket: fill the stages it actually reached, then end on a grey "Closed". Nothing is clickable.
  const closedReached = ticket.actualCompletedAt ? 3 : ticket.submittedAt ? 2 : ticket.actualStartAt ? 1 : 0;
  const stepViews: StepView[] = isClosed ? [
    ...STEPS.slice(0, closedReached + 1).map((s): StepView => ({
      key: s, label: STEP_LABEL[s], state: 'done',
      date: s === 'IN_PROGRESS' && ticket.actualStartAt ? `Started ${shortStamp(ticket.actualStartAt)}` : stepDate[s],
      clickable: false,
    })),
    { key: 'CLOSED', label: 'Closed', state: 'closed', date: ticket.closedAt ? shortStamp(ticket.closedAt) : null, clickable: false },
  ] : STEPS.map((s, i) => {
    const isPast = i < currentIdx;
    const isCurrent = i === currentIdx;
    const isNext = i === currentIdx + 1;
    const canClick = canEdit && !updateStatus.isPending && !pocUploading && (isNext || (isPast && !isClosed));
    return {
      key: s,
      label: STEP_LABEL[s],
      // The last stage, once reached, reads as finished.
      state: isPast || (isCurrent && s === 'DONE') ? 'done' : isCurrent ? 'current' : 'todo',
      date: i <= currentIdx ? stepDate[s] : null,
      clickable: canClick,
      onClick: () => { if (canClick) handleStatusClick(s); },
      title: canClick ? (s === 'REVIEW' ? 'Submit for review' : `Move to ${STEP_LABEL[s]}`) : undefined,
    };
  });
  // A meeting ticket follows the meeting, not the ticket steps (owner, 9 Dec 2026):
  // Open (booked) → In progress (running, then waiting for approval) → Approved, or a red Rejected.
  const meeting = (ticket as any).meeting as any | null;
  const meetingSteps: StepView[] | null = meeting ? (() => {
    const approved = meeting.approvalStatus === 'APPROVED' || meeting.approvalStatus === 'NOT_REQUIRED';
    const rejected = meeting.approvalStatus === 'REJECTED';
    const cancelled = meeting.status === 'CANCELLED';
    const started = Boolean(meeting.startedAt) || meeting.status === 'IN_PROGRESS' || meeting.status === 'COMPLETED';
    const decider = (meeting.approvalResponses ?? []).find((r: any) => r.approverId === meeting.decidedById)?.approverNameSnapshot;
    const waiting = (meeting.approvalResponses ?? []).filter((r: any) => r.status === 'PENDING').map((r: any) => r.approverNameSnapshot);
    const decidedLine = [decider ? `by ${decider}` : null, meeting.decidedAt ? shortStamp(meeting.decidedAt) : null].filter(Boolean).join(' · ') || null;
    const openDate = meeting.scheduledStartAt && !started ? `For ${shortStamp(meeting.scheduledStartAt)}` : shortStamp(meeting.createdAt ?? ticket.createdAt);
    const progressDate = meeting.status === 'COMPLETED' && !approved && !rejected
      ? (waiting.length ? `Waiting for ${waiting.join(', ')}` : 'Waiting for approval')
      : meeting.startedAt ? `Started ${shortStamp(meeting.startedAt)}` : null;
    const step = (key: string, label: string, state: StepView['state'], date: string | null): StepView => ({ key, label, state, date, clickable: false });
    if (cancelled) return [step('OPEN', 'Open', 'done', openDate), step('CANCELLED', 'Cancelled', 'closed', null)];
    return [
      step('OPEN', 'Open', started ? 'done' : 'current', openDate),
      step('IN_PROGRESS', 'In progress', approved || rejected ? 'done' : started ? 'current' : 'todo', started ? progressDate : null),
      rejected ? step('REJECTED', 'Rejected', 'rejected', decidedLine) : step('APPROVED', 'Approved', approved ? 'done' : 'todo', approved ? decidedLine : null),
    ];
  })() : null;
  // Submit for review = the old "advance" click on Under review (IN_PROGRESS → REVIEW).
  const canSubmitForReview = !meeting && canEdit && ticket.status === 'IN_PROGRESS';
  const statusBusy = updateStatus.isPending || pocUploading;
  const showProgress = ticket.status !== 'PENDING_APPROVAL';
  const hasDescriptionPart = Boolean(ticket.description) || Boolean(ticket.taskType);

  // ── Details ───────────────────────────────────────────────────────────────
  const timing = computeClientTimingState(ticket);
  const budget = computeWorkBudget(ticket);
  const due = ticket.dueDate ? new Date(ticket.dueDate) : null;
  const overdue = Boolean(ticket.isOverdue);
  const ageText = ticket.timers ? hm(ticket.timers.totalTicketSeconds) : null;
  const lateMinutes = timing.isOverdue
    ? timing.overdueMinutes
    : due ? Math.max(0, Math.floor((Date.now() - due.getTime()) / 60000)) : 0;
  const estimateText = ticket.estimatedMinutes
    ? (ticket.estimatedMinutes < 60
      ? `${ticket.estimatedMinutes} min`
      : `${Math.floor(ticket.estimatedMinutes / 60)}h${ticket.estimatedMinutes % 60 > 0 ? ` ${ticket.estimatedMinutes % 60}m` : ''}`)
    : ticket.estimatedTime ? `${ticket.estimatedTime}h` : '—';
  const userList = assignablePeople ?? [];
  // The current assignee stays readable when the list does not hold them (they left, or are in another department).
  const currentOutsideList = ticket.assignedToId && !userList.some((u) => u.id === ticket.assignedToId) ? ticket.assignedTo?.name ?? 'Current assignee' : null;
  const extraAssignees = (ticket.assignees ?? [])
    .filter((a: any) => a.user?.id !== ticket.assignedToId)
    .map((a: any) => ({ userId: a.user?.id, name: a.user?.name }));

  const assigneeSelect = (
    <SearchableSelect
      aria-label="Change assignee"
      value={ticket.assignedToId || ''}
      onChange={(e) => {
        if (e.target.value === '') { handleUnassignPrimary(); return; }
        assignMutation.mutate(e.target.value);
      }}
      className="w-full"
      triggerClassName="apex-select w-full !h-10 !rounded-[12px] !text-[14px]"
    >
      <option value="">{ticket.assignedToId ? 'Unassign' : 'Unassigned'}</option>
      {currentOutsideList && <option value={ticket.assignedToId}>{currentOutsideList} — current assignee</option>}
      {userList.map((u) => (
        <option key={u.id} value={u.id}>{u.name} — {formatRole(u.role)}</option>
      ))}
    </SearchableSelect>
  );

  const detailCells: DetailCell[] = [
    {
      key: 'assigned', label: '', value: null,
      render: (
        <AssigneeCell
          label={assigneeLabelFor(ticket.type)}
          primary={ticket.assignedTo ? { userId: ticket.assignedTo.id ?? ticket.assignedToId, name: ticket.assignedTo.name } : null}
          extras={extraAssignees}
          canEdit={canEdit}
          onRemovePrimary={handleUnassignPrimary}
          onRemoveExtra={handleRemoveAssignee}
          removingPrimary={unassignPrimaryMutation.isPending}
          removingExtra={removeAssigneeMutation.isPending}
          changeControl={assigneeSelect}
        />
      ),
    },
    { key: 'by', label: 'Assigned by', value: ticket.createdBy?.name ?? '—' },
    { key: 'dept', label: ticket.type !== 'TASK' ? 'Requesting department' : 'Department', value: ticket.department?.name ?? '—' },
    { key: 'work', label: 'Employee work time', value: ticket.timers ? hm(ticket.timers.employeeWorkSeconds) : '—', active: Boolean(ticket.timers) && ticket.timers.activeClock === 'EMPLOYEE_WORK' },
    {
      key: 'created', label: 'Created', value: formatDate(ticket.createdAt),
      title: `Reported by ${ticket.createdBy?.name ?? 'someone'} · ${formatRelativeTime(ticket.createdAt)}`,
    },
    {
      key: 'due', label: 'Due',
      value: due ? `${formatDate(due)}, ${due.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '—',
      danger: Boolean(due) && overdue,
    },
    { key: 'started', label: 'Started', value: ticket.actualStartAt && ticket.status !== 'OPEN' ? shortStamp(ticket.actualStartAt) : '—' },
    { key: 'est', label: 'Estimated', value: estimateText },
    overdue
      ? { key: 'age', label: 'Ticket age', value: lateText(lateMinutes), danger: true, title: ageText ? `Ticket age: ${ageText}` : undefined }
      : { key: 'age', label: 'Ticket age', value: ageText ?? '—', title: 'Time since work first started, up to completion' },
    { key: 'timer', label: 'Work timer', value: workTimerStatus(ticket).label },
    {
      key: 'reviewer', label: 'Reviewer active', value: ticket.timers ? formatHoursMinutes(ticket.timers.reviewerWorkSeconds) : '—', active: Boolean(ticket.timers) && ticket.timers.activeClock === 'REVIEWER_WORK',
      title: 'Time a reviewer actively spent reviewing (Start Review to Pause / decision)',
    },
    {
      key: 'turnaround', label: 'Review turnaround', value: ticket.timers ? formatHoursMinutes(ticket.timers.reviewTurnaroundSeconds) : '—',
      title: 'Wall-clock time in review (the review SLA clock); keeps running while nobody is reviewing',
    },
  ];

  // Everything else the old Details / Timing / Task type cards showed, only when it applies.
  if (ticket.type !== 'TASK' && ticket.targetDepartmentId && targetDepartmentName) {
    detailCells.push({ key: 'target', label: ticket.type === 'HELP' ? 'Help from department' : 'Target department', value: targetDepartmentName });
  }
  if (ticket.project) {
    detailCells.push({
      key: 'project', label: 'Project',
      value: <Link href={`/projects/${ticket.project.id}`} className="text-[var(--accent)] hover:underline">{ticket.project.projectId} — {ticket.project.name}</Link>,
    });
  }
  if (ticket.status !== 'PENDING_APPROVAL') {
    if (budget) {
      detailCells.push({ key: 'left', label: 'Time left', value: budget.label, danger: budget.over });
    } else {
      // "Time left" only ever means estimate minus work time; the deadline clock gets its own row.
      if (['OPEN', 'IN_PROGRESS'].includes(ticket.status)) {
        detailCells.push({ key: 'left', label: 'Time left', value: <span className="font-normal text-[var(--text-secondary)]">No estimate</span> });
      }
      if (dueCountdownText(timing)) {
        detailCells.push({
          key: 'countdown', label: timing.isOverdue ? 'Overdue' : 'Due in',
          value: timing.isOverdue ? timing.countdownLabel : dueCountdownText(timing)!.replace(/^Due in /, ''),
          danger: timing.isOverdue,
        });
      }
    }
  }
  if (ticket.scheduleRecurring && ticket.scheduleRecurring !== 'none') {
    detailCells.push({ key: 'recur', label: 'Recurrence', value: RECURRENCE_LABELS[ticket.scheduleRecurring] ?? ticket.scheduleRecurring });
    if (ticket.scheduleEndDate) detailCells.push({ key: 'until', label: 'Until', value: new Date(ticket.scheduleEndDate).toLocaleDateString() });
  } else if (ticket.scheduledFor) {
    detailCells.push({ key: 'sched', label: 'Scheduled', value: new Date(ticket.scheduledFor).toLocaleString() });
  }
  if (ticket.scheduledNote) {
    detailCells.push({ key: 'note', label: 'Schedule note', value: <span className="font-normal italic">{ticket.scheduledNote}</span> });
  }
  if (ticket.scheduledStartAt) {
    // Planning metadata — the SCHEDULED start, never the actual start. Shown right
    // under "Started" (owner, 10 Dec 2026): the grid has two cells a row, so two places on.
    const startedAt = detailCells.findIndex((cell) => cell.key === 'started');
    detailCells.splice(startedAt >= 0 ? startedAt + 2 : detailCells.length, 0, {
      key: 'sstart', label: 'Scheduled start',
      value: `${shortStamp(ticket.scheduledStartAt)}${ticket.scheduledEndAt ? ` → ${new Date(ticket.scheduledEndAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`,
    });
  }
  if (ticket.executionDueAt && !ticket.submittedAt && !['DONE', 'CLOSED'].includes(ticket.status)) {
    detailCells.push({ key: 'exec', label: 'Exec deadline', value: shortStamp(ticket.executionDueAt) });
  }
  // The Progress line shows the submit date once Under review is reached.
  if (ticket.submittedAt && currentIdx < 2) {
    detailCells.push({ key: 'submitted', label: 'Submitted for review', value: shortStamp(ticket.submittedAt) });
  }
  if (ticket.reviewDueAt && ticket.status === 'REVIEW') {
    detailCells.push({ key: 'rdue', label: 'Review deadline', value: shortStamp(ticket.reviewDueAt) });
  }
  if (ticket.actualCompletedAt) {
    detailCells.push({ key: 'completed', label: 'Completed', value: shortStamp(ticket.actualCompletedAt) });
  }
  if (ticket.actualStartAt && ['DONE', 'CLOSED'].includes(ticket.status) && ticket.actualCompletedAt) {
    const totalMins = Math.max(0, Math.floor((new Date(ticket.actualCompletedAt).getTime() - new Date(ticket.actualStartAt).getTime()) / 60000));
    if (totalMins > 0) {
      const vs = ticket.estimatedMinutes
        ? totalMins <= ticket.estimatedMinutes
          ? `${ticket.estimatedMinutes - totalMins}m under estimate`
          : `${totalMins - ticket.estimatedMinutes}m over estimate`
        : null;
      detailCells.push({
        key: 'took', label: 'Took',
        value: <>{minutesText(totalMins)}{vs && <span className="block text-[12px] font-normal leading-4 text-[var(--text-secondary)]">{vs}</span>}</>,
      });
    }
  }
  if (ticket.actualStartAt && ticket.status === 'REVIEW' && ticket.submittedAt) {
    const totalMins = Math.max(0, Math.floor((new Date(ticket.submittedAt).getTime() - new Date(ticket.actualStartAt).getTime()) / 60000));
    if (totalMins > 0) detailCells.push({ key: 'execTime', label: 'Execution time', value: minutesText(totalMins) });
  }
  if (ticket.workBudget && ticket.status === 'IN_PROGRESS' && !ticket.actualCompletedAt) {
    // Productive assignee time in the current cycle (ledger): breaks, end-day,
    // overnight, blocked and switched-away time are excluded.
    const totalMins = budget ? budget.workedMinutes : Math.max(0, Math.floor((ticket.workBudget.workedSeconds ?? 0) / 60));
    const cycleEstimate = budget ? budget.estimatedMinutes : ticket.workBudget.estimatedMinutes;
    if (totalMins > 0) {
      detailCells.push({
        key: 'spent', label: 'Spent so far',
        value: (
          <>
            {minutesText(totalMins)}
            {cycleEstimate ? (
              <span className={cn('block text-[12px] font-normal leading-4', cycleEstimate && totalMins > cycleEstimate ? 'text-[var(--nm-red,#C25555)]' : 'text-[var(--text-secondary)]')}>
                {budget?.cycle === 'REWORK' ? 'Rework est' : 'Est'}: {cycleEstimate}m
              </span>
            ) : null}
          </>
        ),
      });
    }
  }
  if (ticket.updatedAt && ticket.updatedAt !== ticket.createdAt) {
    detailCells.push({ key: 'updated', label: 'Updated', value: formatRelativeTime(ticket.updatedAt) });
  }

  const REWORK_HINT = 'Rework returns the ticket to In Progress for the same assignee as a new cycle with its own estimate. The assignee\'s timer resumes when they are working. The same ticket ID is retained.';

  // ── Activity box (also handed to the asset ticket view) ───────────────────
  const tabIcon = (key: Tab) => {
    if (key === 'comments') return <MessageCircle size={16} strokeWidth={1.8} aria-hidden="true" />;
    if (key === 'reviews') return <Star size={16} strokeWidth={1.8} aria-hidden="true" />;
    if (key === 'history') return <History size={16} strokeWidth={1.8} aria-hidden="true" />;
    return <Paperclip size={16} strokeWidth={1.8} aria-hidden="true" />;
  };

  const activityBox = (
    <Box aria-labelledby="ticket-activity-title">
      <BoxTitle id="ticket-activity-title">Activity</BoxTitle>
      <div className="mt-4">
        <div role="tablist" aria-label="Activity" className="flex flex-wrap gap-x-1 border-b border-[var(--border-primary)]">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={activeTab === t.key}
              onClick={() => setActiveTab(t.key)}
              className={cn(
                '-mb-px inline-flex h-10 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-[14px] font-semibold transition-colors',
                activeTab === t.key
                  ? 'border-[var(--accent)] text-[var(--accent)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              {tabIcon(t.key)}
              {t.label}
              {typeof t.count === 'number' && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--surface-card)] px-1.5 text-[12px] font-bold text-[var(--accent)]">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Comments Tab */}
        {activeTab === 'comments' && (
          <div className="mt-3 flex flex-col gap-3">
            {ticket.comments?.map((c: any) => {
              const sentBack = c.content?.startsWith('[REJECTED]');
              return (
                <div key={c.id} className="flex items-start gap-2.5">
                  <Avatar name={c.author?.name} tone={sentBack ? 'danger' : 'accent'} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[14px] font-semibold text-[var(--text-primary)]">{c.author?.name}</span>
                      {sentBack && <TicketTag>Sent back</TicketTag>}
                      <span className="text-[12px] leading-4 text-[var(--text-secondary)]">{formatRelativeTime(c.createdAt)}</span>
                    </div>
                    <p className="m-0 mt-0.5 text-[14px] leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere]">{c.content}</p>
                  </div>
                </div>
              );
            })}
            {(!ticket.comments || ticket.comments.length === 0) && (
              <p className="m-0 py-2 text-[14px] text-[var(--text-secondary)]">No comments yet</p>
            )}
            {/* Add Comment */}
            <div className="flex items-center gap-2">
              <Avatar name={user?.name || 'U'} />
              <input
                type="text"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && submitComment()}
                placeholder="Add a comment..."
                aria-label="Add a comment"
                className={cn(INPUT, 'min-w-0 flex-1')}
              />
              <button
                type="button"
                onClick={submitComment}
                disabled={!comment.trim() || addComment.isPending}
                aria-label="Send comment"
                title="Send"
                className={cn(BTN_PRIMARY, 'h-10 w-10 flex-none px-0')}
              >
                <Send size={16} strokeWidth={1.8} />
              </button>
            </div>
          </div>
        )}

        {/* History Tab */}
        {activeTab === 'history' && (
          <div className="mt-3 flex flex-col gap-3">
            {isAsset && (assetHistory.isError
              ? <p role="alert" className="m-0 py-2 text-[14px] text-[var(--danger-text)]">The history could not load. <button type="button" className="font-semibold underline" onClick={() => assetHistory.refetch()}>Try again</button></p>
              : !assetHistory.data ? <p className="m-0 py-2 text-[14px] text-[var(--text-secondary)]">Loading...</p>
                : <AssetTicketHistory events={assetHistory.data} />)}
            {!history ? (isAsset ? null :
              <p className="m-0 py-2 text-[14px] text-[var(--text-secondary)]">Loading...</p>
            ) : shownHistory.length === 0 ? (isAsset ? null :
              <p className="m-0 py-2 text-[14px] text-[var(--text-secondary)]">No changes recorded yet</p>
            ) : shownHistory.map((h: any) => (
              <div key={h.id} className="flex items-start gap-2.5">
                <span aria-hidden="true" className="mt-1.5 h-2 w-2 flex-none rounded-full bg-[var(--accent)]" />
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {formatHistoryItem(h)}
                  <p className="m-0 mt-0.5 text-[12px] leading-4 text-[var(--text-secondary)]">{formatRelativeTime(h.changedAt)}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Reviews Tab */}
        {activeTab === 'reviews' && (
          <div className="mt-3 flex flex-col gap-3">
            {(!ticket.reviewCycles || ticket.reviewCycles.length === 0) ? (
              <p className="m-0 py-2 text-[14px] text-[var(--text-secondary)]">No review cycles yet</p>
            ) : ticket.reviewCycles.map((cycle: any) => (
              <div key={cycle.id} className="flex flex-col gap-2.5 rounded-[14px] border border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b className="text-[14px] text-[var(--text-primary)]">Review cycle {cycle.cycleNo}</b>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-semibold text-[var(--text-primary)]">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: DECISION_DOT[cycle.decision] ?? '#E6C35C' }} />
                    {reviewDecisionLabel(cycle.decision)}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1 text-[12px] leading-4 text-[var(--text-secondary)] sm:grid-cols-3">
                  <span>Started: {formatDate(cycle.reviewStartedAt)}</span>
                  {cycle.reviewEndedAt && <span>Ended: {formatDate(cycle.reviewEndedAt)}</span>}
                  {(cycle.decision === 'APPROVED' || cycle.decision === 'REWORK') && (
                    <span title="Time the reviewer actively spent on this review">Reviewer active: {formatHoursMinutes(cycle.reviewerWorkSeconds)}</span>
                  )}
                </div>
                {(cycle.decision === 'APPROVED' || cycle.feedback || cycle.ratingComment) && (
                  <div className="flex flex-col gap-2.5 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-3">
                    {cycle.decision === 'APPROVED' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <span><span className={LABEL_CAPS}>Efficiency</span><span className="mt-1 block"><StarsRead value={cycle.taskEfficiencyRating} /></span></span>
                        <span><span className={LABEL_CAPS}>Performance</span><span className="mt-1 block"><StarsRead value={cycle.employeePerformanceRating} /></span></span>
                        <span><span className={LABEL_CAPS}>Attitude</span><span className="mt-1 block"><StarsRead value={cycle.employeeAttitudeRating} /></span></span>
                      </div>
                    )}
                    {cycle.feedback && (
                      <div>
                        <span className={LABEL_CAPS}>Feedback</span>
                        <p className="m-0 mt-0.5 whitespace-pre-wrap text-[14px] leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere]">{cycle.feedback}</p>
                      </div>
                    )}
                    {cycle.ratingComment && (
                      <div>
                        <span className={LABEL_CAPS}>Approval comment</span>
                        <p className="m-0 mt-0.5 whitespace-pre-wrap text-[14px] leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere]">{cycle.ratingComment}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Attachments Tab — while in review, the current cycle's proof comes first */}
        {activeTab === 'attachments' && (
          <div className="mt-3 flex flex-col gap-4">
            {ticket.status === 'REVIEW' && (
              <section aria-labelledby="current-evidence-heading" className="flex flex-col gap-2">
                <h4 id="current-evidence-heading" className={cn(LABEL_CAPS, 'm-0')}>
                  Proof of completion{ticket.currentReviewCycle ? ` · review cycle ${ticket.currentReviewCycle.cycleNo}` : ''}
                </h4>
                {grouped.currentProof.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {grouped.currentProof.map((att: any, i: number) => (
                      <AttachmentCard key={att.id} att={att} ticketId={ticket.id} onDelete={attachmentDelete} highlight={i === 0} inlinePreview={i === 0} />
                    ))}
                  </div>
                ) : (
                  <p className="m-0 text-[14px] text-[var(--text-secondary)]">{NO_CURRENT_PROOF_MESSAGE}</p>
                )}
                {grouped.currentFeedback.length > 0 && (
                  <div className="flex flex-col gap-2 pt-1">
                    <p className={cn(LABEL_CAPS, 'm-0')}>Review feedback</p>
                    <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
                      {grouped.currentFeedback.map((att: any) => (
                        <AttachmentCard key={att.id} att={att} ticketId={ticket.id} onDelete={attachmentDelete} />
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            <div
              role="button"
              tabIndex={0}
              className="flex cursor-pointer flex-col items-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-6 text-center text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)]"
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files[0];
                if (!file) return;
                if (file.size > 5 * 1024 * 1024) { toast.error('File must be under 5 MB'); return; }
                uploadMutation.mutate(file);
              }}
            >
              <Upload size={20} strokeWidth={1.8} aria-hidden="true" />
              <b className="text-[14px] text-[var(--text-primary)]">
                {uploadMutation.isPending ? 'Uploading...' : 'Drop files or click to upload'}
              </b>
              <span className="text-[12px] leading-4">
                Max 5 MB · Images, PDFs, docs
                {uploadPurposeFor(ticket, user?.id) === 'REVIEW_FEEDBACK' ? ' · saved as review feedback for this cycle' : ''}
              </span>
              <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileChange} />
            </div>

            {grouped.pendingProof.length > 0 && (
              <section className="flex flex-col gap-2">
                <h4 className={cn(LABEL_CAPS, 'm-0')}>Proof for the next submission</h4>
                <p className="m-0 text-[12px] leading-4 text-[var(--text-secondary)]">Attached to the review and locked when this ticket is submitted for review.</p>
                <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
                  {grouped.pendingProof.map((att: any) => (
                    <AttachmentCard key={att.id} att={att} ticketId={ticket.id} onDelete={attachmentDelete} />
                  ))}
                </div>
              </section>
            )}

            {grouped.other.length > 0 && (
              <section className="flex flex-col gap-2">
                {ticket.status === 'REVIEW' && <h4 className={cn(LABEL_CAPS, 'm-0')}>Other files</h4>}
                <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
                  {grouped.other.map((att: any) => (
                    <AttachmentCard key={att.id} att={att} ticketId={ticket.id} onDelete={attachmentDelete} />
                  ))}
                </div>
              </section>
            )}

            {grouped.previous.length > 0 && (
              <section aria-labelledby="previous-evidence-heading" className="flex flex-col gap-3">
                <h4 id="previous-evidence-heading" className={cn(LABEL_CAPS, 'm-0')}>Previous evidence</h4>
                {grouped.previous.map((group) => (
                  <div key={group.cycleNo ?? 'legacy'} className="flex flex-col gap-2">
                    <p className="m-0 text-[12px] font-semibold leading-4 text-[var(--text-secondary)]">
                      {group.cycleNo ? `Review cycle ${group.cycleNo}` : 'Earlier proof (review cycle not recorded)'}
                    </p>
                    <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
                      {group.items.map((att: any) => (
                        <AttachmentCard key={att.id} att={att} ticketId={ticket.id} onDelete={attachmentDelete} />
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {!(ticket.attachments?.length > 0) && (
              <p className="m-0 text-center text-[14px] text-[var(--text-secondary)]">No attachments yet</p>
            )}
          </div>
        )}
      </div>
    </Box>
  );

  const titleText = (
    <h1 className="m-0 min-w-0 text-[28px] font-bold leading-9 text-[var(--text-primary)] [overflow-wrap:anywhere]">{ticket.title}</h1>
  );

  return (
    <div className="apex-tickets apex-green-section w-full min-w-0 space-y-6">
      {/* In-app confirm pop-up (delete, close, unassign, remove, delete attachment) */}
      {dialog}

      {/* Review-start gate: Start Review, View Only or Go Back. Opening the page started nothing. */}
      {showReviewGate && (
        <ReviewStartGate
          prompt={reviewStartPrompt(ticket, activeTimer)}
          starting={startReviewMutation.isPending}
          onStart={() => startReviewMutation.mutate()}
          onViewOnly={() => setViewOnly(true)}
          onGoBack={handleBack}
        />
      )}

      {/* Submit for review (proof upload) */}
      {showPocModal && (
        <PocUploadModal
          ticketId={ticket.id}
          onUploadAndSubmit={handlePocUploadAndSubmit}
          onSkip={handlePocSkip}
          onClose={() => setShowPocModal(false)}
          isUploading={pocUploading}
        />
      )}

      {/* Edit ticket */}
      {editing && (
        <Popup
          title="Edit ticket"
          icon={<Edit2 size={20} strokeWidth={1.8} />}
          onClose={() => setEditing(false)}
          maxWidth={520}
          footer={(
            <>
              <button type="button" onClick={() => setEditing(false)} className={cn(BTN_OUTLINE, BTN_MD)}>Cancel</button>
              <button
                type="button"
                onClick={() => editMutation.mutate(buildTicketEditPayload(editForm))}
                disabled={editMutation.isPending || !editForm.title?.trim()}
                className={cn(BTN_PRIMARY, BTN_MD)}
              >
                {editMutation.isPending ? 'Saving…' : 'Save changes'}
              </button>
            </>
          )}
        >
          <label className="block">
            <span className={FIELD_LABEL}>Title</span>
            <input
              type="text"
              value={editForm.title}
              onChange={(e) => setEditForm((f: any) => ({ ...f, title: e.target.value }))}
              className={INPUT}
            />
          </label>
          <label className="block">
            <span className={FIELD_LABEL}>Description</span>
            <textarea
              value={editForm.description}
              onChange={(e) => setEditForm((f: any) => ({ ...f, description: e.target.value }))}
              className={TEXTAREA}
              rows={3}
            />
          </label>
          {/* Type (Task / Query / Help) is fixed at creation; it decides the workflow. */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block min-w-0">
              <span className={FIELD_LABEL}>Priority</span>
              <Select value={editForm.priority} onChange={(e) => setEditForm((f: any) => ({ ...f, priority: e.target.value }))} className="w-full" triggerClassName="apex-select w-full !h-10 !rounded-[12px] !text-[14px]">
                {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => <option key={p} value={p}>{p.charAt(0) + p.slice(1).toLowerCase()}</option>)}
              </Select>
            </label>
            <label className="block min-w-0">
              <span className={FIELD_LABEL}>Due date</span>
              <input type="date" value={editForm.dueDate} onChange={(e) => setEditForm((f: any) => ({ ...f, dueDate: e.target.value }))} className={INPUT} />
            </label>
            <label className="block min-w-0">
              <span className={FIELD_LABEL}>Estimate (min)</span>
              <input type="number" min="1" step="1" value={editForm.estimatedMinutes} onChange={(e) => setEditForm((f: any) => ({ ...f, estimatedMinutes: e.target.value }))} className={INPUT} placeholder="e.g. 60 for 1 hour" />
            </label>
          </div>
        </Popup>
      )}

      {/* Block ticket */}
      {showBlockModal && (
        <Popup
          title="Block ticket"
          icon={<Ban size={20} strokeWidth={1.8} />}
          onClose={() => { setShowBlockModal(false); setBlockReason(''); }}
          maxWidth={460}
          footer={(
            <>
              <button type="button" onClick={() => { setShowBlockModal(false); setBlockReason(''); }} className={cn(BTN_OUTLINE, BTN_MD)}>Cancel</button>
              <button
                type="button"
                onClick={() => blockMutation.mutate()}
                disabled={blockMutation.isPending || blockReason.trim().length < 3}
                className={cn(BTN_PRIMARY, BTN_MD)}
              >
                {blockMutation.isPending ? <><Loader2 size={16} className="animate-spin" /> Blocking…</> : <><Ban size={16} strokeWidth={1.8} /> Block ticket</>}
              </button>
            </>
          )}
        >
          <label className="block">
            <span className={FIELD_LABEL}>What is blocking it? *</span>
            <textarea
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              className={TEXTAREA}
              rows={3}
              placeholder="e.g. Waiting on vendor approval"
              autoFocus
            />
            <span className="mt-1 block text-[12px] leading-4 text-[var(--text-secondary)]">Minimum 3 characters.</span>
          </label>
        </Popup>
      )}

      {/* Title row: title, ID (copy), type, priority; Block / Edit / Delete at the right end */}
      {isAsset ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {titleText}
          <span className="flex flex-wrap items-center gap-2">
            <CopyableId ticketId={ticket.ticketId} />
            <TicketTag>
              {assetTicket?.kind === 'SUPPLY' ? 'Request to HR · Office supplies' : assetTicket?.kind ? `Asset request · ${ASSET_KIND_LABEL[assetTicket.kind] ?? assetTicket.kindLabel}` : ticketTypeLabel(ticket.type)}
            </TicketTag>
            <TicketPriority priority={ticket.priority} />
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            {titleText}
            <span className="flex flex-wrap items-center gap-2">
              <CopyableId ticketId={ticket.ticketId} />
              <TicketTag>{ticketTypeLabel(ticket.type)}</TicketTag>
              <TicketPriority priority={ticket.priority} />
              {ticket.reworkLabel && <TicketTag>{ticket.reworkLabel}</TicketTag>}
            </span>
          </div>
          {((canToggleBlock && !ticket.isBlocked && !isDone) || canEdit || canDelete) && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {canToggleBlock && !ticket.isBlocked && !isDone && (
                <button type="button" onClick={() => { setBlockReason(''); setShowBlockModal(true); }} className={cn(BTN_OUTLINE, BTN_SM)} title="Block ticket">
                  <Ban size={16} strokeWidth={1.8} /> Block
                </button>
              )}
              {canEdit && (
                <button type="button" onClick={openEdit} className={cn(BTN_OUTLINE, BTN_SM)} title="Edit ticket">
                  <Edit2 size={16} strokeWidth={1.8} /> Edit
                </button>
              )}
              {canDelete && (
                <button type="button" onClick={handleDeleteTicket} disabled={deleteTicket.isPending} className={cn(BTN_DANGER, BTN_SM)} title="Delete ticket">
                  <Trash2 size={16} strokeWidth={1.8} /> Delete
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {isAsset ? (
        /* Asset request (Help tickets to HR): the asset view draws the whole body and places Activity. */
        <AssetTicketView ticket={ticket} data={assetTicket!} activity={activityBox} />
      ) : (<>
        {/* Blocked */}
        {ticket.isBlocked && (
          <Banner
            tone="danger"
            icon={<Ban size={16} strokeWidth={1.8} />}
            action={canToggleBlock ? (
              <button type="button" onClick={() => unblockMutation.mutate()} disabled={unblockMutation.isPending} className={cn(BTN_OUTLINE, BTN_SM)}>
                {unblockMutation.isPending ? <><Loader2 size={16} className="animate-spin" /> Unblocking…</> : 'Unblock'}
              </button>
            ) : undefined}
          >
            <b>Blocked</b>
            {ticket.blockedReason && <> · <span className="whitespace-pre-wrap">{ticket.blockedReason}</span></>}
            {(ticket.blockedById || ticket.blockedAt) && (
              <span className="block text-[12px] leading-4">
                {ticket.blockedById && <>Blocked by {resolveUserName(ticket.blockedById)}</>}
                {ticket.blockedById && ticket.blockedAt && ' · '}
                {ticket.blockedAt && <>{formatDate(ticket.blockedAt)}</>}
              </span>
            )}
          </Banner>
        )}

        {/* Self-assigned worker awaiting hierarchy review — cannot self-approve */}
        {isSelfWorkerAwaitingReview && (
          <Banner tone="warning" icon={<ClipboardCheck size={16} strokeWidth={1.8} />}>
            <b className="font-semibold">This ticket requires approval from your reporting hierarchy.</b>
            <span className="block text-[12px] leading-4">
              You have submitted this self-assigned work for review. You cannot approve, reject, or rate your own ticket — your Team Lead, Manager, or Admin will review it.
            </span>
          </Banner>
        )}

        {/* Pending approval: the named approver decides; everyone else sees one line */}
        {ticket.status === 'PENDING_APPROVAL' && (
          ticket.approverId === user?.id ? (
            <Box aria-labelledby="pending-approval-title">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <BoxTitle id="pending-approval-title">{rejectMode ? 'Reject task' : 'Pending approval'}</BoxTitle>
                {!rejectMode && <TicketStatus status="PENDING_APPROVAL" />}
              </div>
              {rejectMode ? (
                <div className="mt-4 flex flex-col gap-3.5">
                  <label className="block">
                    <span className={FIELD_LABEL}>Reason *</span>
                    <input
                      type="text"
                      value={rejectComment}
                      onChange={(e) => setRejectComment(e.target.value)}
                      placeholder="Reason for rejection..."
                      className={INPUT}
                    />
                  </label>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => { setRejectMode(false); setRejectComment(''); }} className={cn(BTN_OUTLINE, BTN_SM)}>Cancel</button>
                    <button
                      type="button"
                      onClick={() => rejectCreationMutation.mutate()}
                      disabled={!rejectComment.trim() || rejectCreationMutation.isPending}
                      className={cn(BTN_DANGER, BTN_SM)}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-4 flex flex-col gap-3">
                  <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)]">This task requires approval before it can become active.</p>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => setRejectMode(true)} className={cn(BTN_DANGER, BTN_SM)}>Reject</button>
                    <button
                      type="button"
                      onClick={() => approveCreationMutation.mutate()}
                      disabled={approveCreationMutation.isPending}
                      className={cn(BTN_PRIMARY, BTN_SM)}
                    >
                      <Check size={16} strokeWidth={1.8} /> Approve
                    </button>
                  </div>
                </div>
              )}
            </Box>
          ) : (
            <Banner tone="warning" icon={<Clock size={16} strokeWidth={1.8} />}>
              This task requires approval before it can become active. Waiting for <b>{resolveUserName(ticket.approverId)}</b> to approve.
            </Banner>
          )
        )}

        {/* Waiting for review — only the ticket's own assignee, only while in REVIEW */}
        {review.canWithdraw && (
          <Box className="flex flex-wrap items-center justify-between gap-3 !py-3.5">
            <span className="min-w-0">
              <b className="block text-[14px] text-[var(--text-primary)]">Waiting for review</b>
              {ticket.submittedAt && (
                <span className="block text-[12px] leading-4 text-[var(--text-secondary)]">Submitted {formatRelativeTime(ticket.submittedAt)}</span>
              )}
            </span>
            <button
              type="button"
              onClick={() => withdrawMutation.mutate()}
              disabled={reviewActionPending}
              aria-busy={withdrawMutation.isPending}
              title="Withdraw it to keep working; this is not counted as rework."
              className={cn(BTN_OUTLINE, BTN_SM)}
            >
              {withdrawMutation.isPending ? 'Withdrawing…' : 'Withdraw submission'}
            </button>
          </Box>
        )}

        {/* Review (reviewer) */}
        {canApprove && (
          <Box aria-labelledby="review-box-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <BoxTitle id="review-box-title">{rejectMode ? 'Review · send back' : 'Review'}</BoxTitle>
              {/* Reviewer active-work clock: explicit start/pause, shown running only from the ledger */}
              <div role="group" aria-label="Review timer">
                {review.canPauseReview ? (
                  <button
                    type="button"
                    onClick={() => pauseReviewMutation.mutate()}
                    disabled={reviewActionPending}
                    aria-busy={pauseReviewMutation.isPending}
                    className={cn(BTN_OUTLINE, BTN_SM)}
                  >
                    <Pause size={16} strokeWidth={1.8} /> {pauseReviewMutation.isPending ? 'Pausing…' : 'Pause review'}
                  </button>
                ) : (
                  <button
                    type="button"
                    // Where a started review is required, reopen the prompt so the
                    // reviewer sees which ticket the start will pause.
                    onClick={() => (review.needsReviewStart ? setViewOnly(false) : startReviewMutation.mutate())}
                    disabled={!review.canStartReview || reviewActionPending}
                    title={review.disabledReason ?? undefined}
                    aria-busy={startReviewMutation.isPending}
                    className={cn(BTN_PRIMARY, BTN_SM)}
                  >
                    <Play size={16} strokeWidth={1.8} /> {startReviewMutation.isPending ? 'Starting…' : 'Start review'}
                  </button>
                )}
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-3.5">
              <p className="m-0 text-[12px] leading-4 text-[var(--text-secondary)]" aria-live="polite">
                {review.reviewRunningForViewer ? 'Your review timer is running.' : 'Your review timer is paused.'}
                {' '}{isSelfAssigned ? 'This self-assigned ticket is awaiting your review — approve (comment only) or send back.' : 'This ticket is awaiting review — approve or send back.'}
              </p>
              {review.decisionBlockedReason && (
                <p className="m-0 text-[14px] leading-5 text-[var(--text-primary)]" role="note">
                  {viewOnly ? 'View Only. ' : ''}{review.decisionBlockedReason}
                </p>
              )}
              {rejectMode ? (
                <>
                  <label className="block">
                    <span className={FIELD_LABEL}>Reason *</span>
                    <textarea
                      value={rejectComment}
                      onChange={(e) => setRejectComment(e.target.value)}
                      placeholder="Reason for rejection..."
                      className={TEXTAREA}
                      rows={3}
                    />
                  </label>
                  <label className="block">
                    <span className={FIELD_LABEL}>Rework estimate (hours)</span>
                    <input
                      type="number"
                      min={0.25}
                      step={0.25}
                      value={reworkEstimateHours}
                      onChange={(e) => setReworkEstimateHours(e.target.value)}
                      placeholder="Optional"
                      className={INPUT}
                    />
                  </label>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => { setRejectMode(false); setRejectComment(''); setReworkEstimateHours(''); }}
                      className={cn(BTN_OUTLINE, BTN_SM)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => rejectMutation.mutate()}
                      disabled={!rejectComment.trim() || reviewActionPending || !review.canDecide}
                      title={REWORK_HINT}
                      className={cn(BTN_DANGER, BTN_SM)}
                    >
                      Send back
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {ratingsAllowed ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="min-w-0 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-3">
                        <span className={LABEL_CAPS}>Task efficiency</span>
                        <div className="mt-1.5"><StarsPick value={taskEfficiencyRating} onChange={setTaskEfficiencyRating} label="Task efficiency" /></div>
                      </div>
                      <div className="min-w-0 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-3">
                        <span className={LABEL_CAPS}>Employee performance</span>
                        <div className="mt-1.5"><StarsPick value={employeePerformanceRating} onChange={setEmployeePerformanceRating} label="Employee performance" /></div>
                      </div>
                      <div className="min-w-0 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-3">
                        <span className={LABEL_CAPS}>Employee attitude</span>
                        <div className="mt-1.5"><StarsPick value={employeeAttitudeRating} onChange={setEmployeeAttitudeRating} label="Employee attitude" /></div>
                      </div>
                    </div>
                  ) : (
                    <p className="m-0 text-[12px] leading-4 text-[var(--text-secondary)]">
                      Self-assigned work is approved comment-only — no ratings are recorded.
                    </p>
                  )}
                  <label className="block">
                    <span className={FIELD_LABEL}>Approval comment (optional)</span>
                    <input
                      type="text"
                      value={ratingComment}
                      onChange={(e) => setRatingComment(e.target.value)}
                      placeholder="Optional comment on approval..."
                      className={INPUT}
                    />
                  </label>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setRejectMode(true)}
                      disabled={reviewActionPending || !review.canDecide}
                      title={review.decisionBlockedReason ?? REWORK_HINT}
                      className={cn(BTN_DANGER, BTN_SM)}
                    >
                      Send back for rework
                    </button>
                    <button
                      type="button"
                      onClick={() => approveMutation.mutate()}
                      title={review.decisionBlockedReason ?? undefined}
                      disabled={reviewActionPending || !review.canDecide || (ratingsAllowed && (!taskEfficiencyRating || !employeePerformanceRating || !employeeAttitudeRating))}
                      className={cn(BTN_PRIMARY, BTN_SM)}
                    >
                      <Check size={16} strokeWidth={1.8} /> {isSelfAssigned ? 'Approve & complete' : 'Approve task'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </Box>
        )}

        {/* Two columns: left flexible (Description + Progress, Activity), right Details. Stack under 1280px. */}
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(360px,1fr)]">
          <div className="grid min-w-0 gap-4">
            {(hasDescriptionPart || showProgress) && (
              <Box aria-labelledby={hasDescriptionPart ? 'ticket-description-title' : 'ticket-progress-title'}>
                {hasDescriptionPart && (
                  <>
                    <BoxTitle id="ticket-description-title">Description</BoxTitle>
                    <div className="mt-4 flex flex-col gap-3.5">
                      {ticket.description && (
                        <p className="m-0 whitespace-pre-wrap text-[14px] leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere]"><LinkifiedText text={ticket.description} /></p>
                      )}
                      {ticket.taskType && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[12px] leading-4 text-[var(--text-secondary)]">Task type</span>
                          <TicketTag>{ticket.taskType.name}</TicketTag>
                          {ticket.taskSubtype ? (
                            <TicketTag>{ticket.taskSubtype.name}</TicketTag>
                          ) : (ticket as any).customSubtypeText ? (
                            <TicketTag title="Custom">{(ticket as any).customSubtypeText} (custom)</TicketTag>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </>
                )}
                {hasDescriptionPart && showProgress && <div className="my-5 border-t border-[var(--border-primary)]" />}
                {showProgress && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <BoxTitle id="ticket-progress-title">Progress</BoxTitle>
                      <span className="flex flex-wrap items-center gap-2">
                        {meeting ? null : isClosed ? (
                          <TicketStatus status="CLOSED" />
                        ) : ticket.viewerCanClose && (
                          <button type="button" onClick={handleCloseTicket} disabled={statusBusy} className={cn(BTN_TEXT, BTN_SM, '!px-1')}>
                            <Ban size={16} strokeWidth={1.8} /> Close ticket
                          </button>
                        )}
                        {canSubmitForReview && (
                          <button type="button" onClick={() => handleStatusClick('REVIEW')} disabled={statusBusy} className={cn(BTN_PRIMARY, BTN_SM)}>
                            <ArrowDown size={16} strokeWidth={1.8} /> Submit for review
                          </button>
                        )}
                      </span>
                    </div>
                    <div className="mt-4">
                      <ProgressStepper steps={meetingSteps ?? stepViews} />
                    </div>
                    {meeting?.notes && (
                      <div className="mt-4 rounded-[14px] bg-[var(--bg-primary)] px-3 py-2">
                        <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Meeting notes</p>
                        <p className="mt-1 whitespace-pre-wrap text-[14px] leading-6 text-[var(--text-primary)]">{meeting.notes}</p>
                      </div>
                    )}
                  </>
                )}
              </Box>
            )}
            {activityBox}
          </div>

          <Box aria-labelledby="ticket-details-title">
            <BoxTitle id="ticket-details-title">Details</BoxTitle>
            <div className="mt-4">
              <DetailsGrid cells={detailCells} />
            </div>
          </Box>
        </div>
      </>)}
    </div>
  );
}
