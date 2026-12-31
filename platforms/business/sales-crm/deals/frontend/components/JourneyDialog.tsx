"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ErrorPanel, LoadingSkeleton, classifyCrmError, type JourneyRow } from "@apex/sales-crm-shared";
import { salesCrmJourneyApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { dateText, daysText, eventTitle, stageLabel } from "../lib/journey-text";
import deal from "../styles/deals.module.css";
import styles from "../styles/journey.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/** One client from lead to payment: the next step and its owner on top, then one timeline, newest first. */
export default function JourneyDialog({ row, userId, onClose }: { row: JourneyRow; userId: string; onClose: () => void }) {
  const query = useQuery({
    queryKey: ["sales-crm", "journey", userId, row.kind, row.id],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmJourneyApi.detail(row.kind, row.id, signal),
  });
  const data = query.data;
  const next = data?.nextStep;
  const waiting = data?.stages.find((cell) => cell.stage === data.current)?.days ?? null;

  return (
    <CrmDialog
      id="journey-detail"
      kind="info"
      title={row.company ?? "Unknown client"}
      subtitle={row.title ?? undefined}
      onClose={onClose}
      requiredAction="leads.view"
      footer={
        <>
          {data && !data.partial && data.leadId && <Link className={deal["deal-link"]} href={`/sales-crm/leads?leadId=${encodeURIComponent(data.leadId)}`}>Open lead</Link>}
          {data?.project && <Link className={deal["deal-link"]} href={`/projects/${encodeURIComponent(data.project.id)}`}>Open project</Link>}
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Close</button>
        </>
      }
    >
      {query.isPending && <LoadingSkeleton rows={5} label="Loading the client journey" />}
      {query.isError && <ErrorPanel title="The client journey could not be loaded" message={classifyCrmError(query.error).message} onRetry={() => void query.refetch()} />}
      {data && (
        <div className={styles.detail}>
          {data.partial ? (
            <p className={`${ui["ui-notice"]} ${ui["ui-notice-info"]}`}>Part of this journey belongs to a lead you cannot open, so only the requirement is shown.</p>
          ) : (
            <section className={styles.next} aria-label="Next step">
              <h3>Next step</h3>
              {next ? (
                <>
                  <p className={styles["next-text"]}>{next.text}</p>
                  <p className={deal["deal-muted"]}>
                    {next.overdue && <span className={styles.stuck}>Overdue</span>} Due {dateText(next.dueAt)} · Owner: {next.owner?.name ?? "—"}
                  </p>
                </>
              ) : <p className={styles["next-text"]}>No next step</p>}
            </section>
          )}
          <p className={deal["deal-muted"]}>
            Now at {stageLabel(data.current)}{waiting !== null && `, ${waiting === 0 ? "since today" : `for ${daysText(waiting)}`}`} {data.stuck && <span className={styles.stuck}>Stuck</span>}
          </p>
          <ol className={styles.timeline}>
            {data.timeline.map((event, index) => (
              <li key={`${event.at}-${index}`} className={event.kind === "stage" ? styles.milestone : undefined}>
                <div><strong>{eventTitle(event)}</strong> <span className={deal["deal-muted"]}>{dateText(event.at)}{event.by?.name && ` · ${event.by.name}`}</span></div>
                {event.kind === "activity" && event.note && <p>{event.note}</p>}
              </li>
            ))}
          </ol>
          {data.truncated && <p className={deal["deal-muted"]}>Older entries are not shown here. Open the lead to see them all.</p>}
        </div>
      )}
    </CrmDialog>
  );
}
