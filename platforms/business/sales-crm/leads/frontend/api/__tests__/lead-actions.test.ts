import { buildActivityBody, buildCallLogBody, buildStageChangeBody, cleanStageDetails, istInstant } from "../lead-actions";

describe("lead action bodies", () => {
  it("joins a date and time typed in India time into a zoned instant, defaulting the time to 09:00", () => {
    expect(istInstant("2026-11-05", "10:30")).toBe("2026-11-05T10:30:00+05:30");
    expect(istInstant("2026-11-05")).toBe("2026-11-05T09:00:00+05:30");
    expect(new Date(istInstant("2026-11-05", "10:30")).toISOString()).toBe("2026-11-05T05:00:00.000Z");
  });

  it("keeps the requirement-capture fields (including the fulfilment owner) only together with a title, and drops blanks", () => {
    expect(cleanStageDetails({ requirementTitle: " x ", requirementDetails: " y ", requirementPriority: "High", fulfillmentOwner: "z", meetingMode: "Online", empty: "  " })).toEqual({ requirementTitle: "x", requirementDetails: "y", requirementPriority: "High", fulfillmentOwner: "z", meetingMode: "Online" });
    expect(cleanStageDetails({ requirementTitle: "x", fulfillmentOwner: "  " })).toEqual({ requirementTitle: "x" });
    expect(cleanStageDetails({ requirementTitle: "x" })).toEqual({ requirementTitle: "x" });
    expect(cleanStageDetails({ requirementTitle: "   ", requirementDetails: "y", requirementPriority: "High", meetingMode: "Online" })).toEqual({ meetingMode: "Online" });
    expect(cleanStageDetails({ requirementDetails: "y" })).toBeUndefined();
    expect(cleanStageDetails({ fulfillmentOwner: "z" })).toBeUndefined();
    expect(cleanStageDetails(undefined)).toBeUndefined();
  });

  it("builds a stage-change body with the request id, the cleaned details and the follow-up instant", () => {
    const body = buildStageChangeBody({ id: "t", dateTime: "2026-11-05T00:00:00Z", activityType: "Hold", comment: "Parked", stage: "Hold", createdBy: "me", stageDetails: { holdReason: "Budget", requirementTitle: "  " }, followupDate: "2026-12-01", followupTime: "11:15", followupNote: "After budget" }, "req-1", "Created");
    expect(body).toEqual({ stage: "Hold", expectedStage: "Created", comment: "Parked", stageDetails: { holdReason: "Budget" }, followupDueAt: "2026-12-01T11:15:00+05:30", followupNote: "After budget", stageChangeRequestId: "req-1" });
  });

  it("a stage change without a schedule sends no follow-up", () => {
    const body = buildStageChangeBody({ id: "t", dateTime: "x", activityType: "Cold", comment: "c", stage: "Cold", createdBy: "me" }, "req-2");
    expect(body.followupDueAt).toBeUndefined();
    expect(body.stageDetails).toBeUndefined();
  });

  it("builds an ordinary activity body, scheduling a follow-up only when both date and time are given", () => {
    const withFollowup = buildActivityBody({ id: "t", dateTime: "2026-11-05T05:00:00Z", activityType: "Call", comment: "Spoke", stage: "Cold", createdBy: "me", followupDate: "2026-11-06", followupTime: "10:00", followupNote: "Ring" });
    expect(withFollowup).toEqual({ activityType: "Call", comment: "Spoke", followupDueAt: "2026-11-06T10:00:00+05:30", followupType: "Call", followupNote: "Ring" });
    const without = buildActivityBody({ id: "t", dateTime: "x", activityType: "Email", comment: "Sent", stage: "Cold", createdBy: "me", followupDate: "2026-11-06" });
    expect(without.followupDueAt).toBeUndefined();
    expect(without.followupType).toBeUndefined();
  });

  it("builds a call-log body with an optional follow-up", () => {
    expect(buildCallLogBody({ phoneUsed: "+91900", callOutcome: "Connected", durationMinutes: 5, notes: "ok", followupDate: "2026-11-06", followupTime: "10:00", nextAction: "Send deck" })).toEqual({
      phoneUsed: "+91900", callOutcome: "Connected", durationMinutes: 5, notes: "ok", followupDueAt: "2026-11-06T10:00:00+05:30", nextAction: "Send deck",
    });
    expect(buildCallLogBody({ phoneUsed: "+91900", callOutcome: "Busy", durationMinutes: 0, notes: "n" }).followupDueAt).toBeUndefined();
  });
});

describe("lead action bodies: the Date & time picker", () => {
  it("sends the chosen time with a stage change and a call log, and nothing while the picker was left on now", () => {
    const stage = { id: "t", dateTime: "2026-11-20T10:30:00+05:30", occurredAt: "2026-11-20T10:30:00+05:30", activityType: "Cold", comment: "c", stage: "Cold" as const, createdBy: "me" };
    expect(buildStageChangeBody(stage, "req-3").occurredAt).toBe("2026-11-20T10:30:00+05:30");
    expect(buildStageChangeBody({ ...stage, occurredAt: undefined }, "req-4").occurredAt).toBeUndefined();
    expect(buildCallLogBody({ phoneUsed: "+91900", callOutcome: "Busy", durationMinutes: 0, notes: "n", occurredAt: "2026-11-20T10:30:00+05:30" }).occurredAt).toBe("2026-11-20T10:30:00+05:30");
    expect(buildCallLogBody({ phoneUsed: "+91900", callOutcome: "Busy", durationMinutes: 0, notes: "n" }).occurredAt).toBeUndefined();
  });
  it("an ordinary activity sends the chosen time as occurredAt", () => {
    const body = buildActivityBody({ id: "t", dateTime: "2026-11-20T10:30:00+05:30", occurredAt: "2026-11-20T10:30:00+05:30", activityType: "Call", comment: "c", stage: "Cold", createdBy: "me" });
    expect(body.occurredAt).toBe("2026-11-20T10:30:00+05:30");
    // Left on now: no time is sent and the server uses its own clock.
    expect(buildActivityBody({ id: "t", dateTime: "2026-11-20T10:30:00Z", activityType: "Call", comment: "c", stage: "Cold", createdBy: "me" }).occurredAt).toBeUndefined();
  });
});
