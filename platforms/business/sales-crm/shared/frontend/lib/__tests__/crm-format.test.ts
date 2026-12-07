import { blankToUndefined, duplicateField, formatDate, formatMoney, initialsOf, isEmail, isStaleRecordError, isWebAddress, istInstant, listText, localToday, newRequestKey, parseList, uniqueList } from "../crm-format";

describe("crm-format", () => {
  it("initials are up to two capitals, with a safe fallback", () => {
    expect(initialsOf("Acme Training Ltd")).toBe("AT");
    expect(initialsOf("cisco")).toBe("C");
    expect(initialsOf("   ")).toBe("?");
  });

  it("lists drop blanks and repeats, keep order, and round-trip through the comma field", () => {
    expect(uniqueList([" Pune ", "Pune", "", "Mumbai"])).toEqual(["Pune", "Mumbai"]);
    expect(uniqueList(null)).toEqual([]);
    expect(parseList("Bengaluru, Mumbai,, Bengaluru ")).toEqual(["Bengaluru", "Mumbai"]);
    expect(listText(["A", "B", "A"])).toBe("A, B");
  });

  it("dates are readable and never throw", () => {
    expect(formatDate(null)).toBe("–");
    expect(formatDate("not a date")).toBe("–");
    expect(formatDate("2026-11-05T10:00:00.000Z")).toMatch(/2026/);
  });

  it("money: null is Hidden (never 0 or blank), numbers are rupees", () => {
    expect(formatMoney(null)).toBe("Hidden");
    expect(formatMoney(undefined)).toBe("Hidden");
    expect(formatMoney("abc")).toBe("Hidden");
    expect(formatMoney("12500.00")).toBe("₹12,500");
    expect(formatMoney(0)).toBe("₹0");
  });

  it("follow-up times are India time with an explicit offset; a missing time defaults to 09:00", () => {
    expect(istInstant("2026-11-05", "10:30")).toBe("2026-11-05T10:30:00+05:30");
    expect(istInstant("2026-11-05")).toBe("2026-11-05T09:00:00+05:30");
    expect(istInstant("2026-11-05", " ")).toBe("2026-11-05T09:00:00+05:30");
    expect(localToday(new Date(2026, 10, 5))).toBe("2026-11-05");
  });

  it("recognises the stale-record and duplicate-record codes", () => {
    expect(isStaleRecordError({ status: 409, code: "SALES_CRM_STALE_RECORD" })).toBe(true);
    expect(isStaleRecordError({ status: 409, code: "SALES_CRM_DUPLICATE_RECORD" })).toBe(false);
    expect(isStaleRecordError(null)).toBe(false);
    expect(duplicateField({ code: "SALES_CRM_DUPLICATE_RECORD", field: "pocEmail" })).toBe("pocEmail");
    expect(duplicateField({ code: "SALES_CRM_DUPLICATE_RECORD", field: null })).toBeNull();
    expect(duplicateField({ code: "OTHER", field: "x" })).toBeNull();
  });

  it("request keys are unique, long enough for the server's 8-character minimum and use only allowed characters", () => {
    const a = newRequestKey();
    expect(a).not.toBe(newRequestKey());
    expect(a).toMatch(/^[A-Za-z0-9._:-]{8,200}$/);
  });

  it("email, web address and blank helpers", () => {
    expect(isEmail("a@b.co")).toBe(true);
    expect(isEmail("a@b")).toBe(false);
    expect(isEmail("a b@c.co")).toBe(false);
    expect(isWebAddress("https://x.test/a")).toBe(true);
    expect(isWebAddress("x.test")).toBe(false);
    expect(isWebAddress("ftp://x.test")).toBe(false);
    expect(blankToUndefined("  ")).toBeUndefined();
    expect(blankToUndefined(" x ")).toBe("x");
  });
});

describe("personName", () => {
  const { personName } = jest.requireActual("../crm-format");
  it("trims, and falls back when there is no name", () => {
    expect(personName({ name: " Omar " })).toBe("Omar");
    expect(personName(null)).toBe("–");
    expect(personName({ name: "  " }, "Unassigned")).toBe("Unassigned");
  });
});
