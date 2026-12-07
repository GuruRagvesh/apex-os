import { EMPTY_REQUIREMENT_FORM, approvedMappingId, changesFromForm, createFieldsFromForm, formFromRequirement, parseTechnologies, validateRequirementForm } from "../lib/requirement-view";
import { makeDetail, T0 } from "./test-utils";

describe("requirement form helpers", () => {
  it("builds the form from a record; hidden money starts blank", () => {
    const form = formFromRequirement(makeDetail({ requirementBudget: null, trainerBudget: null, technologies: ["AWS", "Go"] }));
    expect(form).toMatchObject({ title: "AWS bootcamp", technologies: "AWS, Go", requirementBudget: "", trainerBudget: "", trainingStartDate: "2026-12-01" });
  });

  it("sends only the changed fields plus the loaded version, and nothing when nothing changed", () => {
    const detail = makeDetail();
    const initial = formFromRequirement(detail);
    expect(changesFromForm(initial, initial, T0)).toBeNull();
    expect(changesFromForm({ ...initial, title: "  Azure bootcamp ", priority: "Low" }, initial, detail.updatedAt)).toEqual({ title: "Azure bootcamp", priority: "Low", expectedUpdatedAt: T0 });
  });

  it("a budget left hidden and untouched is never part of the change", () => {
    const detail = makeDetail({ requirementBudget: null, trainerBudget: null });
    const initial = formFromRequirement(detail);
    expect(changesFromForm({ ...initial, title: "New" }, initial, T0)).toEqual({ title: "New", expectedUpdatedAt: T0 });
  });

  it("validates title, batch size, amounts and date order", () => {
    expect(validateRequirementForm(EMPTY_REQUIREMENT_FORM).title).toBeTruthy();
    const errors = validateRequirementForm({ ...EMPTY_REQUIREMENT_FORM, title: "x", batchSize: "0", requirementBudget: "-1", trainingStartDate: "2026-12-05", trainingEndDate: "2026-12-01" });
    expect(errors).toMatchObject({ batchSize: expect.any(String), requirementBudget: expect.any(String), trainingEndDate: expect.any(String) });
    expect(validateRequirementForm({ ...EMPTY_REQUIREMENT_FORM, title: "ok" })).toEqual({});
  });

  it("creates with only filled fields; technologies are de-duplicated", () => {
    expect(parseTechnologies("AWS, AWS ,, Go")).toEqual(["AWS", "Go"]);
    expect(createFieldsFromForm({ ...EMPTY_REQUIREMENT_FORM, title: " T ", technologies: "AWS, Go", batchSize: "12" })).toEqual({ title: "T", priority: "Medium", technologies: ["AWS", "Go"], batchSize: 12, costMode: "PER_DAY" });
  });

  it("finds the approved mapping the approval must quote back", () => {
    expect(approvedMappingId(makeDetail())).toBe("m2");
    expect(approvedMappingId(makeDetail({ trainers: [] }))).toBeNull();
  });
});
