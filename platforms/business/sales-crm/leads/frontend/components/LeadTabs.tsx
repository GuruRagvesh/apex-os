"use client";

import { useState } from "react";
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

  // The server decides every write; these only hide controls it would refuse.
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canWrite = Boolean(lead.access?.canEdit);
  const canAddActivity = canWrite && actions.includes("leads.activity.create");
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

      <div className={`${ui["ui-card-body"]} ${ui["ui-tab-panel"]} ui-flex-col`}>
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
