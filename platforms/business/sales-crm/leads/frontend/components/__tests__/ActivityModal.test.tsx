import { render, screen, fireEvent } from "@testing-library/react";
import ActivityModal from "../ActivityModal";

const pickStage = (stage: string) => fireEvent.change(screen.getByLabelText("New Stage"), { target: { value: stage } });
const comment = (text: string) => fireEvent.change(screen.getByLabelText(/Stage Comment/), { target: { value: text } });
const saveStage = () => fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));

describe("ActivityModal: stage change", () => {
  it("offers all 17 server stages, including Level 3(A) and Level 4(B)", () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    const options = [...(screen.getByLabelText("New Stage") as HTMLSelectElement).options].map((o) => o.value);
    expect(options).toEqual(expect.arrayContaining(["Level 3(A)", "Level 4(A)", "Level 4(B)", "Hold"]));
    expect(options.filter((o) => o !== "Custom")).toHaveLength(17);
  });

  it.each(["Level 3(A)", "Level 4(A)"])("%s shows a note instead of requirement inputs, and saving still works with just a comment", (stage) => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage(stage);
    expect(screen.getByRole("note")).toHaveTextContent("not available yet");
    for (const id of ["requirementTitle", "requirementDetails", "requirementPriority", "fulfillmentOwner"]) {
      expect(document.getElementById(id)).toBeNull();
    }
    comment("Requirement received");
    saveStage();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect((onSave.mock.calls[0][0] as any)).toMatchObject({ stage, comment: "Requirement received" });
  });

  it("requires a stage comment and the stage's own required fields", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Level 4(B)");
    saveStage();
    expect(screen.getByText("Comment is required")).toBeInTheDocument();
    comment("Training confirmed");
    saveStage();
    expect(screen.getAllByText("This field is required").length).toBeGreaterThan(0);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("turns a stage's scheduled action into follow-up date, time and note on the activity", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Hold");
    fireEvent.change(document.getElementById("holdReason")!, { target: { value: "Budget freeze" } });
    fireEvent.change(document.getElementById("revisitDate")!, { target: { value: "2099-02-03" } });
    fireEvent.change(document.getElementById("revisitTime")!, { target: { value: "11:15" } });
    fireEvent.change(document.getElementById("futureRequirementNote")!, { target: { value: "Call after budget" } });
    comment("Parked");
    saveStage();
    expect((onSave.mock.calls[0][0] as any)).toMatchObject({ stage: "Hold", followupDate: "2099-02-03", followupTime: "11:15", followupNote: "Call after budget" });
  });

  it("shows the reason a failed save came back with, above the buttons", () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode submitError="The lead stage changed while you were saving." />);
    expect(screen.getByRole("alert")).toHaveTextContent("stage changed while you were saving");
  });
});

describe("ActivityModal: ordinary activity and note", () => {
  it("needs a comment, and a scheduled follow-up needs a future date and a time", () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" />);
    expect(screen.getByRole("button", { name: "Save Activity" })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText(/Add the activity note/), { target: { value: "Sent the deck" } });
    fireEvent.click(screen.getByLabelText("Schedule a follow-up"));
    fireEvent.change(document.getElementById("followupDate")!, { target: { value: "2000-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));
    expect(screen.getByText("Date must be in the future")).toBeInTheDocument();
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
  });
});
