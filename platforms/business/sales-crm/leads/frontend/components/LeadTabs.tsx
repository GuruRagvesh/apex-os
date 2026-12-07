"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Lead, Activity } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import ActivityTab from "./ActivityTab";
import FollowupTab from "./FollowupTab";
import RequirementTab from "./RequirementTab";
import { buildActivityBody } from "../api/lead-actions";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

export default function LeadTabs({ lead, onUpdate, onBack }: { lead: Lead, onUpdate: (l: Lead) => void, onBack: () => void }) {
  const searchParams = useSearchParams();
  const queryTab = searchParams.get("tab");

  const [activeTab, setActiveTab] = useState<"Activity" | "Followup" | "Requirement">(() => {
    if (queryTab === "followup") return "Followup";
    if (queryTab === "requirement") return "Requirement";
    return "Activity";
  });
  const [prevQueryTab, setPrevQueryTab] = useState(queryTab);

  if (queryTab !== prevQueryTab) {
    setPrevQueryTab(queryTab);
    if (queryTab === "followup") setActiveTab("Followup");
    else if (queryTab === "requirement") setActiveTab("Requirement");
    else setActiveTab("Activity");
  }

  // (2026-12-02) The tab's sticky heading row can wrap to any height, so its measured height is handed to CSS as --lead-sticky-top:
  // the date headings stick just under it instead of sliding over it.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const region = scrollRef.current;
    if (!region) return;
    const selector = [styles["lead-activity-toolbar"], styles["lead-tab-header"]].filter(Boolean).map((name) => `.${name}`).join(", ");
    const measure = () => {
      const heading = selector ? region.querySelector<HTMLElement>(selector) : null;
      region.style.setProperty("--lead-sticky-top", `${heading ? heading.offsetHeight : 0}px`);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    const heading = selector ? region.querySelector<HTMLElement>(selector) : null;
    if (heading) observer.observe(heading);
    return () => observer.disconnect();
  }, [activeTab]);

  // The server decides every write; these only hide controls it would refuse.
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canWrite = Boolean(lead.access?.canEdit);
  // Shared-lead operation: the server's narrow per-lead capability permits only an ordinary
  // activity and does not grant the broader communication operations tied to the entitlement.
  const canAddActivity = Boolean(lead.access?.canAddActivity);
  const canCorrectActivity = canWrite && actions.includes("leads.sensitive.edit");

  // Failures are thrown to the tab, which shows the server's reason next to the form.
  const handleAddActivity = async (act: Activity) => {
    await salesCrmLeadsApi.addActivity(lead.id, buildActivityBody(act));
    onUpdate(lead);
  };
  const handleEditActivity = async (activityId: string, comment: string) => {
    await salesCrmLeadsApi.updateActivity(lead.id, activityId, { comment });
    onUpdate(lead);
  };
  const handleDeleteActivity = async (activityId: string) => {
    await salesCrmLeadsApi.deleteActivity(lead.id, activityId);
    onUpdate(lead);
  };

  return (
    <div className={`${ui["ui-card"]} ${styles["lead-tabs-panel"]} ui-flex-1`}>
      <div className={ui["ui-card-header"]}>
        <div className={ui["ui-tabs"]}>
          <div className={ui["ui-tab-list"]} role="tablist">
            <button
              role="tab"
              aria-selected={activeTab === "Activity"}
              className={`${ui["ui-tab"]} ${activeTab === "Activity" ? ui["ui-tab-active"] : ""}`}
              onClick={() => setActiveTab("Activity")}
            >
              Activity Dashboard
            </button>
            <button
              role="tab"
              aria-selected={activeTab === "Followup"}
              className={`${ui["ui-tab"]} ${activeTab === "Followup" ? ui["ui-tab-active"] : ""}`}
              onClick={() => setActiveTab("Followup")}
            >
              Follow-up
            </button>
            <button
              role="tab"
              aria-selected={activeTab === "Requirement"}
              className={`${ui["ui-tab"]} ${activeTab === "Requirement" ? ui["ui-tab-active"] : ""}`}
              onClick={() => setActiveTab("Requirement")}
            >
              Requirement
            </button>
          </div>
        </div>
        <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onBack}>
          &larr; Back
        </button>
      </div>

      {/* The tab's own scroll region (keyed by tab, so a newly opened tab starts at its top). Focusable for keyboard scrolling. */}
      <div
        key={activeTab}
        ref={scrollRef}
        className={`${ui["ui-card-body"]} ${ui["ui-tab-panel"]} ui-flex-col ${styles["lead-tab-scroll"]}`}
        data-testid="lead-tab-scroll"
        role="region"
        aria-label={activeTab === "Activity" ? "Activity Dashboard" : activeTab === "Followup" ? "Follow-up" : "Requirement"}
        tabIndex={0}
      >
        {activeTab === "Activity" && (
          <ActivityTab
            activities={lead.activities}
            currentStage={lead.leadStage}
            notes={lead.notes}
            onAddActivity={canAddActivity ? handleAddActivity : undefined}
            onEditActivity={canCorrectActivity ? handleEditActivity : undefined}
            onDeleteActivity={canCorrectActivity ? handleDeleteActivity : undefined}
          />
        )}
        {activeTab === "Followup" && <FollowupTab lead={lead} onUpdate={onUpdate} />}
        {activeTab === "Requirement" && <RequirementTab lead={lead} onUpdate={onUpdate} />}
      </div>
    </div>
  );
}
