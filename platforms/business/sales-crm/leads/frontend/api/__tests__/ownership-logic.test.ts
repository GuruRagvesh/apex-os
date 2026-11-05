import { ownershipDecisionState, pendingRequestForLead } from "../ownership-logic";
import { makeRequest } from "../../__tests__/test-utils";

const APPROVER = ["leads.view", "leads.owner.approve"];
const ADMIN = [...APPROVER, "leads.sensitive.edit"];

describe("ownershipDecisionState (server data only, no role names)", () => {
  it("an assigned approver with an open approval may decide, and it is not an override", () => {
    expect(ownershipDecisionState(makeRequest(), "mgr1", APPROVER)).toEqual({ canDecide: true, override: false, conflicted: false });
  });

  it.each([
    ["requester", { requestedById: "mgr1" }],
    ["current owner", { fromOwnerId: "mgr1" }],
    ["proposed owner", { toOwnerId: "mgr1" }],
  ])("the %s is conflicted and cannot decide, whatever they hold", (_name, over) => {
    expect(ownershipDecisionState(makeRequest(over as any), "mgr1", ADMIN)).toEqual({ canDecide: false, override: false, conflicted: true });
  });

  it("without leads.owner.approve nobody decides", () => {
    expect(ownershipDecisionState(makeRequest(), "mgr1", ["leads.view"]).canDecide).toBe(false);
  });

  it("a closed request has no controls", () => {
    expect(ownershipDecisionState(makeRequest({ status: "APPROVED" }), "mgr1", APPROVER).canDecide).toBe(false);
    expect(ownershipDecisionState(makeRequest({ status: "REJECTED" }), "mgr1", APPROVER).canDecide).toBe(false);
  });

  it("an approval this person already decided leaves nothing to do unless they are an administrator", () => {
    const decided = makeRequest({ approvals: [{ id: "ap1", approverId: "mgr1", departmentId: "d1", decision: "APPROVED" }, { id: "ap2", approverId: "mgr2", departmentId: "d2", decision: "PENDING" }] });
    expect(ownershipDecisionState(decided, "mgr1", APPROVER).canDecide).toBe(false);
    expect(ownershipDecisionState(decided, "mgr1", ADMIN)).toEqual({ canDecide: true, override: true, conflicted: false });
  });

  it("an unassigned person decides only through the administrator function, and it is marked as an override", () => {
    expect(ownershipDecisionState(makeRequest(), "mgr7", APPROVER).canDecide).toBe(false);
    expect(ownershipDecisionState(makeRequest(), "admin1", ADMIN)).toEqual({ canDecide: true, override: true, conflicted: false });
  });

  it("an administrator has nothing to override when every approval is already decided", () => {
    const done = makeRequest({ approvals: [{ id: "ap1", approverId: "mgr1", departmentId: "d1", decision: "APPROVED" }] });
    expect(ownershipDecisionState(done, "admin1", ADMIN).canDecide).toBe(false);
  });

  it("signed out: nothing", () => {
    expect(ownershipDecisionState(makeRequest(), undefined, ADMIN).canDecide).toBe(false);
  });
});

describe("pendingRequestForLead", () => {
  it("finds the pending request of that lead and ignores closed ones and other leads", () => {
    const requests = [makeRequest({ id: "a", status: "REJECTED" }), makeRequest({ id: "b", leadId: "l2" }), makeRequest({ id: "c" })];
    expect(pendingRequestForLead(requests, "l1")?.id).toBe("c");
    expect(pendingRequestForLead(requests, "l9")).toBeUndefined();
    expect(pendingRequestForLead(undefined, "l1")).toBeUndefined();
  });
});
