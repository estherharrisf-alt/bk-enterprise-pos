import { describe, expect, it } from "vitest";
import { createRepeatGuard, matchCode, normaliseCode } from "./scan";

const products = [
  {
    id: "p1",
    variations: [
      { id: "v1", sku: "SH-OXF-BLU-M", barcode: "6200000000017" },
      { id: "v2", sku: "SH-OXF-BLU-L", barcode: "" },
    ],
  },
  { id: "p2", variations: [{ id: "v3", sku: "AC-CAP-BLA-OS", barcode: "012345678905" }] },
];

describe("scanned codes", () => {
  it("normalises spaces, scanner control characters and letter case", () => {
    expect(normaliseCode(" 6200 0000 00017\r\n")).toBe("6200000000017");
    expect(normaliseCode("bk-20261224-0005\u200b")).toBe("BK-20261224-0005");
  });

  it("finds a variation by barcode, then by SKU", () => {
    const byBarcode = matchCode(products, "6200000000017");
    expect(byBarcode.kind === "variation" && byBarcode.variation.id).toBe("v1");
    const bySku = matchCode(products, "sh-oxf-blu-l");
    expect(bySku.kind === "variation" && bySku.variation.id).toBe("v2");
  });

  it("treats a UPC-A code and its EAN-13 form (leading zero) as the same code", () => {
    const m = matchCode(products, "0012345678905");
    expect(m.kind === "variation" && m.variation.id).toBe("v3");
  });

  it("never matches an empty barcode", () => {
    expect(matchCode(products, "0").kind).toBe("unknown");
  });

  it("recognises a receipt number and reports unknown codes", () => {
    expect(matchCode(products, "BK-20261224-0005")).toEqual({
      kind: "receipt",
      receiptNo: "BK-20261224-0005",
    });
    expect(matchCode(products, "999")).toEqual({ kind: "unknown", code: "999" });
  });

  it("ignores the same code seen again within the window, but not a different one", () => {
    const accept = createRepeatGuard(1500);
    expect(accept("A", 0)).toBe(true);
    expect(accept("A", 400)).toBe(false);
    expect(accept("B", 500)).toBe(true);
    expect(accept("B", 2100)).toBe(true);
    expect(accept("A", 2200)).toBe(true);
  });
});
