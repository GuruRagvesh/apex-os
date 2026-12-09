import {
  FORMER_MEMBER_LABEL, friendlyDashboardMode, friendlyDateRange, friendlyToken, humanizeLabel, isColourKey, isColourValue, isInternalKey, isOpaqueId,
  readableRows, readableValue, recordTypeLabel, reportFileName, safePersonName,
} from "../display-safe";

const CUID = "cmwqdl9740006hzwvyis195ve";
const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

describe("opaque identifiers", () => {
  it("recognises machine-generated identifiers: cuid, uuid, hex digests, composite audit ids", () => {
    for (const id of [CUID, "cmp6ux3a8002q13yg2xixkjkl", UUID, "a".repeat(32).replace(/a/g, "9f"), `apex.${CUID}`, `legacy.${CUID}`]) expect(isOpaqueId(id)).toBe(true);
  });

  it("never hides a legitimate business identifier, name, phone, date or sentence", () => {
    for (const code of ["TE-2", "TE-1043", "OWN0019", "REQ-2026-0042", "LEAD-00042", "PO-88121", "INV-1001", "Acme Corp", "Sudhir SuperAdmin", "+91 98765 43210", "2026-11-23", "abc", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "A sentence that is longer than twenty characters", "acme-training-solutions-pune"]) {
      expect({ code, opaque: isOpaqueId(code) }).toEqual({ code, opaque: false });
    }
    expect([null, undefined, 42, {}, []].map(isOpaqueId)).toEqual([false, false, false, false, false]);
  });
});

describe("internal keys and colours", () => {
  it("treats identifier, foreign-key, idempotency, storage and migration keys as internal", () => {
    for (const key of ["id", "ID", "ownerId", "owner_id", "completedFollowupId", "recordId", "entityId", "aggregateId", "leadIds", "idempotencyKey", "creationRequestId", "requestKey", "storageKey", "migrationBatchId", "legacyId", "legacyOwnerId"]) {
      expect({ key, internal: isInternalKey(key) }).toEqual({ key, internal: true });
    }
  });

  it("keeps ordinary business fields, including words that merely end in 'id'", () => {
    for (const key of ["paid", "grid", "valid", "companyName", "leadStage", "dailyRate", "email", "status", "owner", "title", "expectedCloseAt", "pipelineStage"]) {
      expect({ key, internal: isInternalKey(key) }).toEqual({ key, internal: false });
    }
  });

  it("recognises colour codes and colour keys", () => {
    expect(["#93C5FD", "#fff", "#FF00AA80", "rgb(1, 2, 3)", "hsl(120, 50%, 50%)"].every(isColourValue)).toBe(true);
    expect(["Created", "#1", "TE-2", "123456"].some(isColourValue)).toBe(false);
    expect(["color", "Colour", "backgroundColor", "fill_colour"].every(isColourKey)).toBe(true);
    expect(isColourKey("colorado")).toBe(false);
  });
});

describe("labels", () => {
  it("turns camelCase, snake_case and kebab-case names into readable labels", () => {
    expect(humanizeLabel("leadStage")).toBe("Lead stage");
    expect(humanizeLabel("owner_name")).toBe("Owner name");
    expect(humanizeLabel("completedFollowUpAt")).toBe("Completed follow up at");
    expect(humanizeLabel("apiKey")).toBe("API key");
    expect(humanizeLabel("opportunityValue", "title")).toBe("Opportunity Value");
    expect(humanizeLabel("")).toBe("");
    expect(humanizeLabel("service-lines")).toBe("Service lines");
    expect(humanizeLabel("Follow-ups", "title")).toBe("Follow-ups"); // an already readable label keeps its hyphen
    expect(humanizeLabel("Duplicate attempts", "title")).toBe("Duplicate Attempts");
  });

  it("writes stored tokens for people but leaves ordinary text, hyphenated codes and short acronyms alone", () => {
    expect(friendlyToken("PRE_SALES")).toBe("Pre sales");
    expect(friendlyToken("ACTIVE")).toBe("Active");
    expect(friendlyToken("follow_up")).toBe("Follow up");
    expect(friendlyToken("LEVEL_1")).toBe("Level 1");
    for (const keep of ["TE-2", "REQ-2026-0042", "GST", "INR", "Acme Corp", "Pune", "Level 3(A)", "SALES2"]) expect(friendlyToken(keep)).toBe(keep);
  });

  it("maps the dashboard's own controls", () => {
    expect([friendlyDashboardMode("personal"), friendlyDashboardMode("team")]).toEqual(["Personal", "Team"]);
    expect([friendlyDateRange("all"), friendlyDateRange("today"), friendlyDateRange("week"), friendlyDateRange("month")]).toEqual(["All time", "Today", "This week", "This month"]);
    expect(friendlyDateRange("custom_range")).toBe("Custom range");
  });

  it("gives every activity-log record type a friendly name and never the raw token", () => {
    const cases: Record<string, string> = {
      lead: "Lead", followup: "Follow-up", requirement: "Requirement", client: "Client", clients: "Client", trainer: "Trainer", deal: "Deal", vendor: "Vendor", "service-lines": "Service line",
      master_data: "Master data", settings: "CRM configuration", communication_template: "Communication template", lead_column_preference: "Lead columns", "sales_crm.followup": "Follow-up",
    };
    for (const [type, label] of Object.entries(cases)) expect({ type, label: recordTypeLabel(type) }).toEqual({ type, label });
    expect(recordTypeLabel("some_new_type")).toBe("Some new type");
    expect(recordTypeLabel(null)).toBe("Record");
    expect(recordTypeLabel("")).toBe("Record");
  });
});

describe("people and file names", () => {
  it("shows a name, and the neutral label (never the identifier) when only an id or nothing is known", () => {
    expect(safePersonName("Asha Admin")).toBe("Asha Admin");
    expect(safePersonName(CUID)).toBe(FORMER_MEMBER_LABEL);
    expect(safePersonName(UUID, "Unknown owner")).toBe("Unknown owner");
    expect([safePersonName(""), safePersonName(null), safePersonName(undefined), safePersonName(42)]).toEqual(Array(4).fill(FORMER_MEMBER_LABEL));
  });

  it("builds a formal, safe file name with the date", () => {
    expect(reportFileName("Sales CRM Dashboard Report", "2026-11-23")).toBe("Sales_CRM_Dashboard_Report_2026-11-23");
    expect(reportFileName("  weird / name?? ", "2026-11-23T10:00:00Z")).toBe("weird_name_2026-11-23");
    expect(reportFileName("", "not a date")).toBe("Sales_CRM_Report");
  });
});

describe("readable values for the activity log", () => {
  it("formats booleans, numbers, dates, tokens and empty values", () => {
    expect(readableValue(true)).toBe("Yes");
    expect(readableValue(false)).toBe("No");
    expect(readableValue(150000)).toBe("1,50,000");
    expect(readableValue(null)).toBe("—");
    expect(readableValue("")).toBe("—");
    expect(readableValue("2026-11-21T08:00:00.000Z")).toMatch(/^21 Nov 2026/);
    expect(readableValue("2026-11-23")).toBe("23 Nov 2026");
    expect(readableValue("SCHEDULED")).toBe("Scheduled");
    expect(readableValue("TE-2")).toBe("TE-2");
  });

  it("returns null (never the value) for an identifier or a colour code, and keeps the server's hidden markers", () => {
    expect(readableValue(CUID)).toBeNull();
    expect(readableValue("#93C5FD")).toBeNull();
    expect(readableValue("[HIDDEN]")).toBe("[HIDDEN]");
    expect(readableValue("[REDACTED]")).toBe("[REDACTED]");
  });

  it("flattens a payload to labelled rows without identifiers, foreign keys, idempotency values or colours", () => {
    const rows = readableRows({
      id: CUID, leadId: CUID, ownerId: CUID, idempotencyKey: "k-123", completedFollowupId: CUID, color: "#fff", reference: CUID,
      leadStage: "Level 3", expectedCloseAt: "2026-12-15", isPrimary: true, tags: ["hot", CUID, "vip"], requirementCode: "REQ-2026-0042", employeeCode: "TE-2",
      nested: { city: "Pune", cityId: CUID },
    });
    expect(rows).toEqual([
      { label: "Lead stage", value: "Level 3" },
      { label: "Expected close at", value: "15 Dec 2026" },
      { label: "Is primary", value: "Yes" },
      { label: "Tags", value: "hot, vip" },
      { label: "Requirement code", value: "REQ-2026-0042" },
      { label: "Employee code", value: "TE-2" },
      { label: "Nested", value: "City: Pune" },
    ]);
    expect(JSON.stringify(rows)).not.toContain(CUID);
  });

  it("is safe for anything else", () => {
    expect([readableRows(null), readableRows("x"), readableRows([1, 2]), readableRows({})]).toEqual([[], [], [], []]);
  });
});
