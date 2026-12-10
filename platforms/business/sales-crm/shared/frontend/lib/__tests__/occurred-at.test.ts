import { istParts, occurredAtError, occurredAtForRequest, occurredAtInstant, OCCURRED_AT_PAST_ERROR, OCCURRED_AT_REQUIRED_ERROR } from "../occurred-at";

describe("occurred-at (the Date & time picker's rules)", () => {
  const now = new Date("2026-12-10T05:00:00.000Z"); // 10:30 IST

  it("reads an instant as an IST date and minute, whatever the browser's zone", () => {
    expect(istParts(now)).toEqual({ date: "2026-12-10", time: "10:30" });
    expect(istParts(new Date("2026-12-09T19:00:00.000Z"))).toEqual({ date: "2026-12-10", time: "00:30" });
  });

  it("joins the parts into the zoned instant the server requires", () => {
    expect(occurredAtInstant({ date: "2026-11-20", time: "16:45" })).toBe("2026-11-20T16:45:00+05:30");
    expect(new Date(occurredAtInstant({ date: "2026-11-20", time: "16:45" })).toISOString()).toBe("2026-11-20T11:15:00.000Z");
  });

  it("accepts now and any later time, refuses an earlier one, and asks for a missing part", () => {
    expect(occurredAtError({ date: "2026-12-10", time: "10:30" }, new Date(now.getTime() + 45_000))).toBe(""); // the current minute is now
    expect(occurredAtError({ date: "2026-12-10", time: "10:31" }, now)).toBe("");
    expect(occurredAtError({ date: "2099-01-01", time: "00:00" }, now)).toBe("");
    expect(occurredAtError({ date: "2026-12-10", time: "10:29" }, now)).toBe(OCCURRED_AT_PAST_ERROR);
    expect(occurredAtError({ date: "2026-12-09", time: "23:59" }, now)).toBe(OCCURRED_AT_PAST_ERROR);
    expect(occurredAtError({ date: "", time: "10:00" }, now)).toBe(OCCURRED_AT_REQUIRED_ERROR);
    expect(occurredAtError({ date: "2026-12-10", time: "" }, now)).toBe(OCCURRED_AT_REQUIRED_ERROR);
  });

  it("sends nothing while the picker is on the time it opened with, otherwise the chosen instant", () => {
    const opened = { date: "2026-12-10", time: "10:30" };
    expect(occurredAtForRequest(opened, opened)).toBeUndefined();
    expect(occurredAtForRequest({ date: "2026-12-09", time: "10:30" }, opened)).toBe("2026-12-09T10:30:00+05:30");
    expect(occurredAtForRequest({ date: "2026-12-10", time: "08:00" }, opened)).toBe("2026-12-10T08:00:00+05:30");
  });
});
