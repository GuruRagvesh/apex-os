import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import ActivityModal from "../ActivityModal";
import FulfillmentOwnerPicker from "../FulfillmentOwnerPicker";
import { STAGE_FORMS } from "../../../shared/types/stage-forms";
import { chooseOption, openOptionLabels, optionLabels, selectedLabel } from "@apex/shared-ui/testing/select-helpers";

let mockActions: string[] = ["requirements.manage"];
const mockOwners = jest.fn();
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmRequirementsApi: { sourcingOwners: (...args: unknown[]) => mockOwners(...args) },
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));

const UMA = { id: "u9", name: "Uma Sourcing", department: "Sourcing" };
const SAM = { id: "u8", name: "Sam Sourcer", department: null };
beforeEach(() => { jest.clearAllMocks(); mockActions = ["requirements.manage"]; mockOwners.mockResolvedValue([UMA, SAM]); });

const select = () => screen.getByLabelText("Fulfillment Owner") as HTMLButtonElement;
const NO_OWNER = "No fulfilment owner (open to anyone doing sourcing work)";
const optionTexts = () => optionLabels(select());
// Inside waitFor: opens the list once and reads it (opening and closing on every retry would keep waitFor re-running).
const openOptionTexts = () => openOptionLabels(select());

describe("Fulfillment Owner picker", () => {
  it("loads the eligible people from the server (bounded to 25) and lists them with their team when there is one", async () => {
    render(<FulfillmentOwnerPicker id="fulfillmentOwner" label="Fulfillment Owner" value="" onChange={jest.fn()} />);
    expect(screen.getByText(/Loading people who can do sourcing work/)).toBeInTheDocument();
    await waitFor(() => expect(openOptionTexts()).toContain("Uma Sourcing · Sourcing"));
    expect(optionTexts()).toEqual(["No fulfilment owner (open to anyone doing sourcing work)", "Uma Sourcing · Sourcing", "Sam Sourcer"]);
    expect(mockOwners).toHaveBeenCalledWith({ search: undefined, limit: 25 }, expect.any(AbortSignal));
  });

  it("reports the chosen user id, and 'no owner' as an empty value", async () => {
    const onChange = jest.fn();
    const { rerender } = render(<FulfillmentOwnerPicker id="fulfillmentOwner" label="Fulfillment Owner" value="" onChange={onChange} />);
    await waitFor(() => expect(openOptionTexts()).toContain("Sam Sourcer"));
    chooseOption(select(), "Sam Sourcer");
    expect(onChange).toHaveBeenLastCalledWith("u8");
    // The drop-down reports only a change, so hold u8 as the value before choosing "no owner".
    rerender(<FulfillmentOwnerPicker id="fulfillmentOwner" label="Fulfillment Owner" value="u8" onChange={onChange} />);
    chooseOption(select(), NO_OWNER);
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("searches by name after a short pause, sending the trimmed text", async () => {
    jest.useFakeTimers();
    try {
      render(<FulfillmentOwnerPicker id="fulfillmentOwner" label="Fulfillment Owner" value="" onChange={jest.fn()} />);
      await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      mockOwners.mockClear();
      fireEvent.change(screen.getByLabelText("Search Fulfillment Owner"), { target: { value: "  uma " } });
      expect(mockOwners).not.toHaveBeenCalled();
      await act(async () => { await jest.advanceTimersByTimeAsync(300); });
      expect(mockOwners).toHaveBeenLastCalledWith({ search: "uma", limit: 25 }, expect.any(AbortSignal));
    } finally { jest.useRealTimers(); }
  });

  it("says so when no one is eligible, and when a search matches no one; the 'no owner' choice stays available", async () => {
    mockOwners.mockResolvedValue([]);
    render(<FulfillmentOwnerPicker id="fulfillmentOwner" label="Fulfillment Owner" value="" onChange={jest.fn()} />);
    expect(await screen.findByText(/No one is eligible for sourcing work right now/)).toBeInTheDocument();
    expect(optionTexts()).toEqual(["No fulfilment owner (open to anyone doing sourcing work)"]);
  });

  it("an error shows an alert with Try again, which loads the list again", async () => {
    mockOwners.mockRejectedValueOnce(new Error("boom"));
    render(<FulfillmentOwnerPicker id="fulfillmentOwner" label="Fulfillment Owner" value="" onChange={jest.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(openOptionTexts()).toContain("Sam Sourcer"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a person already chosen stays visible after a search that no longer lists them", async () => {
    const Harness = () => {
      const [value, setValue] = (require("react") as typeof import("react")).useState("");
      return <FulfillmentOwnerPicker id="fulfillmentOwner" label="Fulfillment Owner" value={value} onChange={setValue} />;
    };
    render(<Harness />);
    await waitFor(() => expect(openOptionTexts()).toContain("Uma Sourcing · Sourcing"));
    chooseOption(select(), "Uma Sourcing · Sourcing");
    mockOwners.mockResolvedValue([SAM]);
    fireEvent.change(screen.getByLabelText("Search Fulfillment Owner"), { target: { value: "sam" } });
    await waitFor(() => expect(openOptionTexts()).not.toContain("Uma Sourcing · Sourcing"));
    expect(selectedLabel(select())).toBe("Uma Sourcing"); // u9, kept as the chosen person
    expect(optionTexts()).toContain("Uma Sourcing");
  });
});

describe("Fulfillment Owner in the Level 4(A) stage form", () => {
  const pickStage = (stage: string) => chooseOption(screen.getByLabelText("New Stage"), STAGE_FORMS[stage as keyof typeof STAGE_FORMS].title);
  const comment = (text: string) => fireEvent.change(screen.getByLabelText(/Stage Comment/), { target: { value: text } });
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Activity" }));

  it("is offered only on Level 4(A), only with requirements.manage, and is not asked for without it", async () => {
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage("Level 4(A)");
    expect(select()).toBeInTheDocument();
    pickStage("Level 3(A)");
    expect(screen.queryByLabelText("Fulfillment Owner")).not.toBeInTheDocument();
  });

  it("without requirements.manage there is no picker and no list is requested", () => {
    mockActions = [];
    render(<ActivityModal onClose={jest.fn()} onSave={jest.fn()} initialStage="Cold" stageChangeMode />);
    pickStage("Level 4(A)");
    expect(screen.queryByLabelText("Fulfillment Owner")).not.toBeInTheDocument();
    expect(mockOwners).not.toHaveBeenCalled();
  });

  it("the chosen person travels with the title; without a title an owner alone is refused with an explanation", async () => {
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Level 4(A)");
    await waitFor(() => expect(openOptionTexts()).toContain("Sam Sourcer"));
    chooseOption(select(), "Sam Sourcer");
    comment("Requirement received");
    save();
    expect(screen.getByText(/Add a title to create the requirement/)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById("requirementTitle")!, { target: { value: "AWS training" } });
    save();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect((onSave.mock.calls[0][0] as any).stageDetails).toEqual({ requirementTitle: "AWS training", fulfillmentOwner: "u8" });
  });

  it("a person without requirements.manage never has an owner sent, even if one was somehow in the form state", () => {
    mockActions = [];
    const onSave = jest.fn();
    render(<ActivityModal onClose={jest.fn()} onSave={onSave} initialStage="Cold" stageChangeMode />);
    pickStage("Level 4(A)");
    comment("Moving on");
    save();
    expect(JSON.stringify((onSave.mock.calls[0][0] as any).stageDetails)).not.toMatch(/fulfillmentOwner/);
  });
});
