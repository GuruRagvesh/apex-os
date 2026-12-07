"use client";

import type { RequirementDetail } from "@apex/sales-crm-shared";
import RequirementForm from "./RequirementForm";

/**
 * "New requirement" from a client page: the canonical creation form with the client fixed and its primary contact preselected.
 * One creation request key belongs to one opened dialog, and the dialog stays busy while saving, so a double click, a retry
 * or a slow response is one requirement. Closes itself if the person loses `requirements.manage` while it is open.
 */
export default function NewRequirementDialog({ client, onClose, onCreated }: { client: { id: string; companyName: string }; onClose: () => void; onCreated: (requirement: RequirementDetail) => void }) {
  return <RequirementForm mode="create" fixedClient={{ id: client.id, name: client.companyName }} onClose={onClose} onSaved={onCreated} />;
}
