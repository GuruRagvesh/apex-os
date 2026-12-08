"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Grid2X2, Layers3, List, MapPin, Plus, Repeat2, ShieldCheck } from "lucide-react";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, classifyCrmError, useAuth, type ClientListItem, type ClientRecord } from "@apex/sales-crm-shared";
import { salesCrmClientsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import StatStrip from "@apex/sales-crm-shared/components/StatStrip";
import { useDebounce } from "@apex/shared-utilities/use-debounce";
import { useSalesCrmShellSearch } from "@apex/sales-crm-shared";
import ClientForm from "../components/ClientForm";
import { ClientLocationsDialog } from "../components/ClientInfoDialogs";
import { formatDate, initialsOf, personName, uniqueLocations } from "../lib/client-view";
import styles from "../styles/clients.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PAGE_SIZE = 25;
const SORTS = [
  { value: "companyName:asc", label: "Name A to Z", sortBy: "companyName", sortDirection: "asc" },
  { value: "companyName:desc", label: "Name Z to A", sortBy: "companyName", sortDirection: "desc" },
  { value: "createdAt:desc", label: "Newest first", sortBy: "createdAt", sortDirection: "desc" },
  { value: "empanelledAt:desc", label: "Recently empanelled", sortBy: "empanelledAt", sortDirection: "desc" },
] as const;

/** The client directory. Which controls appear comes from the session's entitlement; the server decides again on every request. */
export default function ClientList() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  // Keyed by person: an account switch drops every open dialog, draft and cached row of the previous person.
  return <ClientListContent key={userId} userId={userId} />;
}

function ClientListContent({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canView = actions.includes("clients.view");
  const canManage = actions.includes("clients.manage");

  const [search, setSearch] = useSalesCrmShellSearch("/sales-crm/clients");
  const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("companyName:asc");
  const [view, setView] = useState<"list" | "grid">("list");
  const [creating, setCreating] = useState(false);
  const [locationsFor, setLocationsFor] = useState<ClientListItem | null>(null);
  const [notice, setNotice] = useState<{ id: string; name: string } | null>(null);
  const term = useDebounce(search.trim(), 300);
  // The page belongs to the search and sort it was chosen for: changing either starts on page 1 (no effect needed).
  const [pager, setPager] = useState({ key: "", page: 1 });
  const filterKey = `${term}|${sort}`;
  const page = pager.key === filterKey ? pager.page : 1;
  const sortChoice = SORTS.find((item) => item.value === sort) ?? SORTS[0];

  const query = useQuery({
    queryKey: ["sales-crm", "clients", userId, term, sort, page],
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmClientsApi.list({ page, pageSize: PAGE_SIZE, search: term, sortBy: sortChoice.sortBy, sortDirection: sortChoice.sortDirection }, signal),
  });

  if (!canView) return <div className={styles["clients-page"]}><ForbiddenPanel title="Clients are not part of your Sales CRM access" message="Ask your manager or an administrator if you need to see client accounts." /></div>;

  const data = query.data;
  const stats = data?.stats;
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  const created = (client: ClientRecord) => {
    setCreating(false);
    setNotice({ id: client.id, name: client.companyName });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "clients", userId] });
  };

  return (
    <div className={styles["clients-page"]}>
      <div className={styles["clients-header"]}>
        <div>
          <h1 className={styles["clients-title"]}>Clients</h1>
          <p className={styles["clients-subtitle"]}>Corporate accounts, their contacts and requirements</p>
        </div>
        {canManage && (
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setCreating(true)}>
            <Plus size={16} aria-hidden="true" /> Add client
          </button>
        )}
      </div>

      {notice && (
        <div role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]} ${styles["clients-notice"]}`}>
          {notice.name} was added. <Link className={styles["clients-link"]} href={`/sales-crm/clients/${notice.id}`}>Open the client</Link>
        </div>
      )}

      <StatStrip
        label="Client figures"
        items={[
          { key: "total", label: "Total clients", value: stats?.totalClients ?? null, tone: "primary", Icon: Building2 },
          { key: "repeat", label: "Repeat clients", value: stats?.repeatClients ?? null, tone: "success", Icon: Repeat2 },
          { key: "requirements", label: "Total requirements", value: stats?.totalRequirements ?? null, tone: "info", Icon: Layers3 },
          { key: "empanelled", label: "Empanelled", value: stats?.empanelledClients ?? null, tone: "warning", Icon: ShieldCheck },
        ]}
      />

      <section className={styles["clients-panel"]} aria-label="Client directory">
        <header className={styles["clients-panel-head"]}>
          <h2>Client directory</h2>
          <div className={styles["clients-toolbar"]}>
            <div className={styles["clients-toolbar-search"]}>
              <label className={styles["clients-sr-only"]} htmlFor="client-search">Search clients</label>
              <input id="client-search" type="search" className={ui["ui-input"]} placeholder="Search by company, industry or contact" value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div>
              <label className={styles["clients-sr-only"]} htmlFor="client-sort">Sort clients</label>
              <Select id="client-sort" className="w-full" triggerClassName={ui["ui-select"]} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                {SORTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </Select>
            </div>
            <div className={styles["clients-view-toggle"]} role="group" aria-label="Client directory view">
              <button type="button" aria-pressed={view === "list"} aria-label="List view" onClick={() => setView("list")}><List size={15} aria-hidden="true" /></button>
              <button type="button" aria-pressed={view === "grid"} aria-label="Grid view" onClick={() => setView("grid")}><Grid2X2 size={15} aria-hidden="true" /></button>
            </div>
          </div>
        </header>

        {query.isPending && <div className={styles["clients-panel-body"]}><LoadingSkeleton rows={6} label="Loading clients" /></div>}
        {failure && failure.kind !== "cancelled" && (
          <div className={styles["clients-panel-body"]}>
            {failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} /> : <ErrorPanel title="Clients could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
          </div>
        )}
        {data && view === "list" && (
          <table className={styles["clients-table"]}>
            <thead>
              <tr><th scope="col">Client</th><th scope="col">Requirements</th><th scope="col">Locations</th><th scope="col">Account owner</th><th scope="col">Empanelment</th></tr>
            </thead>
            <tbody>
              {data.items.length === 0 && (
                <tr>
                  <td className={styles["clients-empty"]} colSpan={5}>{term ? "No clients match your search." : "No client accounts have been added yet."}</td>
                </tr>
              )}
              {data.items.map((row) => {
                const locations = uniqueLocations(row.operatingLocations);
                return (
                  <tr key={row.id}>
                    <td data-label="Client">
                      <div className={styles["clients-name-cell"]}>
                        <span className={styles["clients-initials"]} aria-hidden="true">{initialsOf(row.companyName)}</span>
                        <div>
                          <Link className={styles["clients-link"]} href={`/sales-crm/clients/${row.id}`}>{row.companyName}</Link>
                          <div className={styles["clients-muted"]}>{row.industry || "Industry not specified"} · {row.status}</div>
                        </div>
                      </div>
                    </td>
                    <td data-label="Requirements"><span className={styles["clients-chip"]}>{row.requirementCount} {row.requirementCount === 1 ? "requirement" : "requirements"}</span></td>
                    <td data-label="Locations">
                      <div className={styles["clients-tags"]}>
                        {locations.slice(0, 2).map((location) => <span className={styles["clients-tag"]} key={location}>{location}</span>)}
                        {locations.length === 0 && <span className={styles["clients-muted"]}>–</span>}
                        {locations.length > 2 && <button type="button" className={styles["clients-link-button"]} onClick={() => setLocationsFor(row)}>+{locations.length - 2} more</button>}
                      </div>
                    </td>
                    <td data-label="Account owner">{personName(row.owner, "Unassigned")}</td>
                    <td data-label="Empanelment">{row.empanelledAt ? formatDate(row.empanelledAt) : <span className={`${styles["clients-chip"]} ${styles["clients-chip-warning"]}`}>Pending first fulfilment</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {data && data.items.length === 0 && view === "grid" && (
          <div className={styles["clients-empty"]}>{term ? "No clients match your search." : "No client accounts have been added yet."}</div>
        )}
        {data && data.items.length > 0 && view === "grid" && (
          <div className={styles["clients-card-grid"]}>
            {data.items.map((row) => (
              <article className={styles["clients-card"]} key={row.id}>
                <div className={styles["clients-card-heading"]}>
                  <span className={styles["clients-initials"]} aria-hidden="true">{initialsOf(row.companyName)}</span>
                  <div>
                    <strong>{row.companyName}</strong>
                    <span className={styles["clients-muted"]}>{row.industry || "Industry not specified"}</span>
                  </div>
                </div>
                <div className={styles["clients-card-metrics"]}>
                  <span>Status: <b>{row.empanelledAt ? "Empanelled" : row.status}</b></span>
                  <span>Requirements: <b>{row.requirementCount}</b></span>
                  <span>Owner: <b>{personName(row.owner, "Unassigned")}</b></span>
                  <span>Empanelled: <b>{row.empanelledAt ? formatDate(row.empanelledAt) : "Pending"}</b></span>
                </div>
                <div className={styles["clients-card-footer"]}>
                  <span><MapPin size={13} aria-hidden="true" /> {uniqueLocations(row.operatingLocations).join(", ") || "No locations"}</span>
                  <Link className={styles["clients-link"]} href={`/sales-crm/clients/${row.id}`}>View profile</Link>
                </div>
              </article>
            ))}
          </div>
        )}
        {data && data.total > PAGE_SIZE && (
          <div className={styles["clients-pager"]}>
            <span aria-live="polite">Page {page} of {pageCount} · {data.total} clients</span>
            <div className={styles["clients-pager-buttons"]}>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: Math.max(1, page - 1) })} disabled={page <= 1}>Previous</button>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: Math.min(pageCount, page + 1) })} disabled={page >= pageCount}>Next</button>
            </div>
          </div>
        )}
      </section>

      {creating && <ClientForm onClose={() => setCreating(false)} onSaved={created} />}
      {locationsFor && <ClientLocationsDialog locations={locationsFor.operatingLocations} onClose={() => setLocationsFor(null)} />}
    </div>
  );
}
