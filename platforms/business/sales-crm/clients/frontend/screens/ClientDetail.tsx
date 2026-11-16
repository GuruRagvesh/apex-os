"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BriefcaseBusiness, Cpu, ExternalLink, Home, Link as LinkIcon, Mail, MapPin, Pencil, Phone, Plus, UserRound } from "lucide-react";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, NotFoundPanel, classifyCrmError, useAuth, type ClientDetail as ClientDetailData, type ClientFollowup } from "@apex/sales-crm-shared";
import { salesCrmClientsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { NewRequirementDialog } from "@apex/sales-crm-requirements";
import ClientActivityDialog from "../components/ClientActivityDialog";
import ClientEditDialog from "../components/ClientEditDialog";
import ClientFollowupCompleteDialog from "../components/ClientFollowupCompleteDialog";
import ClientFollowupDialog from "../components/ClientFollowupDialog";
import { ClientContactsDialog, ClientLocationsDialog, ClientTrainersDialog } from "../components/ClientInfoDialogs";
import ClientNoteDialog from "../components/ClientNoteDialog";
import ClientRequirementsTab from "../components/ClientRequirementsTab";
import { contactName, formatDate, formatDateTime, formatMoney, initialsOf, personName, uniqueLocations } from "../lib/client-view";
import styles from "../styles/clients.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

type Tab = "requirements" | "activity" | "followups" | "notes";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "requirements", label: "Requirements" },
  { id: "activity", label: "Activity" },
  { id: "followups", label: "Follow-ups" },
  { id: "notes", label: "Notes" },
];
type Dialog = null | "edit" | "activity" | "note" | "followup" | "contacts" | "trainers" | "locations" | "requirement";

export default function ClientDetail() {
  const { user } = useAuth();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const userId = user?.id ?? "";
  // Keyed by person and client: an account switch or a different client drops every open dialog and draft.
  return <ClientDetailContent key={`${userId}:${id}`} userId={userId} id={id} />;
}

function ClientDetailContent({ userId, id }: { userId: string; id: string }) {
  const qc = useQueryClient();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canView = actions.includes("clients.view");
  const canActivity = actions.includes("leads.activity.create");
  const canFollowup = actions.includes("followups.manage");
  const canManage = actions.includes("clients.manage");
  // Starting a requirement needs the requirements action; the server also checks that the client is in the person's scope.
  const canStartRequirement = actions.includes("requirements.manage");

  const [tab, setTab] = useState<Tab>("requirements");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [completing, setCompleting] = useState<ClientFollowup | null>(null);
  const [editNotice, setEditNotice] = useState("");
  const [notice, setNotice] = useState("");
  const [createdRequirement, setCreatedRequirement] = useState<{ id: string; title: string } | null>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ requirements: null, activity: null, followups: null, notes: null });

  const queryKey = ["sales-crm", "client", userId, id] as const;
  const query = useQuery({
    queryKey,
    enabled: Boolean(userId) && Boolean(id) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmClientsApi.get(id, signal),
  });

  if (!canView) return <div className={styles["clients-page"]}><ForbiddenPanel title="Clients are not part of your Sales CRM access" message="Ask your manager or an administrator if you need to see client accounts." /></div>;

  const back = <Link className={styles["clients-link"]} href="/sales-crm/clients"><ArrowLeft size={14} aria-hidden="true" /> Back to clients</Link>;
  if (query.isPending) return <div className={styles["clients-page"]}>{back}<LoadingSkeleton rows={8} label="Loading client" /></div>;
  if (query.isError) {
    const failure = classifyCrmError(query.error);
    if (failure.kind === "cancelled") return <div className={styles["clients-page"]}>{back}<LoadingSkeleton rows={8} label="Loading client" /></div>;
    return (
      <div className={styles["clients-page"]}>
        {back}
        {failure.kind === "not-found" ? <NotFoundPanel title="Client not found" message="This client doesn't exist or you can't see it." />
          : failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} />
          : <ErrorPanel title="The client could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
      </div>
    );
  }

  const client: ClientDetailData = query.data;
  const reload = () => qc.invalidateQueries({ queryKey: ["sales-crm", "client", userId, id] });
  const afterChange = (message: string) => { setDialog(null); setCompleting(null); setCreatedRequirement(null); setNotice(message); void reload(); };
  const requirementCreated = (created: { id: string; title: string }) => {
    setDialog(null);
    setTab("requirements");
    setNotice("");
    setCreatedRequirement({ id: created.id, title: created.title });
    void reload();
    void qc.invalidateQueries({ queryKey: ["sales-crm", "client-requirements"] });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "requirements"] });
  };
  const canEdit = canManage && client.access?.canEdit === true;
  const primary = client.contacts.find((contact) => contact.isPrimary) ?? client.contacts[0];
  const locations = uniqueLocations(client.operatingLocations);
  const counts: Record<Tab, number | null> = { requirements: null, activity: client.activities.length, followups: client.followups.length, notes: client.notes.length };

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = TABS[(index + step + TABS.length) % TABS.length].id;
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className={styles["clients-page"]}>
      <div className={styles["clients-header"]}>{back}</div>
      {notice && <div role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]} ${styles["clients-notice"]}`}>{notice}</div>}
      {createdRequirement && <div role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]} ${styles["clients-notice"]}`}>{createdRequirement.title} was created. <Link className={styles["clients-link"]} href={`/sales-crm/requirements-sourcing/${createdRequirement.id}`}>Open the requirement</Link></div>}

      <div className={styles["clients-detail-grid"]}>
        <aside className={`${styles["clients-panel"]} ${styles["clients-aside"]}`} aria-label="Client profile">
          <div className={styles["clients-identity"]}>
            <div className={styles["clients-item-head"]}>
              <span className={`${styles["clients-chip"]} ${styles["clients-chip-success"]}`}>{client.status}</span>
              {canStartRequirement && (
                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]}`} onClick={() => setDialog("requirement")}>
                  <Plus size={14} aria-hidden="true" /> New requirement
                </button>
              )}
              {canEdit && (
                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={() => { setEditNotice(""); setDialog("edit"); }}>
                  <Pencil size={14} aria-hidden="true" /> Edit
                </button>
              )}
            </div>
            <span className={styles["clients-initials"]} aria-hidden="true">{initialsOf(client.companyName)}</span>
            <h1>{client.companyName}</h1>
            <div className={styles["clients-muted"]}>{client.clientCode || "Client account"} · {client.classification || "Unclassified"}</div>
          </div>

          <section className={styles["clients-aside-section"]}>
            <h3><span><UserRound size={13} aria-hidden="true" /> Primary contact</span><button type="button" className={styles["clients-link-button"]} onClick={() => setDialog("contacts")}>Show all ({client.contacts.length})</button></h3>
            <div className={styles["clients-aside-line"]}><strong>{contactName(primary) || "–"}</strong>{primary?.isPrimary && <span className={styles["clients-chip"]}>Primary</span>}</div>
            <div className={styles["clients-muted"]}>{primary?.designation || "Contact"}</div>
            <div className={styles["clients-aside-line"]}><Phone size={12} aria-hidden="true" /> {primary?.phone || "–"}</div>
            <div className={styles["clients-aside-line"]}><Mail size={12} aria-hidden="true" /> {primary?.email || "–"}</div>
          </section>

          <section className={styles["clients-aside-section"]}>
            <h3><span><BriefcaseBusiness size={13} aria-hidden="true" /> Empanelled trainers ({client.trainers.length})</span><button type="button" className={styles["clients-link-button"]} onClick={() => setDialog("trainers")}>Show all</button></h3>
            {client.trainers.length ? <div>{client.trainers[0].trainer.firstName} {client.trainers[0].trainer.lastName}{client.trainers.length > 1 ? ` and ${client.trainers.length - 1} more` : ""}</div> : <span className={styles["clients-muted"]}>No empanelled trainers</span>}
          </section>

          <section className={styles["clients-aside-section"]}>
            <h3><span><Cpu size={13} aria-hidden="true" /> Industry</span></h3>
            <strong>{client.industry || "–"}</strong>
          </section>

          <section className={styles["clients-aside-section"]}>
            <h3><span><MapPin size={13} aria-hidden="true" /> Location</span>{locations.length > 1 && <button type="button" className={styles["clients-link-button"]} onClick={() => setDialog("locations")}>+{locations.length - 1} more</button>}</h3>
            <strong>{locations[0] || "–"}</strong>
          </section>

          <section className={styles["clients-aside-section"]}>
            <h3><span><LinkIcon size={13} aria-hidden="true" /> Website</span></h3>
            {client.website ? <a className={styles["clients-link"]} href={client.website} target="_blank" rel="noreferrer noopener">{client.website} <ExternalLink size={12} aria-hidden="true" /><span className={styles["clients-sr-only"]}> (opens in a new tab)</span></a> : <strong>–</strong>}
          </section>

          <section className={styles["clients-aside-section"]}>
            <h3><span><Home size={13} aria-hidden="true" /> Commercial</span></h3>
            <div className={styles["clients-aside-line"]}><span>Payment terms:</span>{client.paymentTerms === null ? <span className={styles["clients-hidden"]}>Hidden</span> : <strong>{client.paymentTerms || "–"}</strong>}</div>
            <div className={styles["clients-aside-line"]}><span>Logistics value:</span>{client.logisticsValue === null ? <span className={styles["clients-hidden"]}>Hidden</span> : <strong>{formatMoney(client.logisticsValue)}</strong>}</div>
          </section>

          <section className={styles["clients-aside-section"]}>
            <h3><span><UserRound size={13} aria-hidden="true" /> Account owner</span></h3>
            <strong>{personName(client.owner, "Unassigned")}</strong>
          </section>
        </aside>

        <main className={styles["clients-panel"]}>
          <div className={styles["clients-tabs"]} role="tablist" aria-label="Client sections">
            {TABS.map((item, index) => (
              <button
                key={item.id}
                ref={(node) => { tabRefs.current[item.id] = node; }}
                type="button"
                role="tab"
                id={`client-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={`client-panel-${item.id}`}
                tabIndex={tab === item.id ? 0 : -1}
                className={styles["clients-tab"]}
                onClick={() => setTab(item.id)}
                onKeyDown={(event) => onTabKey(event, index)}
              >
                {item.label}{counts[item.id] !== null && <span className={styles["clients-tab-count"]}>({counts[item.id]})</span>}
              </button>
            ))}
          </div>

          <div className={styles["clients-panel-body"]} role="tabpanel" id={`client-panel-${tab}`} aria-labelledby={`client-tab-${tab}`}>
            {tab === "requirements" && <ClientRequirementsTab clientId={client.id} userId={userId} />}

            {tab === "activity" && (
              <div>
                <div className={styles["clients-section-head"]}>
                  <h2>Activity</h2>
                  {canActivity && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setDialog("activity")}><Plus size={16} aria-hidden="true" /> Log activity</button>}
                </div>
                {client.activities.length === 0 ? <p className={styles["clients-empty"]}>No activity has been logged for this client.</p> : (
                  <ul className={styles["clients-list"]}>
                    {client.activities.map((activity) => (
                      <li key={activity.id} className={styles["clients-item"]}>
                        <div className={styles["clients-item-head"]}><strong>{activity.activityType}</strong><span className={styles["clients-muted"]}>{formatDateTime(activity.occurredAt)}</span></div>
                        <div className={styles["clients-item-body"]}>{activity.comment}</div>
                        <div className={styles["clients-muted"]}>By {personName(activity.createdBy)}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {tab === "followups" && (
              <div>
                <div className={styles["clients-section-head"]}>
                  <h2>Follow-ups</h2>
                  {canFollowup && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setDialog("followup")}><Plus size={16} aria-hidden="true" /> Schedule follow-up</button>}
                </div>
                {client.followups.length === 0 ? <p className={styles["clients-empty"]}>No follow-ups are scheduled for this client.</p> : (
                  <ul className={styles["clients-list"]}>
                    {client.followups.map((followup) => (
                      <li key={followup.id} className={styles["clients-item"]}>
                        <div className={styles["clients-item-head"]}>
                          <strong>{followup.type}: {followup.nextAction}</strong>
                          <span className={`${styles["clients-chip"]} ${followup.status === "Completed" ? styles["clients-chip-success"] : followup.isOverdue ? styles["clients-chip-danger"] : styles["clients-chip-warning"]}`}>
                            {followup.status === "Completed" ? "Completed" : followup.isOverdue ? "Overdue" : "Pending"}
                          </span>
                        </div>
                        <div className={styles["clients-muted"]}>Due {formatDateTime(followup.dueAt)} · Created by {personName(followup.createdBy)}</div>
                        {followup.comment && <div className={styles["clients-item-body"]}>{followup.comment}</div>}
                        {followup.status === "Completed" && followup.completedAt && <div className={styles["clients-muted"]}>Completed {formatDateTime(followup.completedAt)}</div>}
                        {followup.status === "Pending" && canFollowup && (
                          <div className={styles["clients-item-actions"]}>
                            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} aria-label={`Complete follow-up: ${followup.nextAction}`} onClick={() => setCompleting(followup)}>Complete</button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {tab === "notes" && (
              <div>
                <div className={styles["clients-section-head"]}>
                  <h2>Notes</h2>
                  {canActivity && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setDialog("note")}><Plus size={16} aria-hidden="true" /> Add note</button>}
                </div>
                {client.notes.length === 0 ? <p className={styles["clients-empty"]}>There are no notes you can see for this client.</p> : (
                  <ul className={styles["clients-list"]}>
                    {client.notes.map((note) => (
                      <li key={note.id} className={styles["clients-item"]}>
                        <div className={styles["clients-item-head"]}>
                          <strong>{note.category || "Note"}</strong>
                          <span className={styles["clients-chip"]}>{note.visibility === "OWNER" ? "Private" : "Shared"}</span>
                        </div>
                        <div className={styles["clients-item-body"]}>{note.body}</div>
                        <div className={styles["clients-muted"]}>By {personName(note.createdBy)} · {formatDateTime(note.createdAt)}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {dialog === "edit" && canEdit && (
        <ClientEditDialog
          key={client.updatedAt}
          client={client}
          notice={editNotice}
          onClose={() => setDialog(null)}
          onSaved={() => afterChange("Client updated.")}
          onStale={(message) => { setEditNotice(`${message} The form below shows the latest saved version.`); void reload(); }}
        />
      )}
      {dialog === "requirement" && canStartRequirement && <NewRequirementDialog client={{ id: client.id, companyName: client.companyName }} onClose={() => setDialog(null)} onCreated={requirementCreated} />}
      {dialog === "activity" && <ClientActivityDialog clientId={client.id} onClose={() => setDialog(null)} onSaved={() => { setTab("activity"); afterChange("Activity logged."); }} />}
      {dialog === "note" && <ClientNoteDialog clientId={client.id} onClose={() => setDialog(null)} onSaved={() => { setTab("notes"); afterChange("Note added."); }} />}
      {dialog === "followup" && <ClientFollowupDialog clientId={client.id} onClose={() => setDialog(null)} onSaved={() => { setTab("followups"); afterChange("Follow-up scheduled."); }} />}
      {completing && (
        <ClientFollowupCompleteDialog
          clientId={client.id}
          followup={completing}
          onClose={() => setCompleting(null)}
          onSaved={() => { setTab("followups"); afterChange("Follow-up completed."); }}
          onConflict={(message) => afterChange(message)}
        />
      )}
      {dialog === "contacts" && <ClientContactsDialog clientId={client.id} userId={userId} onClose={() => setDialog(null)} />}
      {dialog === "trainers" && <ClientTrainersDialog trainers={client.trainers} onClose={() => setDialog(null)} />}
      {dialog === "locations" && <ClientLocationsDialog locations={client.operatingLocations} onClose={() => setDialog(null)} />}
    </div>
  );
}
