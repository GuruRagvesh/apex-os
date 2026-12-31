import { buildCreatePayload, buildUpdatePayload, mapBackendLead } from "../lead-adapter";
import { makeLead } from "../../__tests__/test-utils";

const server = (over: Record<string, unknown> = {}) => ({
  id: "l1", ownerId: "u1", owner: { id: "u1", name: "Omar Owner", email: "o@x.test" }, company: "Acme", poc: "Asha", designation: "CTO",
  email: "asha@acme.test", phone: "+919000000001", alternatePhone: "+919000000002", location: "Pune", leadStage: "Level 3(A)", leadSource: "Referral",
  priority: "High", entryType: "LINKEDIN", score: 55, tags: ["hot"], technologies: ["aws"], createdAt: "2026-11-01T10:00:00Z", lastActivityDate: "2026-11-02T10:00:00Z",
  nextFollowUpAt: "2026-11-09T05:00:00Z", access: { canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false },
  duplicateWarnings: [{ type: "EMAIL", count: 2 }], ...over,
});

describe("lead adapter: server response to screen shape", () => {
  it("maps the lead, the owner's name, the server's access rights, warnings and the next follow-up", () => {
    const lead = mapBackendLead(server());
    expect(lead).toMatchObject({
      id: "l1", leadOwner: "u1", leadOwnerName: "Omar Owner", company: "Acme", leadStage: "Level 3(A)", leadScore: 55, entryType: "LINKEDIN",
      alternateNumber: "+919000000002", nextFollowUpAt: "2026-11-09T05:00:00Z", nextFollowUpDate: "2026-11-09", createdDate: "2026-11-01T10:00:00Z",
      duplicateWarnings: [{ type: "EMAIL", count: 2 }], technologies: ["aws"],
    });
    expect(lead.access).toEqual({
      canViewContact: true, canEdit: true, isFormerOwner: false, isReadOnly: false, isSharedOnly: false,
      canChangeStage: true, canAddActivity: true, canManageFollowups: true, canAddRequirement: true,
    });
  });

  it("turns redacted contact fields (null) into empty strings and keeps the server's verdict that they are hidden", () => {
    const lead = mapBackendLead(server({ email: null, phone: null, alternatePhone: null, access: { canViewContact: false, canEdit: false, isFormerOwner: false, isReadOnly: true } }));
    expect(lead.email).toBe("");
    expect(lead.phone).toBe("");
    expect(lead.alternateNumber).toBeUndefined();
    expect(lead.access?.canViewContact).toBe(false);
  });

  it("never invents access: a response without it gives none", () => {
    expect(mapBackendLead(server({ access: undefined })).access).toBeUndefined();
  });

  it("derives read-only when the server did not say so", () => {
    expect(mapBackendLead(server({ access: { canViewContact: true, canEdit: false, isFormerOwner: true } })).access).toMatchObject({ isFormerOwner: true, isReadOnly: true });
  });

  it("maps activities (with the stage change), follow-ups (overdue from the server), notes, requirements and deals", () => {
    const lead = mapBackendLead(server({
      activities: [{ id: "a1", occurredAt: "2026-11-02T10:00:00Z", activityType: "Status Changed", comment: "moved", previousStage: "Cold", newStage: "Level 3(A)", createdBy: { name: "Omar" }, stageDetails: { k: "v" } }],
      followups: [{ id: "f1", dueAt: "2026-11-01T05:00:00Z", followupDate: "2026-11-01", followupTime: "10:30", type: "Call", status: "Pending", isOverdue: true, nextAction: "Ring", note: "n" }],
      notes: [{ id: "n1", body: "hello", createdAt: "2026-11-02T10:00:00Z", createdBy: { name: "Omar" } }],
      requirements: [{ id: "r1", title: "Need", owner: { name: "Sam" } }],
      deals: [{ id: "d1", stage: "Won", value: 500 }, { id: "d2", stage: "Negotiation", value: null }],
    }));
    expect(lead.activities[0]).toMatchObject({ stage: "Level 3(A)", previousStage: "Cold", createdBy: "Omar", stageDetails: { k: "v" } });
    expect(lead.followups[0]).toMatchObject({ status: "Overdue", isOverdue: true, nextAction: "Ring", dueAt: "2026-11-01T05:00:00Z" });
    expect(lead.notes?.[0]).toMatchObject({ body: "hello", createdBy: "Omar" });
    expect(lead.requirements[0]).toMatchObject({ title: "Need", fulfillmentOwner: "Sam" });
    expect(lead.deals[0]).toMatchObject({ value: 500, status: "Closed" });
    expect(lead.deals[1]).toMatchObject({ value: null, status: "Active" }); // hidden money stays hidden, never 0
    expect(lead.deals[1].paymentStatus).toBeNull(); // hidden payment stays hidden, never "Pending"
  });
});

describe("lead adapter: bodies sent to the server", () => {
  it("create sends only fields the server accepts, drops blanks, and never invents an owner", () => {
    const payload = buildCreatePayload(makeLead({ email: " a@b.test ", phone: "", alternateNumber: "", linkedin: "  ", tags: [], technologies: [] }));
    expect(payload).toMatchObject({ company: "Acme Corp", poc: "Asha Rao", email: "a@b.test", leadStage: "Cold", priority: "Medium" });
    expect(payload.phone).toBeUndefined();
    expect(payload.alternatePhone).toBeUndefined();
    expect(payload.linkedin).toBeUndefined();
    expect(payload.ownerId).toBeUndefined();
    expect(payload.entryType).toBeUndefined();
    expect(Object.keys(payload)).not.toEqual(expect.arrayContaining(["id", "leadOwner", "activities", "access", "createdDate"]));
  });
  it("create carries the LinkedIn entry type and the chosen client id", () => {
    expect(buildCreatePayload(makeLead({ entryType: "LINKEDIN", companyId: "client-1", linkedin: "in/asha" }))).toMatchObject({ entryType: "LINKEDIN", companyId: "client-1", linkedin: "in/asha" });
  });
  it("update sends only what changed, with blanks as null, and never the stage or owner", () => {
    const before = makeLead();
    const after = makeLead({ company: "Acme Ltd", designation: "", leadStage: "Level 3", leadOwner: "u9", leadScore: 70 });
    expect(buildUpdatePayload(before, after)).toEqual({ company: "Acme Ltd", designation: null, score: 70 });
  });
  it("update is empty when nothing changed", () => {
    expect(buildUpdatePayload(makeLead(), makeLead())).toEqual({});
  });
});
