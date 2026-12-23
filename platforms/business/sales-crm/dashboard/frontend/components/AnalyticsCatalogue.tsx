"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, EyeOff, FilePlus, Heart, Pencil, Search, Settings, Share2, Trash2 } from "lucide-react";
import { CrmHero, ForbiddenPanel, classifyCrmError, useAuth } from "@apex/sales-crm-shared";
import { salesCrmTeamDashboardApi, useSalesCrmAccess, type AnalyticsDirectoryResponse, type LeadReportSlug } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { dashboardAccess } from "../lib/dashboard-access";
import { legacyAnalyticsTarget } from "../lib/dashboard-url";
import { DIRECTORY_PAGE, applyChange, arrangeDirectory, directoryCards, searchDirectory, type DirectoryCard } from "../lib/report-directory";
import { teamQueryBase } from "./TeamDashboard";
import ActionMenu, { type MenuAction } from "./directory/ActionMenu";
import { ShareReportDialog } from "./lead-reports/ShareReportButton";
import DirectoryCardView, { shareableSlug, type CardAction } from "./directory/DirectoryCardView";
import DirectoryDialog, { type DirectoryDialogMode, type PreferenceChange } from "./directory/DirectoryDialog";
import styles from "../styles/sales-analytics.module.css";
import dir from "../styles/report-directory.module.css";

/**
 * `/sales-crm/analytics` (2026-12-08): the Analytics and Reports directory. Header: title, Search reports and Settings. Below it, the
 * person's liked and pinned reports and analytics pages (liked and pinned, liked, pinned; alphabetical in each), then Load More (and Show Less) for the
 * rest. Likes, pins and hidden items are the person's own, saved on the server; the server also decides which items they may open.
 * An old `?view=` address moves to the matching analytics page. Everyone with Sales CRM access opens it (owner 23 Dec 2026);
 * without `dashboard.reports.view` (removed for one person by an Admin) the page shows the forbidden notice, and the server refuses the directory as well.
 */
export default function AnalyticsCatalogue() {
  const router = useRouter();
  const params = useSearchParams();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const access = useMemo(() => dashboardAccess(entitlement), [entitlement]);
  const legacy = access.filters ? legacyAnalyticsTarget(params) : null;
  useEffect(() => { if (legacy) router.replace(legacy); }, [legacy, router]);

  if (!access.reports) {
    return <main className={styles.workspace}><ForbiddenPanel title="Sales Reports is not part of your Sales CRM access" message="Ask an administrator if you need Sales Reports." /></main>;
  }
  if (legacy) return <div role="status" aria-live="polite" className="p-6 text-sm">Opening the report…</div>;
  return <ReportDirectory key={userId} userId={userId} canShare={access.export} />;
}

/** `canShare`: a share link opens without signing in, so making one needs the export action (Team Lead and above); the server checks it too. */
function ReportDirectory({ userId, canShare }: { userId: string; canShare: boolean }) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => [...teamQueryBase(userId), "directory"] as const, [userId]);
  const directory = useQuery({ queryKey, queryFn: ({ signal }) => salesCrmTeamDashboardApi.directory(signal) });
  const [query, setQuery] = useState("");
  const [revealed, setRevealed] = useState(0);
  const [dialog, setDialog] = useState<{ mode: DirectoryDialogMode; preselected?: string[] } | null>(null);
  const [status, setStatus] = useState("");
  // Share report (22 Dec 2026): one card from its ⋮ menu, or any shareable report from Settings, Share Reports.
  const [sharing, setSharing] = useState<{ slug: LeadReportSlug; title: string; pick: boolean } | null>(null);
  const [failure, setFailure] = useState("");
  const searchId = useId();
  const loadMoreRef = useRef<HTMLButtonElement>(null);

  const cards = useMemo(() => (directory.data ? directoryCards(directory.data.items, directory.data.preferences) : []), [directory.data]);
  const arrangement = useMemo(() => arrangeDirectory(cards, revealed), [cards, revealed]);
  const results = useMemo(() => searchDirectory(cards, query), [cards, query]);
  const searching = query.trim().length > 0;

  const save = useMutation({
    mutationFn: (change: PreferenceChange) => salesCrmTeamDashboardApi.updateDirectoryPreferences(change),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<AnalyticsDirectoryResponse>(queryKey);
      if (previous) queryClient.setQueryData<AnalyticsDirectoryResponse>(queryKey, { ...previous, preferences: applyChange(previous.preferences, change) });
      return { previous };
    },
    onError: (_error, _change, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
    },
    onSuccess: (data) => queryClient.setQueryData(queryKey, data),
  });

  const apply = useCallback(async (changes: PreferenceChange[]) => {
    for (const change of changes) await save.mutateAsync(change);
  }, [save]);

  const quick = useCallback((change: PreferenceChange, done: string) => {
    setFailure("");
    save.mutate(change, {
      onSuccess: () => setStatus(done),
      onError: (error) => setFailure(classifyCrmError(error).message || "That could not be saved. Please try again."),
    });
  }, [save]);

  const onCardAction = useCallback((action: CardAction, card: DirectoryCard) => {
    if (action === "like") quick({ ids: [card.id], liked: !card.liked }, `${card.title} ${card.liked ? "unliked" : "liked"}.`);
    else if (action === "pin") quick({ ids: [card.id], pinned: !card.pinned }, `${card.title} ${card.pinned ? "unpinned" : "pinned"}.`);
    else if (action === "share") { const slug = shareableSlug(card); if (slug) setSharing({ slug, title: card.title, pick: false }); }
    else if (action === "hide") quick({ ids: [card.id], hidden: true }, `${card.title} hidden. Restore it from Settings, Hide Reports, Show Hidden.`);
    else setDialog({ mode: action, preselected: [card.id] });
  }, [quick]);

  const shareChoices = cards.flatMap((card) => { const slug = shareableSlug(card); return slug ? [{ slug, title: card.title }] : []; });
  const settings: MenuAction[] = [
    { key: "create", label: "Create New Report", icon: FilePlus, onSelect: () => setDialog({ mode: "create" }) },
    { key: "edit", label: "Edit Existing Report", icon: Pencil, onSelect: () => setDialog({ mode: "edit" }) },
    { key: "schedule", label: "Schedule Reports", icon: CalendarClock, onSelect: () => setDialog({ mode: "schedule" }) },
    ...(canShare ? [{ key: "share", label: "Share Reports", icon: Share2, onSelect: () => { const first = shareChoices[0]; if (first) setSharing({ ...first, pick: true }); else setDialog({ mode: "share" }); } }] : []),
    { key: "like", label: "Like Reports", icon: Heart, onSelect: () => setDialog({ mode: "like" }) },
    { key: "hide", label: "Hide Reports", icon: EyeOff, onSelect: () => setDialog({ mode: "hide" }) },
    { key: "delete", label: "Delete Reports", icon: Trash2, onSelect: () => setDialog({ mode: "delete" }) },
  ];

  const loadMore = () => setRevealed((count) => count + DIRECTORY_PAGE);
  // Back to the liked and pinned view; focus returns to Load More so keyboard users stay in place.
  const showLess = () => {
    setRevealed(0);
    requestAnimationFrame(() => loadMoreRef.current?.focus());
  };
  const error = directory.isError ? classifyCrmError(directory.error) : null;
  const busyIds = save.isPending ? new Set(save.variables?.ids ?? []) : new Set<string>();
  const grid = (list: DirectoryCard[], label: string) => (
    <ul className={dir.grid} aria-label={label}>
      {list.map((card) => <li key={card.id}><DirectoryCardView card={card} canShare={canShare} busy={busyIds.has(card.id)} onAction={onCardAction} /></li>)}
    </ul>
  );

  return (
    <main className={`${styles.workspace} ${dir.page}`}>
      <CrmHero
        label="Sales Reports"
        title="Sales Reports"
        actions={
          <>
            <div className={dir.search} role="search">
              <Search size={16} aria-hidden="true" className={dir.searchIcon} />
              <label htmlFor={searchId} className={dir.srOnly}>Search reports</label>
              <input
                id={searchId}
                type="search"
                className={dir.searchInput}
                placeholder="Search reports"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
              />
            </div>
            <ActionMenu
              label="Settings"
              trigger={<><Settings size={16} strokeWidth={2} aria-hidden="true" /><span>Settings</span></>}
              triggerClassName={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${dir.settingsButton}`}
              actions={settings}
            />
          </>
        }
      />

      <p className={dir.srOnly} role="status" aria-live="polite">{status}</p>
      {failure && <p className={dir.failure} role="alert">{failure}</p>}

      {directory.isPending && <p role="status" className={dir.state}>Loading reports…</p>}
      {error && error.kind !== "cancelled" && (
        <div role="alert" className={dir.state}>
          {error.message || "The reports could not be loaded."}{" "}
          <button type="button" className={dir.linkButton} onClick={() => void directory.refetch()}>Retry</button>
        </div>
      )}

      {directory.data && searching && (
        <section aria-labelledby="directory-results">
          <h2 id="directory-results" className={dir.sectionTitle}>
            {results.length === 0 ? `No reports match “${query.trim()}”` : `${results.length} ${results.length === 1 ? "report matches" : "reports match"} “${query.trim()}”`}
          </h2>
          {results.length > 0 && grid(results, "Search results")}
        </section>
      )}

      {directory.data && !searching && (
        <>
          <section aria-label="Liked and pinned">
            {arrangement.priority.length > 0
              ? grid(arrangement.priority, "Liked and pinned reports")
              : (
                <div className={dir.empty} role="status">
                  <p className={dir.emptyTitle}>No liked or pinned reports yet</p>
                  <p>Like or pin a report to keep it here. Use Load More to see every report.</p>
                </div>
              )}
          </section>
          {arrangement.revealed.length > 0 && (
            <section aria-label="More reports">
              {grid(arrangement.revealed, "More reports")}
            </section>
          )}
          {(arrangement.remaining > 0 || arrangement.revealed.length > 0) && (
            <div className={dir.more}>
              {arrangement.remaining > 0 && (
                <button ref={loadMoreRef} type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={loadMore}>
                  Load More
                </button>
              )}
              {arrangement.revealed.length > 0 && (
                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]}`} onClick={showLess}>
                  Show Less
                </button>
              )}
            </div>
          )}
        </>
      )}

      {dialog && directory.data && (
        <DirectoryDialog
          mode={dialog.mode}
          cards={cards}
          preselected={dialog.preselected}
          onClose={() => setDialog(null)}
          onApply={async (changes) => {
            await apply(changes);
            setStatus("Your report preferences were saved.");
          }}
          onDelete={async (ids) => {
            const data = await salesCrmTeamDashboardApi.deleteDirectoryItems(ids);
            queryClient.setQueryData(queryKey, data);
            setStatus("Deleted.");
          }}
        />
      )}
      {sharing && (
        <ShareReportDialog key={sharing.slug} slug={sharing.slug} title={sharing.title} userId={userId} choices={sharing.pick ? shareChoices : undefined} onClose={() => setSharing(null)} />
      )}
    </main>
  );
}
