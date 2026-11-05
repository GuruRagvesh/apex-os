"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, classifyCrmError, useAuth, type OwnershipTransferRequest } from "@apex/sales-crm-shared";
import { salesCrmOwnershipApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { ownershipDecisionState } from "../api/ownership-logic";
import OwnershipDecisionDialog from "./OwnershipDecisionDialog";
import styles from "../styles/leads.module.css";

const STATUS_CLASS: Record<string, string> = { PENDING: "pending", APPROVED: "approved", REJECTED: "rejected" };
const STATUS_LABEL: Record<string, string> = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };
const NOTICE_MS = 5000;

function DecisionIcon({ decision }: { decision: string }) {
  if (decision === "APPROVED") return <CheckCircle2 size={13} aria-hidden="true" />;
  if (decision === "REJECTED") return <XCircle size={13} aria-hidden="true" />;
  return <Clock size={13} aria-hidden="true" />;
}

const when = (value?: string | null) => (value ? new Date(value).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

interface OwnershipPipelineProps {
  /** A decision may have moved a lead: the screen reloads the lists and any open lead. */
  onLeadsChanged?: () => void;
  /** Open the lead a request is about. */
  onOpenLead?: (leadId: string) => void;
}

/**
 * Ownership approval pipeline (port of the standalone CRM's OwnershipPipeline). Lists the requests the server
 * says this person may see; assigned approvers (and an administrator override) can approve or reject with an
 * optional comment through a dialog instead of the source's window.prompt.
 */
export default function OwnershipPipeline({ onLeadsChanged, onOpenLead }: OwnershipPipelineProps) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const qc = useQueryClient();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canView = actions.includes("leads.view");

  const [expanded, setExpanded] = useState(false);
  const [dialog, setDialog] = useState<{ request: OwnershipTransferRequest; decision: "approve" | "reject"; override: boolean } | null>(null);
  const [notice, setNotice] = useState<{ message: string; type: "success" | "error" } | null>(null);

  // Everything here belongs to one person: a different account starts again with no open dialog or notice.
  const [seenUserId, setSeenUserId] = useState(userId);
  if (seenUserId !== userId) {
    setSeenUserId(userId);
    setDialog(null);
    setNotice(null);
    setExpanded(false);
  }

  const query = useQuery({
    queryKey: ["sales-crm", "ownership-requests", userId],
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmOwnershipApi.list({ signal }),
  });

  const flash = (message: string, type: "success" | "error") => {
    setNotice({ message, type });
    window.setTimeout(() => setNotice((current) => (current?.message === message ? null : current)), NOTICE_MS);
  };

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ["sales-crm", "ownership-requests", userId] });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "lead", userId] });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "leads", userId] });
    onLeadsChanged?.();
  };

  if (!canView) return null;

  const requests = query.data ?? [];
  const pending = requests.filter((request) => request.status === "PENDING");
  const failure = query.error ? classifyCrmError(query.error) : null;
  const bodyId = "ownership-pipeline-body";

  const renderBody = () => {
    if (query.isLoading) return <LoadingSkeleton rows={3} label="Loading ownership requests" />;
    if (failure && failure.kind !== "cancelled") {
      return failure.kind === "forbidden"
        ? <ForbiddenPanel title="You can't see ownership requests" message={failure.message} />
        : <ErrorPanel title="Ownership requests could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />;
    }
    if (requests.length === 0) return <p className={styles["ownership-pipeline-empty"]}>No ownership requests.</p>;
    return requests.map((request) => {
      const key = STATUS_CLASS[request.status] ?? "pending";
      const state = ownershipDecisionState(request, userId, actions);
      const approved = request.approvals.filter((approval) => approval.decision === "APPROVED").length;
      const total = request.approvals.length;
      const decided = request.approvals.filter((approval) => approval.decision !== "PENDING" && approval.comment);
      return (
        <article key={request.id} className={`${styles["ownership-card"]} ${styles[`ownership-card--${key}`]}`} aria-label={`Ownership request for ${request.lead?.company ?? "a lead"}`}>
          <div className={styles["ownership-card-top"]}>
            <div className={styles["ownership-card-info"]}>
              <h4 className={styles["ownership-card-company"]}>
                {onOpenLead && request.lead && !request.leadArchived ? (
                  <button type="button" className={styles["ownership-link"]} onClick={() => onOpenLead(request.leadId)}>{request.lead.company}</button>
                ) : (
                  request.lead?.company ?? "Lead"
                )}
                {request.leadArchived && <span className={styles["ownership-archived"]}> (archived)</span>}
              </h4>
              <div className={styles["ownership-card-transfer"]}>
                <span>{request.fromOwner?.name ?? "Unknown owner"}</span>
                <span className={styles["ownership-card-transfer-arrow"]} aria-label="to">→</span>
                <span>{request.toOwner?.name ?? "Unknown owner"}</span>
              </div>
              {request.reason && <p className={styles["ownership-card-reason"]}>{request.reason}</p>}
              <p className={styles["ownership-card-meta"]}>
                Requested by {request.requestedBy?.name ?? "unknown"} on {when(request.createdAt)}
                {request.completedAt ? ` · ${STATUS_LABEL[request.status].toLowerCase()} ${when(request.completedAt)}` : ""}
                {request.crossDepartment ? " · two departments" : ""}
              </p>
            </div>
            <span className={`${styles["ownership-status-badge"]} ${styles[`ownership-status-badge--${key}`]}`}>
              <DecisionIcon decision={request.status} /> {STATUS_LABEL[request.status]}
            </span>
          </div>

          <ul className={styles["ownership-approvals"]} aria-label="Approvals">
            {request.approvals.map((approval) => (
              <li key={approval.id} className={`${styles["ownership-approval-chip"]} ${styles[`ownership-approval-chip--${STATUS_CLASS[approval.decision] ?? "pending"}`]}`}>
                <DecisionIcon decision={approval.decision} />
                <span>
                  {approval.department?.name ?? "Department"}: {approval.approver?.name ?? "Approver"} · {STATUS_LABEL[approval.decision]}
                  {approval.decidedAt ? ` ${when(approval.decidedAt)}` : ""}
                </span>
              </li>
            ))}
          </ul>

          {decided.length > 0 && (
            <ul className={styles["ownership-comments"]} aria-label="Decision comments">
              {decided.map((approval) => (
                <li key={approval.id}><strong>{approval.approver?.name ?? "Approver"}:</strong> {approval.comment}</li>
              ))}
            </ul>
          )}

          {state.conflicted && (
            <p className={styles["ownership-conflict-note"]} role="note">
              You requested, currently own or would receive this lead, so someone else must decide this transfer.
            </p>
          )}

          {state.canDecide && (
            <div className={styles["ownership-actions"]}>
              <div className={styles["ownership-progress"]}>
                <div className={styles["ownership-progress-bar"]} aria-hidden="true">
                  <div className={styles["ownership-progress-fill"]} style={{ width: `${total ? Math.round((approved / total) * 100) : 0}%` }} />
                </div>
                <span>{approved}/{total} approved{state.override ? " · override" : ""}</span>
              </div>
              <button type="button" className={`${styles["ownership-btn"]} ${styles["ownership-btn-reject"]}`} aria-label={`Reject transfer of ${request.lead?.company ?? "lead"}`} onClick={() => setDialog({ request, decision: "reject", override: state.override })}>
                Reject
              </button>
              <button type="button" className={`${styles["ownership-btn"]} ${styles["ownership-btn-approve"]}`} aria-label={`Approve transfer of ${request.lead?.company ?? "lead"}`} onClick={() => setDialog({ request, decision: "approve", override: state.override })}>
                Approve
              </button>
            </div>
          )}
        </article>
      );
    });
  };

  return (
    <section className={styles["ownership-pipeline"]} aria-label="Ownership approval pipeline">
      <button type="button" className={styles["ownership-pipeline-header"]} aria-expanded={expanded} aria-controls={bodyId} onClick={() => setExpanded((current) => !current)}>
        <span className={styles["ownership-pipeline-title"]}>Ownership Approval Pipeline</span>
        <span className={styles["ownership-pipeline-badge"]}>{pending.length} pending</span>
      </button>
      {notice && (
        <div role={notice.type === "error" ? "alert" : "status"} className={`${styles["ownership-notice"]} ${notice.type === "error" ? styles["ownership-notice--error"] : ""}`}>{notice.message}</div>
      )}
      {expanded && (
        <div id={bodyId} className={styles["ownership-pipeline-body"]}>{renderBody()}</div>
      )}
      {dialog && (
        <OwnershipDecisionDialog
          key={`${userId}:${dialog.request.id}:${dialog.decision}`}
          request={dialog.request}
          decision={dialog.decision}
          override={dialog.override}
          onClose={() => setDialog(null)}
          onDecided={(result) => {
            setDialog(null);
            flash(result.status === "APPROVED" ? "Transfer approved. The lead has a new owner." : result.status === "REJECTED" ? "Transfer rejected." : "Your approval was recorded. Other approvals are still pending.", "success");
            refreshAll();
          }}
          onStale={(message) => {
            flash(`${message} The list was reloaded.`, "error");
            refreshAll();
          }}
        />
      )}
    </section>
  );
}
