import { expect, test } from "@playwright/test";
import { freshStart, signIn } from "./helpers";

test.beforeEach(async ({ page }) => {
  await freshStart(page);
  await signIn(page, "bendu");
});

test("stock levels sort by a column, page through, and go back to page 1 when filtered", async ({
  page,
}) => {
  await page.goto("/stock/");
  const table = page.getByRole("region", { name: "Stock levels" });
  const pager = page.getByRole("navigation", { name: "Pages" });
  await expect(pager.getByText(/Showing 1–25 of 246 variations/)).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(26); // header + 25

  const stockHeader = table.getByRole("columnheader", { name: "In stock" });
  await stockHeader.getByRole("button").click();
  await expect(stockHeader).toHaveAttribute("aria-sort", "ascending");
  // Lowest stock first: the first row is out of stock.
  await expect(table.getByRole("row").nth(1).getByRole("cell").nth(4)).toHaveText("0");
  await stockHeader.getByRole("button").click();
  await expect(stockHeader).toHaveAttribute("aria-sort", "descending");
  const top = Number(await table.getByRole("row").nth(1).getByRole("cell").nth(4).textContent());
  expect(top).toBeGreaterThan(5);

  await pager.getByRole("button", { name: "Page 2" }).click();
  await expect(pager.getByRole("button", { name: "Page 2" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(pager.getByText(/Showing 26–50 of 246/)).toBeVisible();
  await pager.getByLabel("Per page").selectOption("100");
  await expect(pager.getByText(/Showing 1–100 of 246/)).toBeVisible();

  await page.getByRole("button", { name: "Out", exact: true }).click();
  await expect(pager).toHaveCount(0); // a single short page needs no pager
  await expect(table.getByRole("row")).toHaveCount(8); // header + 7 out of stock
});

test("sales history filters by payment method", async ({ page }) => {
  await page.goto("/sales/");
  await page
    .getByRole("group", { name: "Date range" })
    .getByRole("button", { name: "This month" })
    .click();
  const rows = page.getByRole("region", { name: "Sales" }).getByRole("row");
  await expect(rows.nth(1)).toBeVisible();
  await page.getByLabel("Payment").selectOption("card");
  const n = await rows.count();
  expect(n).toBeGreaterThan(1);
  for (let i = 1; i < n; i++) await expect(rows.nth(i)).toContainText("Card");
});

test("the header and the sidebar stay in place while the page scrolls", async ({ page }) => {
  await page.goto("/dashboard/");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.mouse.wheel(0, 1500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(500);
  // Stuck to the top (allowing for sub-pixel rounding).
  expect(Math.abs((await page.locator("header").first().boundingBox())!.y)).toBeLessThan(1);
  expect(Math.abs((await page.locator("aside").first().boundingBox())!.y)).toBeLessThan(1);
  // The theme switch lives in the header now.
  await expect(page.locator("header").getByRole("radiogroup", { name: "Theme" })).toBeVisible();
});

test("report headline figures match the report table", async ({ page }) => {
  await page.goto("/reports/?kind=sales_by_product");
  const total = page.getByRole("region", { name: "Sales by product" }).getByRole("row", {
    name: /^Total/,
  });
  const salesTotal = (await total.getByRole("cell").nth(2).textContent())!.trim();
  const figures = page.getByRole("region", { name: "Headline figures" });
  await expect(figures.getByText(salesTotal, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Top products by sales" })).toBeVisible();
});

test.describe("reports on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("wide reports become cards that sort and page; short ones stay tables", async ({ page }) => {
    await page.goto("/reports/?kind=stock_current");
    const cards = page.getByRole("list", { name: "Current stock & valuation" });
    await expect(cards.getByRole("listitem")).toHaveCount(25);
    await expect(page.getByRole("region", { name: "Current stock & valuation" })).toBeHidden();
    const pager = page.getByRole("navigation", { name: "Pages" });
    await expect(pager.getByText("Page 1 of 10")).toBeVisible();

    await page.getByLabel("Sort by").selectOption("stock");
    await expect(cards.getByRole("listitem").first()).toContainText(/In stock\s*0/);
    await page.getByRole("button", { name: /sort high to low/ }).click();
    await expect(cards.getByRole("listitem").first()).not.toContainText(/In stock\s*0\b/);
    await pager.getByRole("button", { name: "Next page" }).click();
    await expect(pager.getByText("Page 2 of 10")).toBeVisible();

    await page.getByRole("combobox", { name: "Report", exact: true }).selectOption("profit");
    await expect(page.getByRole("region", { name: "Profit summary" })).toBeVisible();
  });

  test("no report makes the page scroll sideways", async ({ page }) => {
    await page.goto("/reports/");
    const kinds = await page
      .getByLabel("Report")
      .locator("optgroup > option")
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(kinds.length).toBe(14);
    for (const kind of kinds) {
      await page.getByRole("combobox", { name: "Report", exact: true }).selectOption(kind);
      await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, kind).toBeLessThanOrEqual(0);
    }
  });
});
