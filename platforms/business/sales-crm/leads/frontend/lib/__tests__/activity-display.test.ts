import { activityFieldLabel, activityFieldList, activityMessage, customTabNameError } from "../activity-display";

describe("activity display labels", () => {
  it.each([
    ["alternatePhone", "Alternate phone"],
    ["groupOwner", "Group owner"],
    ["initialNotes", "Initial notes"],
    ["customFields", "Additional information"],
    ["qualificationResult", "Qualification result"],
    ["incomeRange", "Income range"],
  ])("maps %s to a user-facing label", (key, label) => {
    expect(activityFieldLabel(key)).toBe(label);
  });

  it("humanizes unknown camelCase and snake_case keys without exposing the identifier", () => {
    expect(activityFieldLabel("customerSuccessOwner")).toBe("Customer success owner");
    expect(activityFieldLabel("renewal_due_date")).toBe("Renewal due date");
    expect(activityFieldLabel("customerSuccessOwner")).not.toContain("customerSuccessOwner");
  });

  it("turns legacy field dumps into one readable summary", () => {
    expect(activityMessage("Updated fields: alternatePhone,groupOwner,qualificationResult")).toBe(
      "Updated: Alternate phone, Group owner, Qualification result",
    );
    expect(activityFieldList(["initialNotes", "incomeRange"])).toBe("Initial notes, Income range");
  });

  it("leaves ordinary activity comments unchanged", () => {
    expect(activityMessage("Customer asked for a callback.")).toBe("Customer asked for a callback.");
  });
});

describe("custom activity tab names", () => {
  it("blocks obvious placeholder names but accepts descriptive names", () => {
    expect(customTabNameError("testsss")).toBe("Use a descriptive tab name.");
    expect(customTabNameError("demo")).toBe("Use a descriptive tab name.");
    expect(customTabNameError("Call logs")).toBeNull();
  });
});
