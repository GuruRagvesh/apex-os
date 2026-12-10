import { render, screen, fireEvent } from "@testing-library/react";
import ActivityModal from "../ActivityModal";
import { STAGE_FORMS } from "../../../shared/types/stage-forms";
import { chooseOption, optionLabels } from "../../__tests__/select-helpers";

let mockActions: string[] = [];
const mockOwners = jest.fn(async (..._args: unknown[]) => [{ id: "u9", name: "Uma Sourcing", department: "Sourcing" }]);
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmRequirementsApi: { sourcingOwners: (...args: unknown[]) => mockOwners(...args) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
beforeEach(() => { mockActions = []; });

// The stage drop-down shows each stage's title; the value it reports is the stage itself.
const stageTitle = (stage: string) => STAGE_FORMS[stage as keyof typeof STAGE_FORMS].title;
const stageOf = (title: string) => Object.values(STAGE_FORMS).find((conf) => conf.title === title)!.stage;
const pickStage = (stage: string) => chooseOption(screen.getByLabelText("New Stage"), stageTitle(stage));
const comment = (text: string) => fireEvent.change(screen.getByLabelText(/Stage Comment/), { target: { value: text } });
const saveStage = () => fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));

describe("ActivityModal: stage change", () => {
  it("offers all 17 server stages, including Level 3(A) and Level 4(B)", () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    const options = optionLabels(screen.getByLabelText("New Stage")).map(stageOf);
    expect(options).toEqual(expect.arrayContaining(["Level 3(A)", "Level 4(A)", "Level 4(B)", "Hold"]));
    expect(options.filter((o) => o !== "Custom")).toHaveLength(17);
  });

  it.each(["Level 3(A)", "Level 4(A)"])("%s: without requirements.manage there are no requirement inputs, a note says so, and the stage still changes with just a comment", (stage) => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage(stage);
    expect(screen.getByRole("note")).toHaveTextContent("does not include creating requirements");
    for (const id of ["requirementTitle", "requirementDetails", "requirementPriority", "fulfillmentOwner"]) {
      expect(document.getElementById(id)).toBeNull();
    }
    comment("Requirement received");
    saveStage();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect((onSave.mock.calls[0][0] as any)).toMatchObject({ stage, comment: "Requirement received" });
    expect(JSON.stringify((onSave.mock.calls[0][0] as any).stageDetails)).not.toMatch(/requirement/);
  });

  it.each(["Level 3(A)", "Level 4(A)"])("%s: with requirements.manage the requirement title, details and priority are offered (the Fulfillment Owner picker only on Level 4(A))", (stage) => {
    mockActions = ["requirements.manage"];
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage(stage);
    for (const id of ["requirementTitle", "requirementDetails", "requirementPriority"]) expect(document.getElementById(id)).not.toBeNull();
    expect(document.getElementById("fulfillmentOwner") !== null).toBe(stage === "Level 4(A)");
    expect(mockOwners).toHaveBeenCalledTimes(stage === "Level 4(A)" ? 1 : 0);
    expect(screen.getByRole("note")).toHaveTextContent("Add a requirement title to create the requirement");
  });

  it.each(["Created", "Level 2", "Level 3", "Level 4", "Level 4(B)", "Hold"])("%s does not offer requirement capture, even with requirements.manage", (stage) => {
    mockActions = ["requirements.manage"];
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage(stage);
    expect(document.getElementById("requirementTitle")).toBeNull();
    expect(screen.queryByText(/Add a requirement title/)).not.toBeInTheDocument();
  });

  it("a title is saved with its details and priority, trimmed by the cleaner when the body is built", () => {
    mockActions = ["requirements.manage"];
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Level 4(A)");
    fireEvent.change(document.getElementById("requirementTitle")!, { target: { value: "AWS training" } });
    fireEvent.change(document.getElementById("requirementDetails")!, { target: { value: "15 people" } });
    chooseOption(document.getElementById("requirementPriority")!, "High");
    comment("Requirement received");
    saveStage();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect((onSave.mock.calls[0][0] as any).stageDetails).toEqual({ requirementTitle: "AWS training", requirementDetails: "15 people", requirementPriority: "High" });
  });

  it("details or a priority without a title are refused with an explanation instead of being silently dropped; a title over 250 characters too", () => {
    mockActions = ["requirements.manage"];
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Level 3(A)");
    fireEvent.change(document.getElementById("requirementDetails")!, { target: { value: "15 people" } });
    comment("Requirement received");
    saveStage();
    expect(screen.getByText(/Add a title to create the requirement/)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById("requirementTitle")!, { target: { value: "x".repeat(251) } });
    saveStage();
    expect(screen.getByText("Use 250 characters or fewer")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById("requirementTitle")!, { target: { value: "x".repeat(250) } });
    saveStage();
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("leaving the title blank changes the stage without a requirement", () => {
    mockActions = ["requirements.manage"];
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Level 3(A)");
    comment("Stage only");
    saveStage();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect((onSave.mock.calls[0][0] as any).stageDetails).toEqual({});
  });

  it("requires a stage comment when the stage has no reason, remark or note of its own", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Level 2");
    saveStage();
    expect(screen.getByText("Comment is required")).toBeInTheDocument();
    comment("Pitched");
    saveStage();
    expect(screen.getAllByText("This field is required").length).toBeGreaterThan(0);
    expect(onSave).not.toHaveBeenCalled();
  });

  it.each([
    ["Level 1", "callbackReason"], ["Level 1(A)", "callbackNote"], ["Level 4(B)", "confirmationNote"],
    ["Closed", "finalRemark"], ["Hold", "holdReason"], ["Level 3", "meetingAgenda"], ["Level 5", "invoiceOrStatusNote"],
  ])("%s shows one remark field, no Stage Comment, and requires it", (stage, field) => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage(stage);
    expect(screen.queryByLabelText(/Stage Comment/)).toBeNull();
    expect(document.getElementById(field)).not.toBeNull();
    saveStage();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("puts Level 4(B)'s Confirmation Note last", () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage("Level 4(B)");
    const ids = ["confirmedDate", "confirmedBy", "confirmationNote"].map((id) => document.getElementById(id)!);
    expect(ids[0].compareDocumentPosition(ids[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ids[1].compareDocumentPosition(ids[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("stores a Closed stage's Final Remark as the comment, once", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Closed");
    chooseOption(document.getElementById("closureReason")!, "Not interested");
    fireEvent.change(document.getElementById("closedDate")!, { target: { value: "2000-01-01" } });
    chooseOption(document.getElementById("canRecontact")!, "No");
    fireEvent.change(document.getElementById("finalRemark")!, { target: { value: "Not the decision maker" } });
    saveStage();
    const saved = onSave.mock.calls[0][0] as any;
    expect(saved.comment).toBe("Not the decision maker");
    expect(saved.stageDetails).not.toHaveProperty("finalRemark");
    expect(saved.stageDetails).toMatchObject({ closureReason: "Not interested", canRecontact: "No" });
  });

  it("turns a stage's scheduled action into follow-up date, time and note on the activity", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Hold");
    fireEvent.change(document.getElementById("holdReason")!, { target: { value: "Budget freeze" } });
    fireEvent.change(document.getElementById("revisitDate")!, { target: { value: "2099-02-03" } });
    fireEvent.change(document.getElementById("revisitTime")!, { target: { value: "11:15" } });
    fireEvent.change(document.getElementById("futureRequirementNote")!, { target: { value: "Call after budget" } });
    saveStage();
    expect((onSave.mock.calls[0][0] as any)).toMatchObject({ stage: "Hold", comment: "Budget freeze", followupDate: "2099-02-03", followupTime: "11:15", followupNote: "Call after budget" });
  });

  it("shows the reason a failed save came back with, above the buttons", () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode submitError="The lead stage changed while you were saving." />);
    expect(screen.getByRole("alert")).toHaveTextContent("stage changed while you were saving");
  });
});

describe("ActivityModal: scheduling today (today and future dates, with time)", () => {
  // 10 Dec 2026, 12:00 local time.
  const NOON = new Date(2026, 11, 10, 12, 0);
  beforeEach(() => { jest.useFakeTimers({ now: NOON }); });
  afterEach(() => { jest.useRealTimers(); });

  it("lets a follow-up be scheduled for later today, and refuses an earlier time today", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" />);
    fireEvent.change(screen.getByPlaceholderText(/Add the activity note/), { target: { value: "Spoke briefly" } });
    fireEvent.click(screen.getByLabelText("Schedule a follow-up"));
    expect(document.getElementById("followupDate")).toHaveAttribute("min", "2026-12-10");
    fireEvent.change(document.getElementById("followupDate")!, { target: { value: "2026-12-10" } });
    expect(document.getElementById("followupTime")).toHaveAttribute("min", "12:00");
    fireEvent.change(document.getElementById("followupTime")!, { target: { value: "09:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));
    expect(screen.getByText("Pick a time later than now")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById("followupTime")!, { target: { value: "18:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));
    expect((onSave.mock.calls[0][0] as any)).toMatchObject({ followupDate: "2026-12-10", followupTime: "18:30" });
  });

  it("lets a stage's meeting be set for this evening, and refuses this morning", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Level 3");
    expect(document.getElementById("meetingDate")).toHaveAttribute("min", "2026-12-10");
    fireEvent.change(document.getElementById("meetingDate")!, { target: { value: "2026-12-10" } });
    expect(document.getElementById("meetingTime")).toHaveAttribute("min", "12:00");
    fireEvent.change(document.getElementById("meetingTime")!, { target: { value: "10:00" } });
    chooseOption(document.getElementById("meetingMode")!, "Online");
    fireEvent.change(document.getElementById("meetingLinkOrLocation")!, { target: { value: "Meet link" } });
    fireEvent.change(document.getElementById("meetingAgenda")!, { target: { value: "Demo" } });
    saveStage();
    expect(screen.getByText("Pick a time later than now")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById("meetingTime")!, { target: { value: "17:00" } });
    saveStage();
    expect((onSave.mock.calls[0][0] as any)).toMatchObject({ stage: "Level 3", followupDate: "2026-12-10", followupTime: "17:00" });
  });

  it("refuses yesterday for a scheduling date, and keeps done dates (meeting completed) on today or earlier", () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage("Level 1");
    fireEvent.change(document.getElementById("callbackDate")!, { target: { value: "2026-12-09" } });
    saveStage();
    expect(screen.getByText("Date cannot be in the past")).toBeInTheDocument();
    pickStage("Level 4");
    expect(document.getElementById("meetingCompletedDate")).toHaveAttribute("max", "2026-12-10");
  });

  it("asks for a Re-contact Time with the Re-contact Date when a closed lead can be contacted again", () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage("Closed");
    expect(document.getElementById("recontactTime")).toBeNull();
    chooseOption(document.getElementById("canRecontact")!, "Yes");
    expect(document.getElementById("recontactDate")).toHaveAttribute("min", "2026-12-10");
    expect(document.getElementById("recontactTime")).not.toBeNull();
  });
});

describe("ActivityModal: ordinary activity and note", () => {
  it("needs a comment, and a scheduled follow-up needs today or a later date and a time", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" />);
    expect(screen.getByRole("button", { name: "Save Activity" })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText(/Add the activity note/), { target: { value: "Sent the deck" } });
    fireEvent.click(screen.getByLabelText("Schedule a follow-up"));
    fireEvent.change(document.getElementById("followupDate")!, { target: { value: "2000-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));
    expect(screen.getByText("Date cannot be in the past")).toBeInTheDocument();
    expect(screen.getByText("Time is required")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById("followupDate")!, { target: { value: "2099-01-01" } });
    fireEvent.change(document.getElementById("followupTime")!, { target: { value: "10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));
    expect((onSave.mock.calls[0][0] as any)).toMatchObject({ comment: "Sent the deck", followupDate: "2099-01-01", followupTime: "10:00" });
  });

  it("is a plain note in note-only mode", () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" noteOnlyMode />);
    expect(screen.getByText("Add Note")).toBeInTheDocument();
    expect(screen.queryByLabelText("New Stage")).not.toBeInTheDocument();
    // One Note box only: no Custom Activity Name / Description and no second comment.
    expect(document.getElementById("customDescription")).toBeNull();
    expect(screen.getByLabelText(/^Note/)).toBeInTheDocument();
  });
});

describe("ActivityModal: Add Activity types", () => {
  // The rounded shared drop-down: its options are read and picked by label (each value equals its label).
  const typeSelect = () => screen.getByLabelText("Type of activity");
  const typeComment = (text: string) => fireEvent.change(screen.getByPlaceholderText("Add the activity note, outcome, or next action"), { target: { value: text } });
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));

  it.each(["Created", "Level 2", "Level 6", "Closed"])("offers the same full list at %s, without the types the CRM writes itself", (stage) => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage={stage as any} />);
    const values = optionLabels(typeSelect());
    expect(values).toEqual(expect.arrayContaining(["Call", "Missed Call", "Call Dropped", "Reconnected", "Teams Call", "WhatsApp", "LinkedIn Message", "Meeting", "Demo", "Site Visit", "Proposal", "Quotation", "Deal Update", "Lead Updated", "Contact Details Incorrect", "Custom"]));
    for (const system of ["Follow-up Done", "Lead Created", "Status Changed", "Owner Changed"]) expect(values).not.toContain(system);
    expect(new Set(values).size).toBe(values.length);
  });

  it("saves a picked type under its own name", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Level 2" />);
    chooseOption(typeSelect(), "Missed Call");
    typeComment("No answer");
    save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ activityType: "Missed Call", stage: "Level 2" }));
  });

  it("Custom asks for an activity name and saves under it", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Level 6" />);
    chooseOption(typeSelect(), "Custom");
    typeComment("Sent the invite");
    expect(screen.getByRole("button", { name: "Save Activity" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Activity name/), { target: { value: "  Webinar   invite " } });
    save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ activityType: "Webinar invite" }));
  });
});
