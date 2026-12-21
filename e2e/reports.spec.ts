import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { freshStart, signIn, signOut, watchErrors } from "./helpers";

async function dashboardPnl(page: Page) {
  const panel = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: /Profit & loss/ }) })
    .last();
  const read = async (label: string) =>
    (
      await panel
        .locator("div", { has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) })
        .locator("dd")
        .first()
        .textContent()
    )?.trim();
  return {
    netSales: await read("Net sales"),
    grossProfit: await read("Gross profit"),
    net: await read("Net after expenses"),
  };
}

async function reportRow(page: Page, line: string) {
  const row = page
    .getByRole("region", { name: "Profit summary" })
    .getByRole("row", { name: new RegExp(`^${line}\\b`) });
  return (await row.getByRole("cell").last().textContent())?.trim();
}

test.beforeEach(async ({ page }) => {
  await freshStart(page);
});

for (const currency of ["USD", "LRD"] as const) {
  test(`dashboard and profit report agree in ${currency}`, async ({ page }) => {
    const errors = watchErrors(page);
    await signIn(page, "bendu");
    await page.goto("/dashboard/");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await page
      .getByRole("group", { name: "Show amounts in" })
      .getByRole("button", { name: currency })
      .click();
    await expect(
      page.getByText(
        currency === "USD" ? "Amounts in US dollars." : "Amounts in Liberian dollars.",
        { exact: false },
      ),
    ).toBeVisible();
    const dash = await dashboardPnl(page);
    expect(dash.netSales).toMatch(currency === "USD" ? /^\$/ : /^L\$/);

    await page.goto("/reports/?kind=profit");
    await page
      .getByRole("group", { name: "Report currency" })
      .getByRole("button", { name: currency })
      .click();
    await expect(page.getByRole("columnheader", { name: currency })).toBeVisible();
    expect(await reportRow(page, "Net sales")).toBe(dash.netSales);
    expect(await reportRow(page, "Gross profit")).toBe(dash.grossProfit);
    expect(await reportRow(page, "Net operating result")).toBe(dash.net);

    // The CSV carries the same figures, as plain numbers.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download CSV" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(
      new RegExp(`^bk-profit-.*-${currency.toLowerCase()}\\.csv$`),
    );
    const csv = await readFile((await download.path())!, "utf8");
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe(`Line,${currency} (${currency})`);
    const plain = (s?: string) => s!.replace(/[$L,]/g, "").replace("−", "-");
    expect(lines).toContain(`Net sales,${plain(dash.netSales)}`);
    expect(lines).toContain(`Net operating result,${plain(dash.net)}`);
    expect(errors).toEqual([]);
  });
}

test("a new sale shows on the dashboard and in the daily report", async ({ page }) => {
  await signIn(page, "bendu");
  await page.goto("/reports/?kind=sales_daily");
  await page
    .getByRole("group", { name: "Date range" })
    .getByRole("button", { name: "Today" })
    .click();
  const region = page.getByRole("region", { name: "Daily sales" });
  const totalRow = region.getByRole("row", { name: /^Total/ });
  await expect(totalRow).toBeVisible();
  const before = Number(await totalRow.getByRole("cell").nth(1).textContent());

  await signOut(page);
  await signIn(page, "musu");
  await page.goto("/sell/");
  await page
    .getByRole("list", { name: "Product results" })
    .getByRole("button", { name: /Baseball Cap/ })
    .click();
  await page.getByRole("button", { name: "Black", exact: true }).click();
  await page.getByRole("group", { name: /^Size/ }).getByRole("button").first().click();
  await page.getByRole("button", { name: /to cart$/ }).click();
  await page
    .getByRole("group", { name: "Add a payment" })
    .getByRole("button", { name: "Card", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel(/approval code/)
    .fill("APP-1001");
  await page.getByRole("dialog").getByRole("button", { name: "Add payment" }).click();
  await page.getByRole("button", { name: "Complete sale & print receipt" }).click();
  await page.waitForURL(/\/sales\/receipt\//);
  await signOut(page);
  await signIn(page, "bendu");

  await page.goto("/reports/?kind=sales_daily");
  await page
    .getByRole("group", { name: "Date range" })
    .getByRole("button", { name: "Today" })
    .click();
  await expect(totalRow.getByRole("cell").nth(1)).toHaveText(String(before + 1));

  await page.goto("/dashboard/");
  await expect(page.getByRole("table").getByText("1 item · Cap").first()).toBeVisible();
});
