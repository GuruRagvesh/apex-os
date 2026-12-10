import { act, fireEvent, render, screen } from "@testing-library/react";
import OccurredAtPicker, { useOccurredAt, type OccurredAtState } from "../OccurredAtPicker";
import { istParts } from "../../lib/occurred-at";

let latest: OccurredAtState;
function Harness({ label }: { label?: string }) {
  const state = useOccurredAt();
  latest = state;
  return <OccurredAtPicker id="when" state={state} label={label} />;
}

const dateInput = () => screen.getByLabelText("Date & time: date") as HTMLInputElement;
const timeInput = () => screen.getByLabelText("Date & time: time") as HTMLInputElement;
const daysFromNow = (days: number) => istParts(new Date(Date.now() + days * 86_400_000)).date;

describe("OccurredAtPicker", () => {
  it("is a labelled group that opens on the current IST date and time, with today as the earliest date", () => {
    render(<Harness />);
    expect(screen.getByRole("group", { name: "Date & time" })).toBeInTheDocument();
    const now = istParts();
    expect(dateInput().value).toBe(now.date);
    expect(dateInput()).toHaveAttribute("min", now.date);
    expect(timeInput().value).toMatch(/^\d{2}:\d{2}$/);
    // On today the time cannot go before the current minute; on a later day any time is allowed.
    expect(timeInput()).toHaveAttribute("min");
    fireEvent.change(dateInput(), { target: { value: daysFromNow(1) } });
    expect(timeInput()).not.toHaveAttribute("min");
  });

  it("resolves to no time while left on now, and to the chosen instant after a change", () => {
    render(<Harness />);
    let result: ReturnType<OccurredAtState["resolve"]> = { ok: false };
    act(() => { result = latest.resolve(); });
    expect(result).toEqual({ ok: true, occurredAt: undefined });
    fireEvent.change(dateInput(), { target: { value: "2099-01-15" } });
    fireEvent.change(timeInput(), { target: { value: "14:05" } });
    act(() => { result = latest.resolve(); });
    expect(result).toEqual({ ok: true, occurredAt: "2099-01-15T14:05:00+05:30" });
  });

  it("refuses a past date with a message tied to the inputs, and clears it when the value changes", () => {
    render(<Harness />);
    fireEvent.change(dateInput(), { target: { value: daysFromNow(-2) } });
    let result: ReturnType<OccurredAtState["resolve"]> = { ok: true, occurredAt: undefined };
    act(() => { result = latest.resolve(); });
    expect(result).toEqual({ ok: false });
    expect(screen.getByRole("alert")).toHaveTextContent("Date & time cannot be in the past");
    expect(dateInput()).toHaveAttribute("aria-invalid", "true");
    expect(dateInput()).toHaveAttribute("aria-describedby", "when-error");
    fireEvent.change(dateInput(), { target: { value: daysFromNow(2) } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reset() returns to now", () => {
    render(<Harness />);
    fireEvent.change(dateInput(), { target: { value: "2099-01-15" } });
    act(() => latest.reset());
    expect(dateInput().value).toBe(istParts().date);
  });

  it("takes a custom label", () => {
    render(<Harness label="Due" />);
    expect(screen.getByRole("group", { name: "Due" })).toBeInTheDocument();
    expect(screen.getByLabelText("Due: date")).toBeInTheDocument();
  });
});
