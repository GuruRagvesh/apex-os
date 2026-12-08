"use client";

import { SearchableSelect } from "@apex/shared-ui";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import CrmDialog from "./CrmDialog";
import styles from "../styles/dashboard.module.css";
import ui from "../styles/primitives.module.css";

/**
 * Quick Add hands off to the existing Leads workflow, so lead creation and activity logging keep their own permissions,
 * validation and duplicate checks. A choice is offered only if the person holds the action; the lead list is the person's
 * own scoped list from the server. It closes if their CRM access is revoked, and a second click cannot navigate twice.
 * 2026-11-30: moved from the Dashboard component to shared, unchanged, so the Sales CRM top bar opens it on every page.
 */
export default function QuickAdd({ userId, onClose }: { userId: string; onClose: () => void }) {
  const router = useRouter();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canCreate = actions.includes("leads.create");
  const canLog = actions.includes("leads.activity.create") && actions.includes("leads.view");
  const [type, setType] = useState<"lead" | "activity">(canCreate ? "lead" : "activity");
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [leaving, setLeaving] = useState(false);

  const leads = useQuery({
    queryKey: ["sales-crm", "dashboard", "quick-add-leads", userId],
    enabled: canLog && type === "activity",
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmLeadsApi.getPage(1, { signal }),
  });

  const go = (href: string) => {
    if (leaving) return;
    setLeaving(true);
    onClose();
    router.push(href);
  };

  const failure = leads.isError ? classifyCrmError(leads.error) : null;

  return (
    <CrmDialog
      id="dashboard-quick-add"
      title="Quick Add"
      subtitle="Starts in the Leads workspace"
      onClose={onClose}
      busy={leaving}
      requiredAction="crm.workspace.open"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Cancel</button>
          {type === "lead"
            ? <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} disabled={!canCreate || leaving} onClick={() => go("/sales-crm/leads?action=add")}>Continue to Add Lead <ArrowRight size={16} aria-hidden="true" /></button>
            : <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} disabled={!selectedLeadId || !canLog || leaving} onClick={() => go(`/sales-crm/leads?leadId=${encodeURIComponent(selectedLeadId)}&tab=activity&action=add-activity`)}>Continue <ArrowRight size={16} aria-hidden="true" /></button>}
        </>
      }
    >
      {!canCreate && !canLog ? (
        <p className={styles["dash-qa-text"]}>Your Sales CRM access does not include adding leads or logging activities.</p>
      ) : (
        <>
          <div role="group" aria-label="What to add" className={`${styles["dash-segmented-switch"]} ${styles["dash-qa-tabs"]}`}>
            {canCreate && <button type="button" className={type === "lead" ? styles["dash-segmented-active"] : ""} aria-pressed={type === "lead"} onClick={() => setType("lead")}>New Lead</button>}
            {canLog && <button type="button" className={type === "activity" ? styles["dash-segmented-active"] : ""} aria-pressed={type === "activity"} onClick={() => setType("activity")}>New Activity</button>}
          </div>
          {type === "lead" ? (
            <p className={styles["dash-qa-text"]}>Create a new lead with full details.</p>
          ) : (
            <div>
              <label className={ui["ui-label"]} htmlFor="quick-add-lead">Select Lead *</label>
              <SearchableSelect id="quick-add-lead" data-autofocus searchPlaceholder="Type a company…" className={`w-full ${styles["dash-qa-select"]}`} triggerClassName={ui["ui-input"]} value={selectedLeadId} onChange={(e) => setSelectedLeadId(e.target.value)} disabled={leads.isPending}>
                <option value="">{leads.isPending ? "Loading your leads…" : "-- Choose a lead --"}</option>
                {(leads.data?.items ?? []).map((lead: { id: string; company: string }) => <option key={lead.id} value={lead.id}>{lead.company}</option>)}
              </SearchableSelect>
              {failure && failure.kind !== "cancelled" && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{failure.message} <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => void leads.refetch()}>Try again</button></div>}
              {leads.data && leads.data.items.length === 0 && <p className={styles["dash-qa-text"]}>You have no leads to log an activity on yet.</p>}
            </div>
          )}
        </>
      )}
    </CrmDialog>
  );
}
