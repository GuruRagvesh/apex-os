import { render, screen, fireEvent } from "@testing-library/react";
import ActivityModal from "../ActivityModal";
import { STAGE_FORMS } from "../../../shared/types/stage-forms";
import { chooseOption, optionLabels } from "../../__tests__/select-helpers";

let mockActions: string[] = [];
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmRequirementsApi: { sourcingOwners: async () => [{ id: "u9", name: "Uma Sourcing", department: "Sourcing" }] },
  salesCrmClientsApi: { options: async () => [], contacts: async () => [] },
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

  it.each(["Created", "Level 2", "Level 3", "Level 4", "Level 4(B)", "Hold"])("%s does not offer requirement capture, even with requirements.manage", (stage) => {
    mockActions = ["requirements.manage"];
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage(stage);
    expect(screen.queryByRole("button", { name: "Add Requirement" })).toBeNull();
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
    ["Closed", "finalRemark"], ["Hold", "futureRequirementNote"], ["Level 3", "meetingAgenda"], ["Level 4", "nextAction"], ["Level 5", "invoiceOrStatusNote"],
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
    chooseOption(document.getElementById("closureReason")!, "Closed → Not Interested");
    fireEvent.change(document.getElementById("closedDate")!, { target: { value: "2000-01-01" } });
    chooseOption(document.getElementById("canRecontact")!, "No");
    fireEvent.change(document.getElementById("finalRemark")!, { target: { value: "Not the decision maker" } });
    saveStage();
    const saved = onSave.mock.calls[0][0] as any;
    expect(saved.comment).toBe("Not the decision maker");
    expect(saved.stageDetails).not.toHaveProperty("finalRemark");
    expect(saved.stageDetails).toMatchObject({ closureReason: "Closed → Not Interested", canRecontact: "No" });
  });

  it("turns a stage's scheduled action into follow-up date, time and note on the activity", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Hold");
    chooseOption(document.getElementById("holdReason")!, "Hold → Call in Future");
    fireEvent.change(document.getElementById("revisitDate")!, { target: { value: "2099-02-03" } });
    fireEvent.change(document.getElementById("revisitTime")!, { target: { value: "11:15" } });
    fireEvent.change(document.getElementById("futureRequirementNote")!, { target: { value: "Call after budget" } });
    saveStage();
    expect((onSave.mock.calls[0][0] as any)).toMatchObject({ stage: "Hold", comment: "Call after budget", stageDetails: { holdReason: "Hold → Call in Future" }, followupDate: "2099-02-03", followupTime: "11:15", followupNote: "Call after budget" });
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
    chooseOption(document.getElementById("meetingMode")!, "Google Meet");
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

describe("ActivityModal: the option lists and Meeting Set (owner 2026-12-17)", () => {
  it.each([["Level 0", "contactMode"], ["Level 0(A)", "contactMode"], ["Level 1", "preferredContactMode"], ["Level 1(A)", "preferredContactMode"]])("%s offers LinkedIn as a contact mode", (stage, field) => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage(stage);
    expect(optionLabels(document.getElementById(field)!)).toContain("LinkedIn");
  });

  it.each([
    ["Closed", "closureReason", ["Closed → Not Interested", "Closed → Irrelevant", "Closed → Wrong Number", "Closed → No Response"]],
    ["Invalid", "invalidReason", ["Irrelevant POC", "Wrong Number", "Duplicate"]],
    ["Hold", "holdReason", ["Hold → Call in Future", "Hold → No Response"]],
  ])("%s offers exactly the owner's reasons", (stage, field, reasons) => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage(stage);
    expect(optionLabels(document.getElementById(field)!).slice(1)).toEqual(reasons);
  });

  it("Level 3 offers the named meeting modes", () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage("Level 3");
    expect(optionLabels(document.getElementById("meetingMode")!)).toEqual(["Select Meeting Mode", "Google Meet", "Teams Call", "Zoom Call", "Onsite", "Phone Call"]);
  });

  it("Level 4 stores Next Action as the comment, once", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Level 4");
    fireEvent.change(document.getElementById("meetingCompletedDate")!, { target: { value: "2000-01-01" } });
    chooseOption(document.getElementById("meetingOutcome")!, "Positive");
    chooseOption(document.getElementById("decisionMakerPresent")!, "Yes");
    fireEvent.change(document.getElementById("nextAction")!, { target: { value: "Send the proposal" } });
    saveStage();
    expect(onSave.mock.calls[0][0].comment).toBe("Send the proposal");
    expect(onSave.mock.calls[0][0].stageDetails).toEqual({ meetingCompletedDate: "2000-01-01", meetingOutcome: "Positive", decisionMakerPresent: "Yes" });
  });

  it("Meeting Set has no Comment: the meeting note is required and saved as the activity's text", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" initialActivityType="Meeting Set" />);
    expect(screen.queryByPlaceholderText(/Add the activity note/)).toBeNull();
    const button = screen.getByRole("button", { name: "Save Activity" });
    expect(button).toBeDisabled();
    fireEvent.change(document.getElementById("followupDate")!, { target: { value: "2099-01-01" } });
    fireEvent.change(document.getElementById("followupTime")!, { target: { value: "10:00" } });
    fireEvent.change(screen.getByLabelText("Meeting note *"), { target: { value: "Demo for the HR team" } });
    fireEvent.click(button);
    expect(onSave.mock.calls[0][0]).toMatchObject({ activityType: "Meeting Set", comment: "Demo for the HR team", followupNote: "Demo for the HR team" });
  });
});

describe("ActivityModal: Add Activity types", () => {
  // The rounded shared drop-down: its options are read and picked by label (each value equals its label).
  const typeSelect = () => screen.getByLabelText("Type of activity");
  const typeComment = (text: string) => fireEvent.change(screen.getByPlaceholderText("Add the activity note, outcome, or next action"), { target: { value: text } });
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));

  it.each(["Created", "Level 2", "Level 6", "Closed"])("offers exactly the owner's fourteen types at %s, in order, with no Custom", (stage) => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage={stage as any} />);
    expect(optionLabels(typeSelect())).toEqual([
      "Call", "Ringing / No Response", "Meeting Set", "Disconnected", "Email", "SMS / WhatsApp", "LinkedIn Text",
      "Closed → Not Interested", "Closed → Irrelevant", "Closed → Wrong Number", "Hold → Call in Future", "Requirement Received",
      "Hold → No Response", "Closed → No Response",
    ]);
    expect(screen.queryByLabelText(/Activity name/)).not.toBeInTheDocument();
  });

  it("saves a picked type under its own name", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Level 2" />);
    chooseOption(typeSelect(), "Ringing / No Response");
    typeComment("No answer");
    save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ activityType: "Ringing / No Response", stage: "Level 2" }));
  });

  it("a Closed or Hold type is saved under its name and does not change the stage", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Level 6" />);
    chooseOption(typeSelect(), "Closed → Wrong Number");
    typeComment("Number belongs to someone else");
    save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ activityType: "Closed → Wrong Number", stage: "Level 6" }));
  });
});
