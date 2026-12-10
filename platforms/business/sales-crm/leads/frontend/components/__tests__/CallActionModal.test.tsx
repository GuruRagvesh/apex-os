import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CallActionModal from "../CallActionModal";
import { makeLead, serverError } from "../../__tests__/test-utils";
import { chooseOption, optionLabels } from "@apex/shared-ui/testing/select-helpers";

function setup(onLogCall = jest.fn(async () => undefined), lead = makeLead()) {
  const onClose = jest.fn();
  render(<CallActionModal isOpen onClose={onClose} lead={lead} onLogCall={onLogCall} />);
  return { onLogCall, onClose };
}
const fillNotes = (text = "Spoke to Asha") => fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: text } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Call Log" }));

describe("CallActionModal", () => {
  it("renders nothing when closed", () => {
    render(<CallActionModal isOpen={false} onClose={jest.fn()} lead={makeLead()} onLogCall={jest.fn()} />);
    expect(screen.queryByText("Log Call")).not.toBeInTheDocument();
  });

  it("offers the primary and alternate numbers and needs notes before it can save", () => {
    setup(jest.fn(), makeLead({ alternateNumber: "+919000000002" }));
    const phone = screen.getByLabelText("Phone Number Used");
    expect(optionLabels(phone)).toEqual(["+919000000001 (Primary)", "+919000000002 (Alternate)"]);
    expect(screen.getByRole("button", { name: "Save Call Log" })).toBeDisabled();
    fillNotes();
    expect(screen.getByRole("button", { name: "Save Call Log" })).toBeEnabled();
  });

  it("asks for both the follow-up date and time, or neither", () => {
    setup();
    fillNotes();
    fireEvent.change(screen.getByLabelText(/Follow-up Date/), { target: { value: "2099-01-01" } });
    expect(screen.getByText("Add both follow-up date and time, or leave both empty.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Call Log" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Follow-up Time/), { target: { value: "10:30" } });
    expect(screen.getByRole("button", { name: "Save Call Log" })).toBeEnabled();
  });

  it("sends the outcome, duration, notes and follow-up with a key, then closes", async () => {
    const { onLogCall, onClose } = setup();
    chooseOption(screen.getByLabelText("Call Outcome"), "Callback requested");
    fireEvent.change(screen.getByLabelText("Duration (Minutes)"), { target: { value: "7" } });
    fillNotes("Wants a callback");
    fireEvent.change(screen.getByLabelText(/Follow-up Date/), { target: { value: "2099-01-01" } });
    fireEvent.change(screen.getByLabelText(/Follow-up Time/), { target: { value: "10:30" } });
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [data, key] = (onLogCall.mock.calls[0] as unknown) as [any, string];
    expect(data).toMatchObject({ phoneUsed: "+919000000001", callOutcome: "Callback requested", durationMinutes: 7, notes: "Wants a callback", followupDate: "2099-01-01", followupTime: "10:30" });
    expect(key).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("keeps the dialog open with the server's reason when saving fails, and retries with the same key", async () => {
    const onLogCall = jest.fn()
      .mockRejectedValueOnce(serverError(409, "This idempotency key was already used for different Sales CRM work."))
      .mockResolvedValueOnce(undefined);
    const { onClose } = setup(onLogCall);
    fillNotes();
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("already used");
    expect(onClose).not.toHaveBeenCalled();
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const keys = onLogCall.mock.calls.map((call) => (call as unknown[])[1]);
    expect(keys[0]).toBe(keys[1]); // a retry is the same call log on the server
  });

  it("does not submit twice while a save is in flight", async () => {
    let finish: () => void = () => undefined;
    const onLogCall = jest.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    setup(onLogCall);
    fillNotes();
    save();
    const busy = await screen.findByRole("button", { name: "Saving..." });
    expect(busy).toBeDisabled();
    fireEvent.click(busy);
    expect(onLogCall).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.queryByText("Saving...")).not.toBeInTheDocument());
  });

  it("starts a call through tel: only when asked to", () => {
    const onStartCall = jest.fn();
    render(<CallActionModal isOpen onClose={jest.fn()} lead={makeLead()} onLogCall={jest.fn()} onStartCall={onStartCall} />);
    fireEvent.click(screen.getByRole("button", { name: /Start Call/ }));
    expect(onStartCall).toHaveBeenCalledWith("+919000000001");
  });
});

describe("CallActionModal: Date & time picker", () => {
  it("sends no time while the picker was left on now (the server stamps it)", async () => {
    const first = setup();
    fillNotes();
    save();
    await waitFor(() => expect(first.onClose).toHaveBeenCalled());
    expect((first.onLogCall.mock.calls[0] as any)[0].occurredAt).toBeUndefined();
  });
  it("sends the chosen later time", async () => {
    const tomorrow = new Date(Date.now() + 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const { onLogCall, onClose } = setup();
    fireEvent.change(screen.getByLabelText("Date & time: date"), { target: { value: tomorrow } });
    fireEvent.change(screen.getByLabelText("Date & time: time"), { target: { value: "18:20" } });
    fillNotes();
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((onLogCall.mock.calls[0] as any)[0].occurredAt).toBe(`${tomorrow}T18:20:00+05:30`);
  });
});
