"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, BriefcaseBusiness, LayoutGrid, List, Plus, Star, UsersRound } from "lucide-react";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, classifyCrmError, useAuth, type TrainerAvailabilityValue, type TrainerRecord } from "@apex/sales-crm-shared";
import { salesCrmTrainersApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import StatStrip from "@apex/sales-crm-shared/components/StatStrip";
import { initialsOf } from "@apex/sales-crm-shared/lib/crm-format";
import { useDebounce } from "@apex/shared-utilities/use-debounce";
import { useSalesCrmShellSearch } from "@apex/sales-crm-shared";
import TrainerForm from "../components/TrainerForm";
import { RateText } from "../components/RateText";
import { AVAILABILITY_OPTIONS, availabilityLabel, availabilityTone, experienceText, ratingText, trainerName } from "../lib/trainer-view";
import styles from "../styles/trainers.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PAGE_SIZE = 25;
const SORTS = [
  { value: "name:asc", label: "Name A to Z", sortBy: "name", sortDirection: "asc" },
  { value: "name:desc", label: "Name Z to A", sortBy: "name", sortDirection: "desc" },
  { value: "experienceYears:desc", label: "Most experienced", sortBy: "experienceYears", sortDirection: "desc" },
  { value: "createdAt:desc", label: "Newest first", sortBy: "createdAt", sortDirection: "desc" },
] as const;

/** The trainer directory. Which controls appear comes from the session's entitlement; the server decides again on every request. */
export default function TrainerList() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  // Keyed by person: an account switch drops every open dialog, draft and cached row of the previous person.
  return <TrainerListContent key={userId} userId={userId} />;
}

function TrainerListContent({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canView = actions.includes("trainers.view");
  const canManage = actions.includes("trainers.manage");

  const [search, setSearch] = useSalesCrmShellSearch("/sales-crm/trainers");
  const [availability, setAvailability] = useState<"" | TrainerAvailabilityValue>("");
  const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("name:asc");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<{ id: string; name: string } | null>(null);
  const term = useDebounce(search.trim(), 300);
  // The page belongs to the filters it was chosen for: changing any of them starts on page 1 (no effect needed).
  const [pager, setPager] = useState({ key: "", page: 1 });
  const filterKey = `${term}|${availability}|${sort}`;
  const page = pager.key === filterKey ? pager.page : 1;
  const sortChoice = SORTS.find((item) => item.value === sort) ?? SORTS[0];

  const query = useQuery({
    queryKey: ["sales-crm", "trainers", userId, term, availability, sort, page],
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      salesCrmTrainersApi.list({ page, pageSize: PAGE_SIZE, search: term, availability: availability || undefined, sortBy: sortChoice.sortBy, sortDirection: sortChoice.sortDirection }, signal),
  });

  if (!canView) return <div className={styles["trainers-page"]}><ForbiddenPanel title="Trainers are not part of your Sales CRM access" message="Ask your manager or an administrator if you need to see trainer profiles." /></div>;

  const data = query.data;
  const stats = data?.stats;
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const filtered = Boolean(term || availability);

  const created = (trainer: TrainerRecord) => {
    setCreating(false);
    setNotice({ id: trainer.id, name: trainerName(trainer) });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "trainers", userId] });
  };

  return (
    <div className={styles["trainers-page"]}>
      <div className={styles["trainers-header"]}>
        <div>
          <h1 className={styles["trainers-title"]}>Trainers</h1>
          <p className={styles["trainers-subtitle"]}>Empanelled trainers, their skills and availability</p>
        </div>
        {canManage && (
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setCreating(true)}>
            <Plus size={16} aria-hidden="true" /> Add trainer
          </button>
        )}
      </div>

      {notice && (
        <div role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]} ${styles["trainers-notice"]}`}>
          {notice.name} was added. <Link className={styles["trainers-link"]} href={`/sales-crm/trainers/${notice.id}`}>Open the profile</Link>
        </div>
      )}

      <StatStrip
        label="Trainer figures"
        items={[
          { key: "empanelled", label: "Empanelled trainers", value: stats?.empanelledTrainers ?? null, tone: "primary", Icon: UsersRound },
          { key: "ready", label: "Ready / available", value: stats?.readyAvailable ?? null, tone: "success", Icon: CheckCircle2 },
          { key: "assigned", label: "Assigned / on role", value: stats?.assignedOnRole ?? null, tone: "warning", Icon: BriefcaseBusiness },
          { key: "rating", label: "Average rating", value: stats ? (stats.averageRating === null ? "No ratings" : `${stats.averageRating.toFixed(1)} / 5`) : null, tone: "info", Icon: Star },
        ]}
      />

      <section className={styles["trainers-panel"]} aria-label="Trainer directory">
        <header className={styles["trainers-panel-head"]}>
          <div className={styles["trainers-directory-controls"]}>
            <div className={styles["trainers-directory-search"]}>
              <label className={ui["ui-label"]} htmlFor="trainer-search">Search</label>
              <input id="trainer-search" type="search" className={ui["ui-input"]} placeholder="Name, email or phone" value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div>
              <label className={ui["ui-label"]} htmlFor="trainer-availability">Availability</label>
              <Select id="trainer-availability" className="w-full" triggerClassName={ui["ui-select"]} value={availability} onChange={(e) => setAvailability(e.target.value as typeof availability)}>
                <option value="">All</option>
                {AVAILABILITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </Select>
            </div>
            <div>
              <label className={ui["ui-label"]} htmlFor="trainer-sort">Sort by</label>
              <Select id="trainer-sort" className="w-full" triggerClassName={ui["ui-select"]} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                {SORTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </Select>
            </div>
            <div className={styles["trainers-view-toggle"]} role="group" aria-label="Trainer directory view">
              <button type="button" aria-pressed={view === "grid"} aria-label="Grid view" onClick={() => setView("grid")}><LayoutGrid size={15} aria-hidden="true" /></button>
              <button type="button" aria-pressed={view === "list"} aria-label="List view" onClick={() => setView("list")}><List size={15} aria-hidden="true" /></button>
            </div>
          </div>
        </header>

        {query.isPending && <div className={styles["trainers-panel-body"]}><LoadingSkeleton rows={6} label="Loading trainers" /></div>}
        {failure && failure.kind !== "cancelled" && (
          <div className={styles["trainers-panel-body"]}>
            {failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} /> : <ErrorPanel title="Trainers could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
          </div>
        )}
        {data && view === "list" && (
          <table className={styles["trainers-table"]}>
            <thead>
              <tr><th scope="col">Trainer</th><th scope="col">Technologies</th><th scope="col">Experience</th><th scope="col">Availability</th><th scope="col">Rating</th><th scope="col">Daily rate</th><th scope="col">Action</th></tr>
            </thead>
            <tbody>
              {data.items.length === 0 && (
                <tr><td className={styles["trainers-empty"]} colSpan={7}>{filtered ? "No trainers match these filters." : "No trainers have been added yet."}</td></tr>
              )}
              {data.items.map((trainer) => (
                <tr key={trainer.id}>
                  <td data-label="Trainer">
                    <div className={styles["trainers-name-cell"]}>
                      <span className={styles["trainers-initials"]} aria-hidden="true">{initialsOf(trainerName(trainer))}</span>
                      <div><Link className={styles["trainers-link"]} href={`/sales-crm/trainers/${trainer.id}`}>{trainerName(trainer)}</Link><div className={styles["trainers-muted"]}>{trainer.location || "Location not recorded"}</div></div>
                    </div>
                  </td>
                  <td data-label="Technologies"><div className={styles["trainers-tags"]}>{trainer.technologies.slice(0, 3).map((item) => <span className={styles["trainers-tag"]} key={item}>{item}</span>)}{trainer.technologies.length > 3 && <span className={styles["trainers-tag"]}>+{trainer.technologies.length - 3}</span>}</div></td>
                  <td data-label="Experience">{experienceText(trainer.experienceYears)}</td>
                  <td data-label="Availability"><span className={`${styles["trainers-chip"]} ${styles[`trainers-chip-${availabilityTone(trainer.availability)}`]}`}>{availabilityLabel(trainer.availability)}</span></td>
                  <td data-label="Rating"><span className={styles["trainers-rating"]}>{ratingText(trainer.averageRating, trainer.reviewCount)}</span></td>
                  <td data-label="Daily rate"><RateText canViewRate={trainer.canViewRate} dailyRate={trainer.dailyRate} /></td>
                  <td data-label="Action"><Link className={styles["trainers-link"]} href={`/sales-crm/trainers/${trainer.id}`}>View profile</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && data.items.length === 0 && view === "grid" && <div className={styles["trainers-empty"]}>{filtered ? "No trainers match these filters." : "No trainers have been added yet."}</div>}
        {data && data.items.length > 0 && view === "grid" && (
          <div className={styles["trainers-card-grid"]}>
            {data.items.map((trainer) => (
              <article className={styles["trainers-card"]} key={trainer.id}>
                <div className={styles["trainers-card-heading"]}>
                  <span className={styles["trainers-initials"]} aria-hidden="true">{initialsOf(trainerName(trainer))}</span>
                  <div>
                    <Link className={styles["trainers-link"]} href={`/sales-crm/trainers/${trainer.id}`}>{trainerName(trainer)}</Link>
                    <div className={styles["trainers-muted"]}>{trainer.location || "Location not recorded"}</div>
                  </div>
                  <span className={`${styles["trainers-chip"]} ${styles[`trainers-chip-${availabilityTone(trainer.availability)}`]}`}>{availabilityLabel(trainer.availability)}</span>
                </div>
                <div className={styles["trainers-card-meta"]}>
                  <span className={styles["trainers-rating"]}>{ratingText(trainer.averageRating, trainer.reviewCount)}</span>
                  <span>{experienceText(trainer.experienceYears)}</span>
                </div>
                <div className={styles["trainers-tags"]}>
                  {trainer.technologies.slice(0, 4).map((item) => <span className={styles["trainers-tag"]} key={item}>{item}</span>)}
                  {trainer.technologies.length > 4 && <span className={styles["trainers-tag"]}>+{trainer.technologies.length - 4}</span>}
                </div>
                <div className={styles["trainers-card-footer"]}>
                  <span>Daily rate: <RateText canViewRate={trainer.canViewRate} dailyRate={trainer.dailyRate} /></span>
                  <Link className={styles["trainers-link"]} href={`/sales-crm/trainers/${trainer.id}`}>View profile</Link>
                </div>
              </article>
            ))}
          </div>
        )}
        {data && data.total > PAGE_SIZE && (
          <div className={styles["trainers-pager"]}>
            <span aria-live="polite">Page {page} of {pageCount} · {data.total} trainers</span>
            <div className={styles["trainers-pager-buttons"]}>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: Math.max(1, page - 1) })} disabled={page <= 1}>Previous</button>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: Math.min(pageCount, page + 1) })} disabled={page >= pageCount}>Next</button>
            </div>
          </div>
        )}
      </section>

      {creating && <TrainerForm onClose={() => setCreating(false)} onSaved={created} />}
    </div>
  );
}
