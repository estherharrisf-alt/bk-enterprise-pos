import { describe, expect, it } from "vitest";
import { compareValues, pageInfo, pageWindow, sortItems } from "./table";

describe("table sorting", () => {
  it("sorts numbers numerically and text naturally, case-insensitively", () => {
    expect(sortItems([10, 9, 100], (x) => x, "asc")).toEqual([9, 10, 100]);
    expect(sortItems(["EU 41", "eu 40", "EU 39"], (x) => x, "asc")).toEqual([
      "EU 39",
      "eu 40",
      "EU 41",
    ]);
    expect(sortItems(["Size 10", "Size 9"], (x) => x, "asc")).toEqual(["Size 9", "Size 10"]);
  });

  it("is stable and keeps blanks last in both directions", () => {
    const rows = [
      { n: "b", v: 1 },
      { n: "blank", v: null },
      { n: "a", v: 1 },
      { n: "c", v: 2 },
    ];
    expect(sortItems(rows, (r) => r.v, "asc").map((r) => r.n)).toEqual(["b", "a", "c", "blank"]);
    expect(sortItems(rows, (r) => r.v, "desc").map((r) => r.n)).toEqual(["c", "b", "a", "blank"]);
    expect(compareValues("", "x")).toBe(1);
  });

  it("does not change the input array", () => {
    const input = [3, 1, 2];
    sortItems(input, (x) => x, "asc");
    expect(input).toEqual([3, 1, 2]);
  });
});

describe("table paging", () => {
  it("clamps the page and reports the rows shown", () => {
    expect(pageInfo(246, 25, 1)).toEqual({ page: 1, pageCount: 10, from: 1, to: 25, total: 246 });
    expect(pageInfo(246, 25, 10)).toMatchObject({ from: 226, to: 246 });
    expect(pageInfo(246, 25, 99)).toMatchObject({ page: 10 });
    expect(pageInfo(0, 25, 3)).toEqual({ page: 1, pageCount: 1, from: 0, to: 0, total: 0 });
  });

  it("shows first, last and neighbours, with gaps only for two or more skipped pages", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(1, 5)).toEqual([1, 2, "gap", 5]);
    expect(pageWindow(5, 12)).toEqual([1, "gap", 4, 5, 6, "gap", 12]);
    expect(pageWindow(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
