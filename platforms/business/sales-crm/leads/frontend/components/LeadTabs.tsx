"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useSearchParams } from "next/navigation";
import { Lead, Activity } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import ActivityTab from "./ActivityTab";
import FollowupTab from "./FollowupTab";
import RequirementTab from "./RequirementTab";
import { buildActivityBody } from "../api/lead-actions";
import { moveByKey } from "../api/reorder";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

type TabKey = "Activity" | "Followup" | "Requirement";
const TAB_LABELS: Record<TabKey, string> = { Activity: "Activity Dashboard", Followup: "Follow-up", Requirement: "Requirement" };
const DEFAULT_TAB_ORDER: TabKey[] = ["Activity", "Followup", "Requirement"];
const TAB_ORDER_STORAGE_KEY = "sales-crm.leadDetail.tabOrder";

/** The tab order this browser saved, or the default. Anything unexpected in storage falls back to the default. */
function readTabOrder(): TabKey[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(TAB_ORDER_STORAGE_KEY) ?? "null");
    if (Array.isArray(saved) && saved.length === DEFAULT_TAB_ORDER.length && DEFAULT_TAB_ORDER.every((key) => saved.includes(key))) return saved as TabKey[];
  } catch { /* unreadable: use the default */ }
  return DEFAULT_TAB_ORDER;
}

export default function LeadTabs({ lead, onUpdate, onBack }: { lead: Lead, onUpdate: (l: Lead) => void, onBack: () => void }) {
  const searchParams = useSearchParams();
  const queryTab = searchParams.get("tab");

  const [activeTab, setActiveTab] = useState<TabKey>(() => {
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

  // The tabs can be dragged into another order (or moved with Alt+Left/Right on a focused tab); the order is kept for this browser.
  // Read after mount so the server render and the first client render agree.
  const [tabOrder, setTabOrderState] = useState<TabKey[]>(DEFAULT_TAB_ORDER);
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setTabOrderState(readTabOrder()); });
    return () => { cancelled = true; };
  }, []);
  const draggedTab = useRef<TabKey | null>(null);
  const [tabDropTarget, setTabDropTarget] = useState<TabKey | null>(null);
  const tabRefs = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});
  const setTabOrder = (next: TabKey[]) => {
    setTabOrderState(next);
    try { window.localStorage.setItem(TAB_ORDER_STORAGE_KEY, JSON.stringify(next)); } catch { /* storage unavailable: the order lasts this visit */ }
  };
  const moveTab = (from: TabKey, to: TabKey) => {
    const next = moveByKey(tabOrder, (key) => key, from, to);
    if (next !== tabOrder) setTabOrder(next);
  };
  const endTabDrag = () => { draggedTab.current = null; setTabDropTarget(null); };
  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, key: TabKey) => {
    if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    const index = tabOrder.indexOf(key);
    const neighbour = tabOrder[event.key === "ArrowLeft" ? index - 1 : index + 1];
    if (!neighbour) return;
    moveTab(key, neighbour);
    requestAnimationFrame(() => tabRefs.current[key]?.focus());
  };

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
            {tabOrder.map((key) => (
              <button
                key={key}
                ref={(node) => { tabRefs.current[key] = node; }}
                role="tab"
                aria-selected={activeTab === key}
                className={`${ui["ui-tab"]} ${activeTab === key ? ui["ui-tab-active"] : ""} ${styles["lead-tab-draggable"]} ${tabDropTarget === key ? styles["lead-tab-drop-target"] : ""}`}
                title="Drag to reorder (or Alt+Left/Right)"
                draggable
                onClick={() => setActiveTab(key)}
                onKeyDown={(event) => handleTabKeyDown(event, key)}
                onDragStart={(event) => {
                  draggedTab.current = key;
                  try { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", key); } catch { /* some browsers refuse setData here */ }
                }}
                onDragOver={(event) => {
                  if (!draggedTab.current) return;
                  event.preventDefault();
                  if (tabDropTarget !== key) setTabDropTarget(key);
                }}
                onDragLeave={() => { if (tabDropTarget === key) setTabDropTarget(null); }}
                onDrop={(event) => {
                  event.preventDefault();
                  const from = draggedTab.current;
                  endTabDrag();
                  if (from) moveTab(from, key);
                }}
                onDragEnd={endTabDrag}
              >
                {TAB_LABELS[key]}
              </button>
            ))}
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
        aria-label={TAB_LABELS[activeTab]}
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
