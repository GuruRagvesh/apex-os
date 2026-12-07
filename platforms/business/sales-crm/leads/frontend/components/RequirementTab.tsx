"use client";

import { useState } from "react";
import type { Lead } from "@apex/sales-crm-shared";
import { RequirementForm } from "@apex/sales-crm-requirements";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

export default function RequirementTab({ lead, onUpdate }: { lead: Lead; onUpdate: (lead: Lead) => void }) {
  // The server exposes a narrow per-lead creation capability and re-checks it on submit.
  const canAdd = Boolean(lead.access?.canAddRequirement);
  const [showForm, setShowForm] = useState(false);

  return (
    <div>
      <div className={styles["lead-tab-header"]}>
        {canAdd && (
          <button
            type="button"
            className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`}
            onClick={() => setShowForm(true)}
          >
            + Add Requirement
          </button>
        )}
      </div>

      {showForm && (
        <RequirementForm
          mode="create"
          leadContext={{ id: lead.id, companyId: lead.companyId, companyName: lead.company, pocName: lead.poc }}
          onClose={() => setShowForm(false)}
          onSaved={() => { setShowForm(false); onUpdate(lead); }}
        />
      )}

      {lead.requirements.length === 0 ? (
        <div className={ui["ui-empty-state"]}>No requirement captured yet.</div>
      ) : (
        <div className={styles["lead-inner-table-container"]}>
          <table className={`${ui["ui-table"]} ${styles["lead-inner-table"]}`}>
            <thead><tr><th>Requirement</th><th>Details</th><th>Timeline</th><th>Status</th></tr></thead>
            <tbody>
              {lead.requirements.map((requirement) => (
                <tr key={requirement.id}>
                  <td className="ui-font-medium">{requirement.title}</td>
                  <td className="ui-text-muted">{requirement.details}</td>
                  <td>{requirement.timeline}</td>
                  <td><span className={`${ui["ui-badge"]} ui-bg-surface-hover`}>{requirement.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
