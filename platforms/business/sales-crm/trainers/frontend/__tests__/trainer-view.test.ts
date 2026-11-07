import { availabilityLabel, availabilityTone, documentCategoryLabel, experienceText, ratingText, sizeText, trainerInitials, trainerName } from "../lib/trainer-view";

describe("trainer view helpers", () => {
  it("availability is a label and a tone, with a readable fallback", () => {
    expect(availabilityLabel("AVAILABLE")).toBe("Available");
    expect(availabilityLabel("ASSIGNED_BUSY")).toBe("Assigned / busy");
    expect(availabilityLabel("ON_LEAVE")).toBe("On leave");
    expect(availabilityLabel("SOMETHING_NEW")).toBe("something new");
    expect(availabilityTone("AVAILABLE")).toBe("success");
    expect(availabilityTone("ASSIGNED_BUSY")).toBe("warning");
    expect(availabilityTone("ON_LEAVE")).toBe("danger");
  });

  it("names and initials", () => {
    expect(trainerName({ firstName: "Ravi", lastName: "Kumar" })).toBe("Ravi Kumar");
    expect(trainerName({ firstName: "Meera", lastName: "" })).toBe("Meera");
    expect(trainerInitials({ firstName: "ravi", lastName: "kumar" })).toBe("RK");
    expect(trainerInitials({ firstName: "", lastName: "" })).toBe("?");
  });

  it("a rating of nothing is never shown as zero", () => {
    expect(ratingText(null)).toBe("No ratings yet");
    expect(ratingText(undefined)).toBe("No ratings yet");
    expect(ratingText(4.25)).toBe("4.3 / 5");
    expect(ratingText(4, 1)).toBe("4.0 / 5 (1 review)");
    expect(ratingText(4, 3)).toBe("4.0 / 5 (3 reviews)");
  });

  it("experience, sizes and document categories", () => {
    expect(experienceText(null)).toBe("Experience not recorded");
    expect(experienceText(0)).toBe("0+ years");
    expect(experienceText(8)).toBe("8+ years");
    expect(sizeText(0)).toBe("");
    expect(sizeText(500)).toBe("500 B");
    expect(sizeText(2048)).toBe("2 KB");
    expect(sizeText(3 * 1024 * 1024)).toBe("3.0 MB");
    expect(documentCategoryLabel("RESUME")).toBe("Resume");
    expect(documentCategoryLabel("IDENTITY")).toBe("Identity");
  });
});
