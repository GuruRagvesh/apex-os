"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton } from "@apex/sales-crm-shared";
import { salesCrmSettingsApi, type SalesCrmTemplate, type SalesCrmTemplateChannel, type SalesCrmTemplateStatus, type SalesCrmTemplateSummary } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";
import { SETTINGS_ACTIONS, formatWhen, settingsFailure } from "../../lib/settings-ui";
import VersionHistoryDialog from "../common/VersionHistoryDialog";
import TemplateEditorDialog from "./TemplateEditorDialog";

const PAGE_SIZE = 25;

/** Communication templates (WP-18 R15/R17): company-wide (D8), no delete (D11), nothing sent from here. */
export default function TemplatesTab({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const root = ["sales-crm", "settings", userId, "templates"] as const;
  const [channel, setChannel] = useState<"" | SalesCrmTemplateChannel>("");
  const [status, setStatus] = useState<"" | SalesCrmTemplateStatus>("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<SalesCrmTemplate | "new" | null>(null);
  const [historyFor, setHistoryFor] = useState<SalesCrmTemplateSummary | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const catalog = useQuery({ queryKey: [...root, "catalog"], queryFn: ({ signal }) => salesCrmSettingsApi.templateCatalog(signal), retry: false, refetchOnWindowFocus: false, staleTime: Infinity });
  const filters = { channel: channel || undefined, status: status || undefined, search: search.trim() || undefined, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: [...root, "list", filters], queryFn: ({ signal }) => salesCrmSettingsApi.templates(filters, signal), retry: false, refetchOnWindowFocus: false, placeholderData: keepPreviousData });

  const open = useMutation({
    mutationFn: (id: string) => salesCrmSettingsApi.template(id),
    onSuccess: (template) => setEditing(template),
    onError: (e) => setError(settingsFailure(e).message),
  });
  const toggle = useMutation({
    mutationFn: (item: SalesCrmTemplateSummary) => salesCrmSettingsApi.setTemplateStatus(item.id, { status: item.status === "active" ? "inactive" : "active", expectedRevision: item.revision }),
    onSuccess: (saved) => { setError(""); setNotice(`“${saved.name}” is now ${saved.status}.`); void qc.invalidateQueries({ queryKey: [...root, "list"] }); },
    onError: (e) => { const f = settingsFailure(e); setError(f.code === "SALES_CRM_SETTINGS_STALE" ? "Someone else changed this template. The list has been reloaded; try again." : f.message); void qc.invalidateQueries({ queryKey: [...root, "list"] }); },
  });

  if (catalog.isPending || (list.isPending && !list.data)) return <LoadingSkeleton rows={5} label="Loading templates" />;
  const loadError = catalog.error ?? list.error;
  if (loadError) {
    const f = settingsFailure(loadError);
    return f.kind === "forbidden" ? <ForbiddenPanel message={f.message} /> : <ErrorPanel title="Templates could not be loaded" message={f.message} onRetry={() => { void catalog.refetch(); void list.refetch(); }} />;
  }
  const data = list.data!;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const channelLabel = (key: string) => catalog.data!.channels.find((c) => c.key === key)?.label ?? key;
  const categoryLabel = (ch: string, key: string) => catalog.data!.channels.find((c) => c.key === ch)?.categories.find((c) => c.key === key)?.label ?? key;

  return (
    <section className={ui["ui-card"]} aria-labelledby="wp18-templates-title">
      <header className={styles["wp18-tab-header"]}>
        <div>
          <h2 id="wp18-templates-title" className={ui["ui-card-title"]}>Communication templates</h2>
          <p className={ui["ui-card-subtitle"]}>Shared by everyone in Sales CRM. Templates are plain text and are never sent from this page.</p>
        </div>
        <div className={styles["wp18-actions"]}>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["wp18-touch"]}`} onClick={() => { setNotice(""); setEditing("new"); }} disabled={data.total >= catalog.data!.limits.templatesMax}>New template</button>
        </div>
      </header>
      <div className={styles["wp18-filters"]} role="search" aria-label="Filter templates">
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="tpl-filter-search">Search</label>
          <input id="tpl-filter-search" className={ui["ui-input"]} maxLength={100} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="tpl-filter-channel">Channel</label>
          <Select id="tpl-filter-channel" className="w-full" triggerClassName={ui["ui-select"]} value={channel} onChange={(e) => { setChannel(e.target.value as any); setPage(1); }}>
            <option value="">All channels</option>
            {catalog.data!.channels.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </Select>
        </div>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="tpl-filter-status">Status</label>
          <Select id="tpl-filter-status" className="w-full" triggerClassName={ui["ui-select"]} value={status} onChange={(e) => { setStatus(e.target.value as any); setPage(1); }}>
            <option value="">Active and inactive</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </div>
      </div>
      {notice && <p role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]}`}>{notice}</p>}
      {error && <p role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</p>}
      {data.items.length === 0 ? (
        <p className={styles["wp18-empty"]}>{data.total === 0 && !channel && !status && !search ? "No templates yet. Create the first one." : "No templates match these filters."}</p>
      ) : (
        <ul className={styles["wp18-template-list"]} aria-label="Templates">
          {data.items.map((item) => (
            <li key={item.id} className={styles["wp18-template-row"]}>
              <div className={styles["wp18-template-main"]}>
                <strong>{item.name}</strong>
                <span className={styles["wp18-muted"]}>{channelLabel(item.channel)} · {categoryLabel(item.channel, item.category)} · revision {item.revision} · {formatWhen(item.updatedAt)}{item.updatedBy ? ` by ${item.updatedBy.name}` : ""}</span>
              </div>
              <span className={`${ui["ui-badge"]} ${item.status === "active" ? ui["ui-badge-success"] : ui["ui-badge-warning"]}`}>{item.status === "active" ? "Active" : "Inactive"}</span>
              <div className={styles["wp18-actions"]}>
                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={() => { setNotice(""); open.mutate(item.id); }} disabled={open.isPending} aria-label={`Edit ${item.name}`}>Edit</button>
                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={() => toggle.mutate(item)} disabled={toggle.isPending} aria-label={`${item.status === "active" ? "Deactivate" : "Activate"} ${item.name}`}>{item.status === "active" ? "Deactivate" : "Activate"}</button>
                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${styles["wp18-touch"]}`} onClick={() => setHistoryFor(item)} aria-label={`History of ${item.name}`}>History</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav className={styles["wp18-pager"]} aria-label="Template pages">
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </nav>
      )}
      {editing && (
        <TemplateEditorDialog
          catalog={catalog.data!}
          template={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, created) => {
            setEditing(null);
            setError("");
            setNotice(created ? `“${saved.name}” was created as inactive.` : `“${saved.name}” was saved (revision ${saved.revision}).`);
            void qc.invalidateQueries({ queryKey: [...root, "list"] });
          }}
        />
      )}
      {historyFor && <TemplateHistory userId={userId} template={historyFor} onClose={() => setHistoryFor(null)} />}
    </section>
  );
}

function TemplateHistory({ userId, template, onClose }: { userId: string; template: SalesCrmTemplateSummary; onClose: () => void }) {
  const history = useInfiniteQuery({
    queryKey: ["sales-crm", "settings", userId, "templates", "versions", template.id],
    queryFn: ({ pageParam, signal }) => salesCrmSettingsApi.templateVersions(template.id, { ...(pageParam ? { cursor: pageParam } : {}), limit: 20 }, signal),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const items = history.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <VersionHistoryDialog
      id="wp18-template-history"
      title={`History of “${template.name}”`}
      requiredAction={SETTINGS_ACTIONS.manage}
      loading={history.isPending || history.isFetchingNextPage}
      error={history.isError ? settingsFailure(history.error).message : ""}
      hasMore={Boolean(history.hasNextPage)}
      onMore={() => void history.fetchNextPage()}
      onClose={onClose}
      rows={items.map((entry, index) => ({
        key: `${entry.revision ?? "x"}-${index}`,
        label: `Revision ${entry.revision ?? "?"} · ${entry.status === "active" ? "Active" : "Inactive"}`,
        changedAt: entry.changedAt,
        changedBy: entry.changedBy?.name ?? "Unknown user",
        changeType: entry.changeType,
        reason: entry.reason,
        extra: <p className={styles["wp18-preview-body"]}>{entry.subject ? `${entry.subject}\n\n` : ""}{entry.body}</p>,
      }))}
    />
  );
}
