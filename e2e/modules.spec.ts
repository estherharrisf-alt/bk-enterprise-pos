import { expect, test, type Page } from "@playwright/test";
import { freshStart, signIn, signOut, watchErrors } from "./helpers";

async function pickVariation(page: Page, product: RegExp, option: string) {
  const productSelect = page.getByLabel("Product", { exact: true });
  const pValue = await productSelect
    .locator("option", { hasText: product })
    .first()
    .getAttribute("value");
  await productSelect.selectOption(pValue!);
  const vSelect = page.getByLabel("Size and colour");
  const opt = vSelect.locator("option", { hasText: option }).first();
  const text = (await opt.textContent()) ?? "";
  await vSelect.selectOption((await opt.getAttribute("value"))!);
  return Number(/(-?\d+) in stock/.exec(text)?.[1] ?? NaN);
}

async function stockOf(page: Page, sku: string) {
  await page.goto("/stock/");
  await page.getByPlaceholder("Search product, colour, SKU or barcode").fill(sku);
  const row = page
    .getByRole("region", { name: "Stock levels" })
    .getByRole("row", { name: new RegExp(sku) });
  await expect(row).toHaveCount(1);
  return Number(await row.getByRole("cell").nth(4).textContent());
}

test.beforeEach(async ({ page }) => {
  await freshStart(page);
});

test("manager adds a product with sizes, prices and opening stock", async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, "grace");
  await page.goto("/products/");
  await page.getByRole("link", { name: "New product" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Linen Shorts");
  await page.getByLabel("Product SKU").fill("SR-LIN");
  await page.getByLabel("Sizes").fill("M, L");
  await page.getByLabel("Colours").fill("Beige");
  await page.getByRole("button", { name: "Add every size × colour" }).click();
  await page.getByLabel("USD price for M Beige").fill("18.00");
  await page.getByLabel("USD price for L Beige").fill("18.00");
  await page.getByRole("button", { name: /Fill empty LRD prices/ }).click();
  await expect(page.getByLabel("LRD price for M Beige")).toHaveValue("3350");
  await page.getByLabel("Opening stock for M Beige").fill("4");
  await page.getByLabel("Opening unit cost in USD for M Beige").fill("9.00");
  await page.getByRole("button", { name: "Add product" }).click();
  await expect(page.getByRole("heading", { name: "Linen Shorts" })).toBeVisible();

  expect(await stockOf(page, "SR-LIN-BEI-M")).toBe(4);
  expect(await stockOf(page, "SR-LIN-BEI-L")).toBe(0);
  expect(errors).toEqual([]);
});

test("storekeeper adjusts stock only with a reason, and the ledger shows it", async ({ page }) => {
  await signIn(page, "james");
  await page.goto("/stock/?tab=adjust");
  const before = await pickVariation(page, /Classic Polo T-shirt/, "M · Navy");
  await page.getByRole("button", { name: "Save adjustment" }).click();
  await expect(page.getByText("A reason is required for every adjustment.")).toBeVisible();
  await page.getByLabel("Reason", { exact: true }).selectOption("Damaged");
  await page.getByLabel("Details").fill("Seam torn");
  await page.getByRole("button", { name: "Save adjustment" }).click();
  await expect(page.getByText(`is now ${before - 1}.`)).toBeVisible();

  await page
    .getByRole("group", { name: "Stock view" })
    .getByRole("button", { name: "Movement history" })
    .click();
  const first = page.getByRole("region", { name: "Stock movements" }).getByRole("row").nth(1);
  await expect(first).toContainText("Adjustment");
  await expect(first).toContainText("Damaged — Seam torn");
  await expect(first).toContainText(`${before} → ${before - 1}`);
});

test("purchase: ordered, received into stock, then part-paid", async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, "grace");
  const before = await stockOf(page, "TS-CRW-BLA-M");

  await page.goto("/purchases/?new=1");
  await page.getByLabel("Invoice or reference").fill("INV-E2E-1");
  await pickVariation(page, /Crew-neck Cotton Tee/, "M · Black");
  await page.getByLabel("Quantity", { exact: true }).fill("10");
  await page.getByLabel("Unit cost (USD)").fill("4.00");
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByRole("button", { name: "Save purchase" }).click();
  await expect(page.getByText("Ordered · not received")).toBeVisible();
  // Ordering alone does not change stock.
  await page.getByRole("button", { name: "Receive goods" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox")).toHaveValue("10");
  await dialog.getByRole("button", { name: "Receive into stock" }).click();
  await expect(page.locator("span", { hasText: /^Received$/ })).toBeVisible();
  await expect(page.getByText("Balance on this purchase").locator("..")).toContainText("$40.00");

  await page.getByRole("button", { name: "Pay supplier" }).click();
  await page.getByRole("dialog").getByLabel("Amount (USD)").fill("15.00");
  await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Balance on this purchase").locator("..")).toContainText("$25.00");

  expect(await stockOf(page, "TS-CRW-BLA-M")).toBe(before + 10);
  expect(errors).toEqual([]);
});

test("return waits for inspection, then is approved and restocked", async ({ page }) => {
  await signIn(page, "bendu");
  await page.goto("/returns/");
  await page.getByPlaceholder("Receipt number (BK-…) or customer name").fill("BK-");
  await page.locator("ul button").first().click();
  await expect(page.getByRole("heading", { name: "Return items" })).toBeVisible();
  await page
    .getByRole("button", { name: /^One more / })
    .first()
    .click();
  await page.getByLabel("Reason for the return").fill("Too small — e2e");
  await page.getByRole("button", { name: "Record return for inspection" }).click();

  const row = page
    .getByRole("region", { name: "Returns" })
    .getByRole("row", { name: /Too small — e2e/ });
  await expect(row).toContainText("Waiting for inspection");
  await row.getByRole("button", { name: "Inspect" }).click();
  await page.getByRole("dialog").getByLabel("What the inspection found").fill("Unworn, tags on");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Approve/ })
    .click();
  await expect(row).toContainText("Approved · restocked");
});

test("expense, rate change and audit trail", async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, "bendu");
  await page.goto("/expenses/");
  await page.getByLabel("What was it for").fill("E2E keke to the port");
  await page.getByLabel("Amount (L$)").fill("500");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(
    page.getByRole("region", { name: "Expenses" }).getByText("E2E keke to the port"),
  ).toBeVisible();

  await page.goto("/settings/");
  await page.getByLabel("LRD for 1 USD").fill("190");
  await page.getByRole("button", { name: "Set new rate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Use 190.00" }).click();
  await expect(page.getByText("Rate: 1 USD = 190.00 LRD")).toBeVisible();

  await page.goto("/audit/");
  await page.getByPlaceholder(/Search details/).fill("E2E keke");
  await expect(page.getByRole("region", { name: "Audit log" })).toContainText("expense.recorded");
  await page.getByPlaceholder(/Search details/).fill("190.00");
  await expect(page.getByRole("region", { name: "Audit log" })).toContainText("Bendu");
  expect(errors).toEqual([]);
});

test("customer pays off credit", async ({ page }) => {
  await signIn(page, "grace");
  await page.goto("/customers/");
  await page.getByRole("button", { name: "Josephine Kollie" }).click();
  await page.getByRole("button", { name: "Record payment" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/^Received L\$/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Account summary" })).toContainText(
    "Owes the shopL$0",
  );
});

test("a product photo is resized, saved, and shown on products and the sell screen", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await signIn(page, "grace");
  await page.goto("/products/");
  await page.getByRole("link", { name: "Baseball Cap" }).click();
  await expect(page.getByRole("img", { name: "Illustration of Baseball Cap" })).toBeVisible();

  // A real 80×60 PNG drawn by the browser; the app crops and re-encodes it as a 600px JPEG.
  const png = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 80;
      c.height = 60;
      const x = c.getContext("2d")!;
      x.fillStyle = "#c0392b";
      x.fillRect(0, 0, 80, 60);
      return c.toDataURL("image/png").split(",")[1];
    }),
    "base64",
  );
  await page.getByLabel("Choose photo").setInputFiles({
    name: "cap.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(page.getByText("New photo ready. Save to keep it.")).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("img", { name: "Photo of Baseball Cap" })).toBeVisible();

  await page.goto("/products/");
  const card = page.getByRole("article").filter({ hasText: "Baseball Cap" });
  await expect(card.locator('img[src^="data:image/jpeg"]')).toHaveCount(1);

  // The cashier has the open till shift, so the sell screen shows products.
  await signOut(page);
  await signIn(page, "musu");
  await page.goto("/sell/");
  const tile = page.getByRole("button", { name: /Baseball Cap/ });
  await expect(tile.locator('img[src^="data:image/jpeg"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});
