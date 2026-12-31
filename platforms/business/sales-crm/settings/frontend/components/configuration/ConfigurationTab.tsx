"use client";

import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton } from "@apex/sales-crm-shared";
import { salesCrmSettingsApi, type SalesCrmConfiguration, type SalesCrmEditableConfig, type SalesCrmVersionEntry } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";
import { RULE_KINDS, SLA_FIELDS, changedKeys, cloneConfig, splitList } from "../../lib/config-fields";
import { SETTINGS_ACTIONS, formatWhen, isStale, newIdempotencyKey, settingsFailure, type SettingsFailure } from "../../lib/settings-ui";
import ReasonDialog from "../common/ReasonDialog";
import SavedNotice from "../common/SavedNotice";
import StaleEditDialog from "../common/StaleEditDialog";
import VersionHistoryDialog from "../common/VersionHistoryDialog";
import RuleListEditor from "./RuleListEditor";

const READ_ONLY_LABELS: Record<string, string> = {
  lead_statuses: "Lead stages",
  pipeline_stages: "Pipeline stages",
  requirement_statuses: "Requirement statuses",
  deal_statuses: "Deal stages",
  payment_statuses: "Payment statuses",
  service_lines: "Service lines",
};

/**
 * CRM configuration on the server (WP-18 R20). The editable keys are reference settings nothing enforces yet (D4); the
 * vocabularies are owned by Apex workflows and only shown. Saving sends the changed keys with the version that was read
 * and a reason; a stale save opens the stale dialog and overwrites nothing.
 */
export default function ConfigurationTab({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const key = ["sales-crm", "settings", userId, "configuration"] as const;
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => salesCrmSettingsApi.configuration(signal), retry: false, refetchOnWindowFocus: false });
  const [draft, setDraft] = useState<SalesCrmEditableConfig | null>(null);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<SettingsFailure | null>(null);
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<SalesCrmVersionEntry | null>(null);

  const data = query.data ?? null;
  // A fresh server copy replaces the draft only when the version moved (after a save, restore or reload).
  if (data && baseVersion !== data.version) {
    setBaseVersion(data.version);
    setDraft(cloneConfig(data.editable));
  }
  const changed = data && draft ? changedKeys(data.editable, draft) : [];

  const accept = (next: SalesCrmConfiguration, message: string) => {
    qc.setQueryData(key, next);
    setFailure(null);
    setNotice(message);
  };
  const save = useMutation({
    mutationFn: (reason: string) => salesCrmSettingsApi.saveConfiguration({ expectedVersion: data!.version, reason, config: Object.fromEntries(changed.map((k) => [k, draft![k]])) }),
    onSuccess: (next) => { setConfirming(false); accept(next, next.version === data?.version ? "Nothing changed, so no new version was saved." : `Saved as version ${next.version}.`); },
    onError: (error) => { setConfirming(false); setFailure(settingsFailure(error)); },
  });
  const restore = useMutation({
    mutationFn: ({ version, reason }: { version: number; reason: string }) => salesCrmSettingsApi.restoreConfiguration(version, { expectedVersion: data!.version, reason }, newIdempotencyKey("restore")),
    onSuccess: (next, variables) => {
      setRestoreTarget(null);
      setHistoryOpen(false);
      const dropped = next.droppedKeys?.length ? ` These old keys are now managed by Apex and were not restored: ${next.droppedKeys.join(", ")}.` : "";
      accept(next, `Version ${variables.version} restored as version ${next.version}.${dropped}`);
      void qc.invalidateQueries({ queryKey: [...key, "versions"] });
    },
    onError: (error) => { setRestoreTarget(null); setFailure(settingsFailure(error)); },
  });

  if (query.isPending) return <LoadingSkeleton rows={6} label="Loading CRM configuration" />;
  if (query.isError) {
    const f = settingsFailure(query.error);
    return f.kind === "forbidden" ? <ForbiddenPanel message={f.message} /> : <ErrorPanel title="Configuration could not be loaded" message={f.message} onRetry={() => void query.refetch()} />;
  }
  if (!data || !draft) return null;

  const set = <K extends keyof SalesCrmEditableConfig>(name: K, value: SalesCrmEditableConfig[K]) => { setNotice(""); setDraft({ ...draft, [name]: value }); };
  const reload = () => { setFailure(null); setBaseVersion(null); void query.refetch(); };
  const busy = save.isPending || restore.isPending;

  return (
    <section className={ui["ui-card"]} aria-labelledby="wp18-config-title">
      <header className={styles["wp18-tab-header"]}>
        <div>
          <h2 id="wp18-config-title" className={ui["ui-card-title"]}>CRM configuration</h2>
          <p className={ui["ui-card-subtitle"]}>
            {data.version === 0 ? "Using the defaults; nothing has been saved yet." : `Version ${data.version} · saved ${formatWhen(data.updatedAt)}${data.updatedBy ? ` by ${data.updatedBy.name}` : ""}`}
          </p>
        </div>
        <div className={styles["wp18-actions"]}>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={() => setHistoryOpen(true)}>Version history</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={() => setDraft(cloneConfig(data.editable))} disabled={!changed.length || busy}>Discard changes</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["wp18-touch"]}`} onClick={() => { setFailure(null); setConfirming(true); }} disabled={!changed.length || busy}>Save changes</button>
        </div>
      </header>

      <fieldset className={styles["wp18-fieldset"]} disabled={busy}>
        <legend className={styles["wp18-legend"]}>Client journey: days before a client is stuck</legend>
        <div className={styles["wp18-sla-grid"]}>
          {([["follow_up", "Stuck in Follow-up"], ["proposal", "Stuck in Proposal"]] as const).map(([key, label]) => (
            <div key={key} className={`${ui["ui-form-group"]} ${styles["wp18-field"]}`}>
              <label className={ui["ui-label"]} htmlFor={`journey-${key}`}>{label} after (days)</label>
              <input id={`journey-${key}`} type="number" min={1} max={365} className={ui["ui-input"]} value={draft.journey_stuck_days[key]} onChange={(event) => set("journey_stuck_days", { ...draft.journey_stuck_days, [key]: Number(event.target.value) })} />
            </div>
          ))}
        </div>
      </fieldset>

      <p className={`${ui["ui-notice"]} ${ui["ui-notice-info"]}`}>Reference only: not yet enforced. The settings below are recorded for your team; Sales CRM workflows do not apply them yet.</p>
      {data.defaultedKeys.length > 0 && <p className={`${ui["ui-notice"]} ${ui["ui-notice-warning"]}`}>Some stored values were not valid and show their default: {data.defaultedKeys.join(", ")}.</p>}
      <SavedNotice message={notice} />
      {failure && !isStale(failure) && (
        <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>
          <p>{failure.code === "SALES_CRM_SETTINGS_READ_ONLY_KEY" ? `These settings are managed by Apex: ${failure.keys.join(", ")}.` : failure.message}</p>
          {failure.fieldErrors.length > 0 && <ul>{failure.fieldErrors.map((e) => <li key={e.path}>{e.path.replace(/^config\./, "")}: {e.message}</li>)}</ul>}
        </div>
      )}

      <fieldset className={styles["wp18-fieldset"]} disabled={busy}>
        <legend className={styles["wp18-legend"]}>SLA hours</legend>
        <div className={styles["wp18-sla-grid"]}>
          {SLA_FIELDS.map((field) => (
            <div key={field.key} className={`${ui["ui-form-group"]} ${styles["wp18-field"]}`}>
              <label className={ui["ui-label"]} htmlFor={`sla-${field.key}`}>{field.label} (hours)</label>
              <input id={`sla-${field.key}`} type="number" min={1} max={720} className={ui["ui-input"]} value={draft[field.key]} onChange={(event) => set(field.key, Number(event.target.value))} />
            </div>
          ))}
        </div>
      </fieldset>

      {RULE_KINDS.map((kind) => (
        <RuleListEditor key={kind.key} kind={kind} rules={draft[kind.key] as Array<Record<string, unknown>>} disabled={busy} onChange={(rules) => set(kind.key, rules as any)} />
      ))}

      <fieldset className={styles["wp18-fieldset"]} disabled={busy}>
        <legend className={styles["wp18-legend"]}>Templates</legend>
        <div className={styles["wp18-sla-grid"]}>
          {(["form_templates", "proposal_templates"] as const).map((name) => (
            <div key={name} className={`${ui["ui-form-group"]} ${styles["wp18-field"]}`}>
              <label className={ui["ui-label"]} htmlFor={`cfg-${name}`}>{name === "form_templates" ? "Form templates" : "Proposal templates"} (comma separated)</label>
              <input id={`cfg-${name}`} className={ui["ui-input"]} value={draft[name].join(", ")} onChange={(event) => set(name, splitList(event.target.value))} />
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles["wp18-fieldset"]} disabled={busy}>
        <legend className={styles["wp18-legend"]}>Invoice settings</legend>
        <div className={styles["wp18-sla-grid"]}>
          {([["prefix", "Prefix", "text"], ["next_number", "Next number", "number"], ["tax_rate", "Tax rate (%)", "number"], ["currency", "Currency", "text"], ["payment_terms", "Payment terms", "text"]] as const).map(([name, label, type]) => (
            <div key={name} className={`${ui["ui-form-group"]} ${styles["wp18-field"]}`}>
              <label className={ui["ui-label"]} htmlFor={`inv-${name}`}>{label}</label>
              <input
                id={`inv-${name}`}
                type={type}
                className={ui["ui-input"]}
                value={draft.invoice_settings[name]}
                onChange={(event) => set("invoice_settings", { ...draft.invoice_settings, [name]: type === "number" ? Number(event.target.value) : event.target.value })}
              />
            </div>
          ))}
        </div>
      </fieldset>

      <details className={`${styles["wp18-fieldset"]} ${styles["wp18-reference-details"]}`}>
        <summary id="wp18-vocab-title" className={styles["wp18-reference-summary"]}>Managed by Apex (read only)</summary>
        <p className={styles["wp18-muted"]}>These reference lists drive Sales CRM workflows and cannot be edited here. Service lines are edited in Database.</p>
        <div aria-labelledby="wp18-vocab-title">
          {Object.entries(data.readOnly).map(([name, values]) => (
            <div key={name} className={styles["wp18-vocab-row"]}>
              <strong>{READ_ONLY_LABELS[name] ?? name}</strong>
              <span className={styles["wp18-chip-row"]}>{values.length ? values.map((value) => <span key={value} className={ui["ui-chip"]}>{value}</span>) : <span className={styles["wp18-muted"]}>None</span>}</span>
            </div>
          ))}
        </div>
      </details>

      {confirming && (
        <ReasonDialog
          id="wp18-config-reason"
          title="Save CRM configuration"
          summary={`You are changing: ${changed.join(", ")}.`}
          confirmLabel="Save"
          requiredAction={SETTINGS_ACTIONS.manage}
          busy={save.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={(reason) => save.mutate(reason)}
        />
      )}
      {isStale(failure) && <StaleEditDialog id="wp18-config-stale" what="The CRM configuration" requiredAction={SETTINGS_ACTIONS.manage} onReload={reload} onKeepEditing={() => setFailure(null)} />}
      {historyOpen && !restoreTarget && <ConfigurationHistory userId={userId} currentVersion={data.version} onClose={() => setHistoryOpen(false)} onRestore={setRestoreTarget} />}
      {restoreTarget && (
        <ReasonDialog
          id="wp18-config-restore"
          title={`Restore version ${restoreTarget.version}`}
          summary={`This saves the settings of version ${restoreTarget.version} as a new version. History is kept.`}
          confirmLabel="Restore"
          requiredAction={SETTINGS_ACTIONS.manage}
          busy={restore.isPending}
          onCancel={() => setRestoreTarget(null)}
          onConfirm={(reason) => restore.mutate({ version: restoreTarget.version, reason })}
        />
      )}
    </section>
  );
}

function ConfigurationHistory({ userId, currentVersion, onClose, onRestore }: { userId: string; currentVersion: number; onClose: () => void; onRestore: (entry: SalesCrmVersionEntry) => void }) {
  const history = useInfiniteQuery({
    queryKey: ["sales-crm", "settings", userId, "configuration", "versions"],
    queryFn: ({ pageParam, signal }) => salesCrmSettingsApi.configurationVersions({ ...(pageParam ? { cursor: pageParam } : {}), limit: 20 }, signal),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const items = history.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <VersionHistoryDialog
      id="wp18-config-history"
      title="Configuration history"
      requiredAction={SETTINGS_ACTIONS.manage}
      loading={history.isPending || history.isFetchingNextPage}
      error={history.isError ? settingsFailure(history.error).message : ""}
      hasMore={Boolean(history.hasNextPage)}
      onMore={() => void history.fetchNextPage()}
      onClose={onClose}
      rows={items.map((entry) => ({
        key: String(entry.version),
        label: `Version ${entry.version}${entry.restoredFromVersion ? ` (from version ${entry.restoredFromVersion})` : ""}`,
        changedAt: entry.changedAt,
        changedBy: entry.changedBy?.name ?? "Unknown user",
        changeType: entry.changeType,
        reason: entry.reason,
        extra: entry.version !== currentVersion ? (
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={() => onRestore(entry)}>Restore version {entry.version}</button>
        ) : <span className={styles["wp18-muted"]}>Current version</span>,
      }))}
    />
  );
}
