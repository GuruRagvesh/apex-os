"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, Mail, MapPin, Pencil, Phone, Plus } from "lucide-react";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, NotFoundPanel, classifyCrmError, useAuth, type TrainerDetail as TrainerDetailData } from "@apex/sales-crm-shared";
import { salesCrmTrainersApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { formatDate, formatDateTime, initialsOf, personName } from "@apex/sales-crm-shared/lib/crm-format";
import TrainerProfileDialog from "../components/TrainerProfileDialog";
import { TrainerActivityDialog, TrainerDocumentLinkDialog, TrainerFeedbackDialog, TrainerTagsDialog } from "../components/TrainerDialogs";
import TrainerRequirementsTab from "../components/TrainerRequirementsTab";
import { RateText } from "../components/RateText";
import { NOT_RECORDED, availabilityLabel, availabilityTone, documentCategoryLabel, experienceText, ratingText, sizeText, trainerName } from "../lib/trainer-view";
import styles from "../styles/trainers.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

type Tab = "activity" | "requirements" | "feedback" | "documents";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "activity", label: "Activity" },
  { id: "requirements", label: "Requirements" },
  { id: "feedback", label: "Feedback" },
  { id: "documents", label: "Documents" },
];
type Dialog = null | "edit" | "activity" | "feedback" | "document" | { tags: string; items: readonly string[] };
const TAG_PREVIEW = 6;

/** A profile value, or the neutral "Not recorded" when there is none. */
function Recorded({ value }: { value: string | null | undefined }) {
  return value && value.trim() ? <>{value}</> : <span className={styles["trainers-muted"]}>{NOT_RECORDED}</span>;
}
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className={styles["trainers-fact"]}><dt>{label}</dt><dd>{children}</dd></div>;
}

export default function TrainerDetail() {
  const { user } = useAuth();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const userId = user?.id ?? "";
  // Keyed by person and trainer: an account switch or a different trainer drops every open dialog and draft.
  return <TrainerDetailContent key={`${userId}:${id}`} userId={userId} id={id} />;
}

function TagBlock({ title, tags, onShowAll }: { title: string; tags: readonly string[]; onShowAll: (title: string, tags: readonly string[]) => void }) {
  return (
    <section className={styles["trainers-aside-section"]}>
      <h3><span>{title}</span>{tags.length > TAG_PREVIEW && <button type="button" className={styles["trainers-link-button"]} onClick={() => onShowAll(title, tags)}>Show all ({tags.length})</button>}</h3>
      {tags.length === 0 ? <span className={styles["trainers-muted"]}>Not recorded</span> : (
        <div className={styles["trainers-tags"]}>
          {tags.slice(0, TAG_PREVIEW).map((tag) => <span key={tag} className={styles["trainers-tag"]}>{tag}</span>)}
          {tags.length > TAG_PREVIEW && <span className={styles["trainers-tag"]}>+{tags.length - TAG_PREVIEW}</span>}
        </div>
      )}
    </section>
  );
}

function TrainerDetailContent({ userId, id }: { userId: string; id: string }) {
  const qc = useQueryClient();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canView = actions.includes("trainers.view");
  const canActivity = actions.includes("leads.activity.create");
  const canFeedback = actions.includes("requirements.manage");
  const canManage = actions.includes("trainers.manage");

  const [tab, setTab] = useState<Tab>("activity");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [editNotice, setEditNotice] = useState("");
  const [notice, setNotice] = useState("");
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ activity: null, requirements: null, feedback: null, documents: null });

  const query = useQuery({
    queryKey: ["sales-crm", "trainer", userId, id],
    enabled: Boolean(userId) && Boolean(id) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmTrainersApi.get(id, signal),
  });

  if (!canView) return <div className={styles["trainers-page"]}><ForbiddenPanel title="Trainers are not part of your Sales CRM access" message="Ask your manager or an administrator if you need to see trainer profiles." /></div>;

  const back = <Link className={styles["trainers-back-link"]} href="/sales-crm/trainers"><ArrowLeft size={14} aria-hidden="true" /> Back to trainers</Link>;
  if (query.isPending) return <div className={styles["trainers-page"]}>{back}<LoadingSkeleton rows={8} label="Loading trainer" /></div>;
  if (query.isError) {
    const failure = classifyCrmError(query.error);
    if (failure.kind === "cancelled") return <div className={styles["trainers-page"]}>{back}<LoadingSkeleton rows={8} label="Loading trainer" /></div>;
    return (
      <div className={styles["trainers-page"]}>
        {back}
        {failure.kind === "not-found" ? <NotFoundPanel title="Trainer not found" message="This trainer doesn't exist or you can't see it." />
          : failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} />
          : <ErrorPanel title="The trainer could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
      </div>
    );
  }

  const trainer: TrainerDetailData = query.data;
  const name = trainerName(trainer);
  const reload = () => qc.invalidateQueries({ queryKey: ["sales-crm", "trainer", userId, id] });
  const afterChange = (message: string) => { setDialog(null); setNotice(message); void reload(); };
  const canEdit = canManage && trainer.access?.canEdit === true;
  const counts: Record<Tab, number | null> = { activity: trainer.activities.length, requirements: null, feedback: trainer.feedback.length, documents: trainer.documents.length };
  const showTags = (title: string, items: readonly string[]) => setDialog({ tags: title, items });

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = TABS[(index + step + TABS.length) % TABS.length].id;
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className={styles["trainers-page"]}>
      <div className={styles["trainers-header"]}>{back}</div>
      {notice && <div role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]} ${styles["trainers-notice"]}`}>{notice}</div>}

      <div className={styles["trainers-detail-grid"]}>
        <aside className={`${styles["trainers-panel"]} ${styles["trainers-aside"]}`} aria-label="Trainer profile">
          <div className={styles["trainers-identity"]}>
            <div className={styles["trainers-item-head"]}>
              <span className={`${styles["trainers-chip"]} ${styles[`trainers-chip-${availabilityTone(trainer.availability)}`]}`}>{availabilityLabel(trainer.availability)}</span>
              {canEdit && (
                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={() => { setEditNotice(""); setDialog("edit"); }}>
                  <Pencil size={14} aria-hidden="true" /> Edit
                </button>
              )}
            </div>
            <span className={styles["trainers-initials"]} aria-hidden="true">{initialsOf(name)}</span>
            <h1>{name}</h1>
            <div className={styles["trainers-muted"]}>{trainer.trainerCode || "Trainer profile"} · {trainer.status}</div>
            <div className={styles["trainers-rating"]}>{ratingText(trainer.averageRating, trainer.stats.feedbackCount)}</div>
          </div>

          <section className={styles["trainers-aside-section"]}>
            <h3><span>Contact</span></h3>
            <div className={styles["trainers-contact-line"]}><Mail size={14} aria-hidden="true" /><span><Recorded value={trainer.email} /></span></div>
            <div className={styles["trainers-contact-line"]}><Phone size={14} aria-hidden="true" /><span><Recorded value={trainer.phone} /></span></div>
            <div className={styles["trainers-contact-line"]}><MapPin size={14} aria-hidden="true" /><span><Recorded value={trainer.location} /></span></div>
          </section>

          <section className={styles["trainers-aside-section"]}>
            <h3><span>Experience and rate</span></h3>
            <dl className={styles["trainers-facts"]}>
              <Fact label="Experience">{trainer.experienceYears === null ? <Recorded value={null} /> : <>{experienceText(trainer.experienceYears)}{trainer.trainingExperienceYears !== null ? ` · ${trainer.trainingExperienceYears}+ years training` : ""}</>}</Fact>
              <Fact label="Education"><Recorded value={trainer.education} /></Fact>
              <Fact label="Daily rate"><RateText canViewRate={trainer.canViewRate} dailyRate={trainer.dailyRate} /></Fact>
              <Fact label="Available from"><Recorded value={trainer.availableFrom ? formatDate(trainer.availableFrom) : null} /></Fact>
            </dl>
          </section>

          <TagBlock title="Technologies" tags={trainer.technologies} onShowAll={showTags} />
          <TagBlock title="Training topics" tags={trainer.trainingTopics} onShowAll={showTags} />
          <TagBlock title="Certifications" tags={trainer.certifications} onShowAll={showTags} />
          <TagBlock title="Delivery modes" tags={trainer.deliveryModes} onShowAll={showTags} />
          <TagBlock title="Preferred locations" tags={trainer.preferredLocations} onShowAll={showTags} />
          <TagBlock title="Previous clients" tags={trainer.previousClients} onShowAll={showTags} />

          <section className={styles["trainers-aside-section"]}>
            <h3><span>Empanelled clients ({trainer.clients.length})</span></h3>
            {trainer.clients.length === 0 ? <span className={styles["trainers-muted"]}>None</span> : (
              <ul className={styles["trainers-list"]}>
                {trainer.clients.map((mapping) => (
                  <li key={mapping.id}>{actions.includes("clients.view") ? <Link className={styles["trainers-link"]} href={`/sales-crm/clients/${mapping.client.id}`}>{mapping.client.companyName}</Link> : mapping.client.companyName}</li>
                ))}
              </ul>
            )}
          </section>

          <section className={styles["trainers-aside-section"]}>
            <h3><span>Owner</span></h3>
            <strong>{personName(trainer.owner, "Unassigned")}</strong>
          </section>
        </aside>

        <main className={styles["trainers-panel"]}>
          <div className={styles["trainers-tabs"]} role="tablist" aria-label="Trainer sections">
            {TABS.map((item, index) => (
              <button
                key={item.id}
                ref={(node) => { tabRefs.current[item.id] = node; }}
                type="button"
                role="tab"
                id={`trainer-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={`trainer-panel-${item.id}`}
                tabIndex={tab === item.id ? 0 : -1}
                className={styles["trainers-tab"]}
                onClick={() => setTab(item.id)}
                onKeyDown={(event) => onTabKey(event, index)}
              >
                {item.label}{counts[item.id] !== null && <span className={styles["trainers-tab-count"]}>({counts[item.id]})</span>}
              </button>
            ))}
          </div>

          <div className={styles["trainers-panel-body"]} role="tabpanel" id={`trainer-panel-${tab}`} aria-labelledby={`trainer-tab-${tab}`}>
            {tab === "activity" && (
              <div>
                <div className={styles["trainers-section-head"]}>
                  <h2>Activity</h2>
                  {canActivity && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setDialog("activity")}><Plus size={16} aria-hidden="true" /> Log activity</button>}
                </div>
                {trainer.activities.length === 0 ? <p className={styles["trainers-empty"]}>No activity has been logged for this trainer.</p> : (
                  <ul className={styles["trainers-list"]}>
                    {trainer.activities.map((activity) => (
                      <li key={activity.id} className={styles["trainers-item"]}>
                        <div className={styles["trainers-item-head"]}><strong>{activity.activityType}</strong><span className={styles["trainers-muted"]}>{formatDateTime(activity.occurredAt)}</span></div>
                        <div className={styles["trainers-item-body"]}>{activity.comment}</div>
                        <div className={styles["trainers-muted"]}>By {personName(activity.createdBy)}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {tab === "requirements" && <TrainerRequirementsTab trainerId={trainer.id} userId={userId} />}

            {tab === "feedback" && (
              <div>
                <div className={styles["trainers-section-head"]}>
                  <h2>Feedback</h2>
                  {canFeedback && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setDialog("feedback")}><Plus size={16} aria-hidden="true" /> Add feedback</button>}
                </div>
                <p className={styles["trainers-rating"]}>{ratingText(trainer.averageRating, trainer.stats.feedbackCount)}</p>
                {trainer.feedback.length === 0 ? <p className={styles["trainers-empty"]}>No feedback has been recorded for this trainer.</p> : (
                  <ul className={styles["trainers-list"]}>
                    {trainer.feedback.map((row) => (
                      <li key={row.id} className={styles["trainers-item"]}>
                        <div className={styles["trainers-item-head"]}><strong>{row.rating} out of 5</strong><span className={styles["trainers-muted"]}>{formatDateTime(row.createdAt)}</span></div>
                        {row.comment && <div className={styles["trainers-item-body"]}>{row.comment}</div>}
                        <div className={styles["trainers-muted"]}>By {personName(row.createdBy)}{row.requirementId ? " · Linked to a requirement" : ""}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {tab === "documents" && (
              <div>
                <div className={styles["trainers-section-head"]}>
                  <h2>Documents</h2>
                  {canEdit && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setDialog("document")}><Plus size={16} aria-hidden="true" /> Add document link</button>}
                </div>
                <p className={styles["trainers-hint"]}>Documents are links to files stored elsewhere. Identity and contract documents are shown only to people who manage trainers.</p>
                {trainer.documents.length === 0 ? <p className={styles["trainers-empty"]}>No documents are linked to this trainer.</p> : (
                  <ul className={styles["trainers-list"]}>
                    {trainer.documents.map((document) => (
                      <li key={document.id} className={styles["trainers-item"]}>
                        <div className={styles["trainers-item-head"]}>
                          <strong>{documentCategoryLabel(document.category)} · version {document.version}</strong>
                          <span className={styles["trainers-chip"]}>{document.status.toLowerCase()}</span>
                        </div>
                        <div className={styles["trainers-doc-link"]}>
                          {document.url ? (
                            <a className={styles["trainers-link"]} href={document.url} target="_blank" rel="noreferrer noopener">{document.fileName} <ExternalLink size={12} aria-hidden="true" /><span className={styles["trainers-sr-only"]}> (opens in a new tab)</span></a>
                          ) : document.fileName}
                        </div>
                        <div className={styles["trainers-muted"]}>Added {formatDate(document.createdAt)}{sizeText(document.sizeBytes) ? ` · ${sizeText(document.sizeBytes)}` : ""}</div>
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
        <TrainerProfileDialog
          key={trainer.updatedAt}
          trainer={trainer}
          notice={editNotice}
          onClose={() => setDialog(null)}
          onSaved={() => afterChange("Trainer updated.")}
          onStale={(message) => { setEditNotice(`${message} The form below shows the latest saved version.`); void reload(); }}
        />
      )}
      {dialog === "activity" && <TrainerActivityDialog trainerId={trainer.id} onClose={() => setDialog(null)} onSaved={() => { setTab("activity"); afterChange("Activity logged."); }} />}
      {dialog === "feedback" && <TrainerFeedbackDialog trainerId={trainer.id} trainerLabel={name} onClose={() => setDialog(null)} onSaved={() => { setTab("feedback"); afterChange("Feedback added."); }} />}
      {dialog === "document" && <TrainerDocumentLinkDialog trainerId={trainer.id} onClose={() => setDialog(null)} onSaved={() => { setTab("documents"); afterChange("Document link added."); }} />}
      {dialog !== null && typeof dialog === "object" && <TrainerTagsDialog title={dialog.tags} tags={dialog.items} onClose={() => setDialog(null)} />}
    </div>
  );
}
