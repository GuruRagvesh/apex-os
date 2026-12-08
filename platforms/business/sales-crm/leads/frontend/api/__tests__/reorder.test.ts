import { moveByKey } from "../reorder";

describe("moveByKey", () => {
  const list = ["a", "b", "c", "d"];
  const id = (x: string) => x;
  it("moves an entry forward or backward to the target's place", () => {
    expect(moveByKey(list, id, "a", "c")).toEqual(["b", "c", "a", "d"]);
    expect(moveByKey(list, id, "d", "b")).toEqual(["a", "d", "b", "c"]);
  });
  it("returns the same list for a missing key or the same key", () => {
    expect(moveByKey(list, id, "a", "a")).toBe(list);
    expect(moveByKey(list, id, "x", "a")).toBe(list);
  });
});
