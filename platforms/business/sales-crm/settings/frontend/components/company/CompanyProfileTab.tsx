"use client";

import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton } from "@apex/sales-crm-shared";
import { salesCrmSettingsApi, type SalesCrmCompanyProfileValues } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";
import { SETTINGS_ACTIONS, formatWhen, isStale, settingsFailure, type SettingsFailure } from "../../lib/settings-ui";
import ReasonDialog from "../common/ReasonDialog";
import SavedNotice from "../common/SavedNotice";
import StaleEditDialog from "../common/StaleEditDialog";
import VersionHistoryDialog from "../common/VersionHistoryDialog";

const EMPTY: SalesCrmCompanyProfileValues = { companyName: "", companyAddress: "", timezone: "Asia/Kolkata", currency: "INR", contactDetails: "" };

const FIELDS: Array<{ key: keyof SalesCrmCompanyProfileValues; label: string; max: number; multiline?: boolean; hint?: string }> = [
  { key: "companyName", label: "Company name", max: 250 },
  { key: "companyAddress", label: "Address", max: 5000, multiline: true },
  { key: "timezone", label: "Time zone", max: 100, hint: "An IANA time zone, for example Asia/Kolkata." },
  { key: "currency", label: "Currency", max: 3, hint: "Three-letter code, for example INR." },
  { key: "contactDetails", label: "Contact details", max: 500, multiline: true },
];

/** The shared company profile (WP-18 R21). Only the company section of the source profile page is kept. */
export default function CompanyProfileTab({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const key = ["sales-crm", "settings", userId, "company-profile"] as const;
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => salesCrmSettingsApi.companyProfile(signal), retry: false, refetchOnWindowFocus: false });
  const [draft, setDraft] = useState<SalesCrmCompanyProfileValues | null>(null);
  const [baseStamp, setBaseStamp] = useState<string | null | undefined>(undefined);
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<SettingsFailure | null>(null);
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);

  const data = query.data ?? null;
  const stamp = data ? (data.exists ? data.updatedAt : null) : undefined;
  const saved: SalesCrmCompanyProfileValues = data?.exists ? { companyName: data.companyName, companyAddress: data.companyAddress, timezone: data.timezone, currency: data.currency, contactDetails: data.contactDetails } : EMPTY;
  if (data && baseStamp !== stamp) {
    setBaseStamp(stamp);
    setDraft(saved);
  }

  const save = useMutation({
    mutationFn: (reason: string) => salesCrmSettingsApi.saveCompanyProfile({ ...draft!, expectedUpdatedAt: stamp ?? null, reason }),
    onSuccess: (next) => { setConfirming(false); setFailure(null); qc.setQueryData(key, next); setNotice("Company profile saved."); },
    onError: (error) => { setConfirming(false); setFailure(settingsFailure(error)); },
  });

  if (query.isPending) return <LoadingSkeleton rows={5} label="Loading company profile" />;
  if (query.isError) {
    const f = settingsFailure(query.error);
    return f.kind === "forbidden" ? <ForbiddenPanel message={f.message} /> : <ErrorPanel title="Company profile could not be loaded" message={f.message} onRetry={() => void query.refetch()} />;
  }
  if (!data || !draft) return null;

  const dirty = (Object.keys(draft) as Array<keyof SalesCrmCompanyProfileValues>).some((k) => draft[k].trim() !== saved[k]);
  const complete = FIELDS.every((field) => draft[field.key].trim().length > 0);
  const fieldError = (name: string) => failure?.fieldErrors.find((e) => e.path === name)?.message;

  return (
    <section className={ui["ui-card"]} aria-labelledby="wp18-company-title">
      <header className={styles["wp18-tab-header"]}>
        <div>
          <h2 id="wp18-company-title" className={ui["ui-card-title"]}>Company profile</h2>
          <p className={ui["ui-card-subtitle"]}>{data.exists ? `Saved ${formatWhen(data.updatedAt)}${data.updatedBy ? ` by ${data.updatedBy.name}` : ""}` : "No company profile has been saved yet."}</p>
        </div>
        <div className={styles["wp18-actions"]}>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={() => setHistoryOpen(true)}>Version history</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["wp18-touch"]}`} onClick={() => { setFailure(null); setConfirming(true); }} disabled={!dirty || !complete || save.isPending}>Save profile</button>
        </div>
      </header>
      <SavedNotice message={notice} />
      {failure && !isStale(failure) && <p role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{failure.message}</p>}
      <div className={styles["wp18-form-grid"]}>
        {FIELDS.map((field) => {
          const id = `company-${field.key}`;
          const error = fieldError(field.key);
          const common = {
            id,
            className: field.multiline ? ui["ui-textarea"] : ui["ui-input"],
            value: draft[field.key],
            maxLength: field.max,
            disabled: save.isPending,
            "aria-invalid": Boolean(error) || undefined,
            "aria-describedby": field.hint ? `${id}-hint` : undefined,
            onChange: (event: { target: { value: string } }) => { setNotice(""); setDraft({ ...draft, [field.key]: field.key === "currency" ? event.target.value.toUpperCase() : event.target.value }); },
          };
          return (
            <div key={field.key} className={`${ui["ui-form-group"]} ${field.multiline ? styles["wp18-span-2"] : ""}`}>
              <label className={ui["ui-label"]} htmlFor={id}>{field.label}</label>
              {field.multiline ? <textarea rows={3} {...common} /> : <input {...common} />}
              {field.hint && <p id={`${id}-hint`} className={styles["wp18-muted"]}>{field.hint}</p>}
              {error && <p role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</p>}
            </div>
          );
        })}
      </div>
      {confirming && (
        <ReasonDialog
          id="wp18-company-reason"
          title="Save company profile"
          summary="The company profile is shared by everyone in Sales CRM."
          confirmLabel="Save"
          requiredAction={SETTINGS_ACTIONS.manage}
          busy={save.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={(reason) => save.mutate(reason)}
        />
      )}
      {isStale(failure) && <StaleEditDialog id="wp18-company-stale" what="The company profile" requiredAction={SETTINGS_ACTIONS.manage} onReload={() => { setFailure(null); setBaseStamp(undefined); void query.refetch(); }} onKeepEditing={() => setFailure(null)} />}
      {historyOpen && <CompanyHistory userId={userId} onClose={() => setHistoryOpen(false)} />}
    </section>
  );
}

function CompanyHistory({ userId, onClose }: { userId: string; onClose: () => void }) {
  const history = useInfiniteQuery({
    queryKey: ["sales-crm", "settings", userId, "company-profile", "versions"],
    queryFn: ({ pageParam, signal }) => salesCrmSettingsApi.companyProfileVersions({ ...(pageParam ? { cursor: pageParam } : {}), limit: 20 }, signal),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const items = history.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <VersionHistoryDialog
      id="wp18-company-history"
      title="Company profile history"
      requiredAction={SETTINGS_ACTIONS.manage}
      loading={history.isPending || history.isFetchingNextPage}
      error={history.isError ? settingsFailure(history.error).message : ""}
      hasMore={Boolean(history.hasNextPage)}
      onMore={() => void history.fetchNextPage()}
      onClose={onClose}
      rows={items.map((entry) => ({
        key: String(entry.version),
        label: `Version ${entry.version}`,
        changedAt: entry.changedAt,
        changedBy: entry.changedBy?.name ?? "Unknown user",
        changeType: entry.changeType,
        reason: entry.reason,
        extra: <p className={styles["wp18-muted"]}>{entry.snapshot.companyName} · {entry.snapshot.timezone} · {entry.snapshot.currency}</p>,
      }))}
    />
  );
}
