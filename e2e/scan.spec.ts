import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { barcodeBars } from "../lib/domain/barcode";
import { freshStart, signIn, signOut, watchErrors } from "./helpers";

/**
 * The camera is simulated: getUserMedia returns a canvas stream. With `native`,
 * the browser's BarcodeDetector is replaced by one that reports codes the test
 * queues; without it, built-in detection is removed so the ZXing WebAssembly
 * decoder must read a real barcode drawn on the canvas.
 */
async function fakeCamera(
  page: Page,
  opts: { native: true } | { native: false; bars: { x: number; w: number }[]; total: number },
) {
  await page.addInitScript((o) => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const draw = () => {
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, 640, 480);
      if (!o.native) {
        const unit = Math.max(2, Math.floor(560 / o.total));
        const left = Math.round((640 - o.total * unit) / 2);
        g.fillStyle = "#000";
        for (const b of o.bars) g.fillRect(left + b.x * unit, 140, b.w * unit, 200);
      }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      draw();
      setInterval(draw, 100);
      return canvas.captureStream(10);
    };
    const w = window as unknown as Record<string, unknown>;
    if (o.native) {
      const queue: string[] = [];
      w.__scanQueue = queue;
      w.BarcodeDetector = class {
        static async getSupportedFormats() {
          return ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"];
        }
        async detect() {
          const c = queue.shift();
          return c ? [{ rawValue: c, format: "code_128" }] : [];
        }
      };
    } else {
      Object.defineProperty(window, "BarcodeDetector", { value: undefined, configurable: true });
    }
  }, opts);
}

const scan = (page: Page, code: string) =>
  page.evaluate((c) => (window as unknown as { __scanQueue: string[] }).__scanQueue.push(c), code);

/** Reads a variation's barcode (or a sale's receipt number) from the demo data. */
async function store(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("bk-perfect-fit/demo-store")!));
}
async function barcodeOf(page: Page, productName: string, colour: string) {
  const d = await store(page);
  const p = d.products.find((x: { name: string }) => x.name === productName);
  return d.variations.find(
    (v: { productId: string; colour: string }) => v.productId === p.id && v.colour === colour,
  ).barcode as string;
}

test("sell: camera scans add items, explain receipts and unknown codes, and ignore repeats", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await fakeCamera(page, { native: true });
  await freshStart(page);
  await signIn(page, "musu");
  await page.goto("/sell/");
  const code = await barcodeOf(page, "Baseball Cap", "Black");

  await page.getByRole("button", { name: "Scan", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Scan items into the sale" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Each item is added as soon as it is read.")).toBeVisible();

  await scan(page, code);
  await expect(dialog.getByText("Added Baseball Cap · One size · Black.")).toBeVisible();
  // The same code seen again straight away (the camera sees it many times) adds nothing.
  await scan(page, code);
  await scan(page, "999000111");
  await expect(dialog.getByText("999000111 is not in the catalogue.")).toBeVisible();
  // A cashier cannot create products, so no create offer.
  await expect(dialog.getByRole("button", { name: /Create a product/ })).toHaveCount(0);
  await scan(page, "BK-20261201-0001");
  await expect(dialog.getByText(/is a receipt\. Use Returns/)).toBeVisible();

  await dialog.getByRole("button", { name: "Done scanning" }).click();
  await expect(dialog).toBeHidden();
  const cart = page.getByRole("list", { name: "Cart items" });
  await expect(cart.getByRole("listitem")).toHaveCount(1);
  await expect(cart.getByText("One size · Black · 1 ×")).toBeVisible();
  expect(errors).toEqual([]);
});

test("sell: without built-in detection, the bundled decoder reads a real barcode from the camera", async ({
  page,
}) => {
  const external: string[] = [];
  let wasm = 0;
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.hostname !== "localhost") external.push(r.url());
    if (u.pathname === "/zxing/zxing_reader.wasm") wasm++;
  });
  await freshStart(page);
  await signIn(page, "musu");
  const code = await barcodeOf(page, "Baseball Cap", "Black");
  const bars = barcodeBars(code);
  await fakeCamera(page, { native: false, bars: [...bars], total: bars.total });
  await page.goto("/sell/");

  await page.getByRole("button", { name: "Scan", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Scan items into the sale" });
  await expect(dialog.getByText("Added Baseball Cap · One size · Black.")).toBeVisible({
    timeout: 15_000,
  });
  await dialog.getByRole("button", { name: "Done scanning" }).click();
  await expect(page.getByRole("list", { name: "Cart items" }).getByRole("listitem")).toHaveCount(1);
  expect(wasm).toBe(1);
  expect(external).toEqual([]);
});

test("products: an unknown scanned code starts a new product carrying that barcode", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await fakeCamera(page, { native: true });
  await freshStart(page);
  await signIn(page, "grace");
  await page.goto("/products/");
  await page.getByRole("button", { name: "Scan", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Find a product by barcode" });
  await scan(page, "6291234567890");
  await expect(dialog.getByText("6291234567890 is not in the catalogue.")).toBeVisible();
  await dialog.getByRole("button", { name: "Create a product with this barcode" }).click();

  await expect(page.getByRole("heading", { name: "Add a product" })).toBeVisible();
  await expect(page.getByText(/Scanned barcode 6291234567890 will go on the first/)).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Linen Shorts");
  await page.getByLabel("Product SKU").fill("SR-LIN");
  await page.getByLabel("Sizes").fill("M, L");
  await page.getByLabel("Colours").fill("Beige");
  await page.getByRole("button", { name: "Add every size × colour" }).click();
  await expect(page.getByRole("textbox", { name: "Barcode for M Beige" })).toHaveValue(
    "6291234567890",
  );
  await expect(page.getByRole("textbox", { name: "Barcode for L Beige" })).toHaveValue("");

  // Scanning a barcode that another product already uses is refused.
  const taken = await barcodeOf(page, "Baseball Cap", "Black");
  await page.getByRole("button", { name: "Scan barcode for L Beige" }).click();
  const rowDialog = page.getByRole("dialog", { name: "Scan the barcode on the tag" });
  await scan(page, taken);
  await expect(rowDialog.getByText(/is already on Baseball Cap · One size · Black/)).toBeVisible();
  await rowDialog.getByRole("button", { name: "Close scanner" }).click();
  await expect(page.getByRole("textbox", { name: "Barcode for L Beige" })).toHaveValue("");

  // Scanning a known barcode on the products list opens that product.
  await page.goto("/products/");
  await page.getByRole("button", { name: "Scan", exact: true }).click();
  await scan(page, taken);
  await expect(page.getByRole("heading", { name: "Baseball Cap" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("stock and returns: scanning picks the item, and a receipt barcode opens its sale", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await fakeCamera(page, { native: true });
  await freshStart(page);
  await signIn(page, "james");
  const code = await barcodeOf(page, "Baseball Cap", "Black");
  await page.goto("/stock/?tab=adjust");
  await page.getByRole("button", { name: "Scan item" }).click();
  await scan(page, code);
  await expect(page.getByRole("dialog", { name: "Scan the item's barcode" })).toBeHidden();
  await expect(page.getByLabel("Product")).toHaveValue(/.+/);
  await expect(page.getByLabel("Size and colour").locator("option:checked")).toHaveText(
    /One size · Black/,
  );

  await signOut(page);
  await signIn(page, "grace");
  const d = await store(page);
  const recent = [...d.sales].sort((a: { timestamp: string }, b: { timestamp: string }) =>
    b.timestamp.localeCompare(a.timestamp),
  )[0];
  await page.goto("/returns/");
  await page.getByRole("button", { name: "Scan receipt" }).click();
  await scan(page, "SH-OXF-BLU-M");
  await expect(page.getByText(/not a receipt barcode/)).toBeVisible();
  await scan(page, recent.receiptNo);
  await expect(page.getByRole("heading", { name: "Return items" })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    test("the open scanner has no accessibility violations", async ({ page }) => {
      await fakeCamera(page, { native: true });
      await freshStart(page);
      await signIn(page, "musu");
      await page.goto("/sell/");
      await page.getByRole("button", { name: "Scan", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Scan items into the sale" });
      await scan(page, "999000111");
      await expect(dialog.getByText("999000111 is not in the catalogue.")).toBeVisible();
      await dialog.getByRole("button", { name: "Type the code instead" }).click();
      const r = await new AxeBuilder({ page })
        .include("dialog[open]")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(
        r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`),
      ).toEqual([]);
    });
  });
}
