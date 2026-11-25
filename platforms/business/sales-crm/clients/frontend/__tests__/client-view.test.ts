import { contactName, locationsText, parseLocations, uniqueLocations } from "../lib/client-view";

describe("client view helpers (the shared formatting is tested with the shared library)", () => {
  it("names a contact from first and last name, tolerating a missing last name or contact", () => {
    expect(contactName({ firstName: "Asha", lastName: "Rao" })).toBe("Asha Rao");
    expect(contactName({ firstName: "Asha", lastName: "" })).toBe("Asha");
    expect(contactName(null)).toBe("");
  });

  it("uses the shared list helpers for locations", () => {
    expect(uniqueLocations([" Pune ", "Pune", "", "Mumbai"])).toEqual(["Pune", "Mumbai"]);
    expect(parseLocations("Bengaluru, Mumbai,, Bengaluru ")).toEqual(["Bengaluru", "Mumbai"]);
    expect(locationsText(["A", "B", "A"])).toBe("A, B");
  });
});
