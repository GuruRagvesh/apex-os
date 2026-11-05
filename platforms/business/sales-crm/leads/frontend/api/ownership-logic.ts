// Sales CRM Leads — what the ownership workflow UI may offer, from server data only.
//
// These helpers never look at a role name. They read the session's entitlement actions and the request the
// server returned. They only decide which buttons to show: the server enforces every rule again (assigned
// approver or Admin override, separation of duties) and answers 403 / 409 when the screen was wrong.

import type { OwnershipTransferRequest } from "@apex/sales-crm-shared";

export interface OwnershipDecisionState {
  /** Show Approve / Reject. */
  canDecide: boolean;
  /** The person was not assigned this request: the decision is an audited administrator override. */
  override: boolean;
  /** The person holds the approve function but is the requester, the current owner or the proposed owner. */
  conflicted: boolean;
}

export function ownershipDecisionState(request: OwnershipTransferRequest, userId: string | undefined, actions: string[]): OwnershipDecisionState {
  const none = { canDecide: false, override: false, conflicted: false };
  if (!userId || request.status !== "PENDING" || !actions.includes("leads.owner.approve")) return none;

  // Separation of duties holds for everyone, an Admin or Super Admin included.
  if ([request.requestedById, request.fromOwnerId, request.toOwnerId].includes(userId)) {
    return { canDecide: false, override: false, conflicted: true };
  }

  const stillOpen = request.approvals.filter((approval) => approval.decision === "PENDING");
  if (stillOpen.some((approval) => approval.approverId === userId)) return { canDecide: true, override: false, conflicted: false };

  // Not assigned: only the function that marks an administrator (edit-anything, which the server gives to Admin and
  // Super Admin alone) may step in, and only while something is still open.
  const canOverride = actions.includes("leads.sensitive.edit") && stillOpen.length > 0;
  return { canDecide: canOverride, override: canOverride, conflicted: false };
}

/** The request the viewer must deal with first: a pending one on this lead, if there is one. */
export function pendingRequestForLead(requests: OwnershipTransferRequest[] | undefined, leadId: string): OwnershipTransferRequest | undefined {
  return requests?.find((request) => request.leadId === leadId && request.status === "PENDING");
}
