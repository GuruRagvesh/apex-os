'use client';

/**
 * The policy lifecycle, as HR operates it.
 *
 * EVERY CONTROL HERE IS RENDERED FROM `actions`, which the server computed.
 * There is no `role === 'ADMIN'` in this file and no comparison of a creator id
 * against the viewer. That rule already exists in PolicyVersionService, and a
 * second copy in the browser is the one nobody tests against the real
 * lifecycle -- so it offers a button the server refuses, or hides one it would
 * have allowed.
 *
 * A BLOCKED ACTION IS EXPLAINED, NEVER DISABLED. A greyed-out Activate reads as
 * a permission problem the reader might solve; usually the truth is that
 * somebody else has to do it. The sentence replaces the button.
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  activatePolicyDraft,
  approvePolicyDraft,
  createPolicyDraft,
  getCurrentPolicy,
  getPolicyVersions,
  settingsKeys,
  updatePolicyDraft,
  type CurrentPolicyResponse,
} from './settings-api';
import {
  actionsOf,
  describePolicyError,
  isStaleError,
  lifecycleControls,
} from './policy-presentation';
import { ArrivalLadder, PenaltyRows } from './SettingsSections';

const STALE_MESSAGE = 'Settings have changed. Refresh this page and try again.';

export function PolicyLifecycle({ viewerId }: { viewerId: string | null }) {
  const queryClient = useQueryClient();
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draftPatch, setDraftPatch] = useState<Record<string, any> | null>(null);

  // Identity first. A distinct cache key stops one viewer's capabilities being
  // served to another; waiting for the id stops the previous viewer's controls
  // being rendered during the switch.
  const identityResolved = Boolean(viewerId);

  const current = useQuery({
    queryKey: settingsKeys.currentPolicy(viewerId),
    queryFn: () => getCurrentPolicy(),
    enabled: identityResolved,
    retry: false,
  });

  const versions = useQuery({
    queryKey: settingsKeys.policyVersions(viewerId),
    queryFn: getPolicyVersions,
    enabled: identityResolved,
    retry: false,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: settingsKeys.currentPolicy(viewerId) });
    queryClient.invalidateQueries({ queryKey: settingsKeys.policyVersions(viewerId) });
  };

  /**
   * One failure path for every mutation.
   *
   * A rejected save NEVER shows a success notice. The fail-closed API refuses a
   * misspelt field rather than dropping it, and the whole point of that is lost
   * if the screen then says "Saved".
   */
  const onError = (err: any) => {
    setNotice(null);
    setFailure(isStaleError(err) ? STALE_MESSAGE : describePolicyError(err));
  };

  const onDone = (message: string) => {
    setFailure(null);
    setNotice(message);
    refresh();
  };

  const createDraft = useMutation({
    mutationFn: (input: { fromVersionId: string; effectiveFrom: string; reason?: string }) =>
      createPolicyDraft(input),
    onSuccess: () => {
      setDraftPatch({});
      onDone('Draft created. Edit it, then send it for approval.');
    },
    onError,
  });

  const saveDraft = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, any> }) =>
      updatePolicyDraft(id, patch),
    onSuccess: () => onDone('Draft saved.'),
    onError,
  });

  const approve = useMutation({
    mutationFn: (id: string) => approvePolicyDraft(id),
    onSuccess: () => onDone('Approved.'),
    onError,
  });

  const activate = useMutation({
    mutationFn: (id: string) => activatePolicyDraft(id),
    onSuccess: () => onDone('This policy is now in effect.'),
    onError,
  });

  const busy =
    createDraft.isPending || saveDraft.isPending || approve.isPending || activate.isPending;

  // ── States ────────────────────────────────────────────────────────────────

  if (!identityResolved || current.isLoading) {
    return <p className="apex-text-muted text-sm">Loading the current policy…</p>;
  }

  if (current.isError) {
    // No fabricated defaults. A policy we could not read is reported as such.
    return (
      <div role="alert" className="rounded-lg bg-amber-50 p-3 dark:bg-amber-900/20">
        <p className="text-xs text-amber-800 dark:text-amber-300">
          {describePolicyError(current.error as any)}
        </p>
      </div>
    );
  }

  const data = current.data as CurrentPolicyResponse | undefined;
  const policy = data?.policy ?? null;
  const actions = actionsOf(data);
  const status = String((policy as any)?.status ?? 'UNKNOWN');
  const controls = lifecycleControls(actions, status);
  const policyId = String((policy as any)?.id ?? '');

  const draft = (versions.data ?? []).find((v: any) => v.status === 'DRAFT');

  return (
    <div className="space-y-4">
      {failure && (
        <div role="alert" className="rounded-lg bg-rose-50 p-3 dark:bg-rose-900/20">
          <p className="text-xs text-rose-800 dark:text-rose-300">{failure}</p>
        </div>
      )}
      {notice && !failure && (
        <div className="rounded-lg bg-emerald-50 p-3 dark:bg-emerald-900/20">
          <p className="text-xs text-emerald-800 dark:text-emerald-300">{notice}</p>
        </div>
      )}

      {/* ── Current version ─────────────────────────────────────────────── */}
      <div className="apex-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="apex-text text-base font-semibold">
              {(policy as any)?.name ?? 'Attendance policy'}
            </h2>
            <p className="apex-text-muted mt-0.5 text-xs">
              Version {(policy as any)?.version ?? '—'} · {status.toLowerCase()}
              {(policy as any)?.effectiveFrom
                ? ` · in effect from ${String((policy as any).effectiveFrom).slice(0, 10)}`
                : ''}
            </p>
          </div>

          {/* A control appears only where the server said it may. */}
          {actions.canEdit && !draftPatch && (
            <button
              type="button"
              className="apex-btn apex-btn-secondary text-sm"
              disabled={busy}
              onClick={() => setDraftPatch({})}
            >
              Edit draft
            </button>
          )}
          {!actions.canEdit && !draft && (
            <NewVersionButton
              disabled={busy}
              onCreate={(effectiveFrom, reason) =>
                createDraft.mutate({ fromVersionId: policyId, effectiveFrom, reason })
              }
            />
          )}
        </div>

        {/* The explanation REPLACES the activate button rather than sitting
            beside a disabled one. */}
        {controls.statusNote && (
          <p className="apex-text-muted mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/50">
            {controls.statusNote}
          </p>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          {controls.showApprove && draft && (
            <button
              type="button"
              className="apex-btn apex-btn-secondary text-sm"
              disabled={busy}
              onClick={() => approve.mutate(String((draft as any).id))}
            >
              Approve
            </button>
          )}
          {controls.showActivate && (
            <button
              type="button"
              className="apex-btn apex-btn-primary text-sm"
              disabled={busy}
              onClick={() => activate.mutate(policyId)}
            >
              Activate
            </button>
          )}
          {draftPatch && draft && (
            <button
              type="button"
              className="apex-btn apex-btn-primary text-sm"
              disabled={busy}
              onClick={() =>
                saveDraft.mutate({ id: String((draft as any).id), patch: draftPatch })
              }
            >
              Save draft
            </button>
          )}
        </div>
      </div>

      {/* ── The rules this version states ───────────────────────────────── */}
      <section className="space-y-2">
        <h3 className="apex-text text-sm font-semibold">Arrival</h3>
        <ArrivalLadder policy={policy as any} />
      </section>

      <section className="space-y-2">
        <h3 className="apex-text text-sm font-semibold">Consequences</h3>
        <PenaltyRows policy={policy} />
        {(data?.stacking ?? []).map((s) => (
          <p key={s.situation} className="apex-text-muted text-xs">
            <span className="apex-text font-medium">{s.situation}:</span> {s.outcome}
          </p>
        ))}
      </section>
    </div>
  );
}

/**
 * Creating a version needs an effective date, and the server will not invent
 * one. Asking for it here keeps the refusal out of the user's way.
 */
function NewVersionButton({
  disabled,
  onCreate,
}: {
  disabled: boolean;
  onCreate: (effectiveFrom: string, reason: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [reason, setReason] = useState('');

  if (!open) {
    return (
      <button
        type="button"
        className="apex-btn apex-btn-primary text-sm"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        Create new version
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col text-xs">
        <span className="apex-text-muted mb-1">In effect from</span>
        <input
          type="date"
          className="apex-input text-sm"
          value={effectiveFrom}
          onChange={(e) => setEffectiveFrom(e.target.value)}
        />
      </label>
      <label className="flex flex-col text-xs">
        <span className="apex-text-muted mb-1">Reason</span>
        <input
          type="text"
          className="apex-input text-sm"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="apex-btn apex-btn-primary text-sm"
        disabled={disabled || !effectiveFrom}
        onClick={() => onCreate(effectiveFrom, reason)}
      >
        Create
      </button>
      <button
        type="button"
        className="apex-btn apex-btn-secondary text-sm"
        onClick={() => setOpen(false)}
      >
        Cancel
      </button>
    </div>
  );
}
