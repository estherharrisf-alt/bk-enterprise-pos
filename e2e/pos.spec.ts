import { expect, test, type Page } from "@playwright/test";
import { freshStart, signIn, signOut, watchErrors } from "./helpers";

/** Opens a product on the sell screen and returns its size group. */
async function pickProduct(page: Page, name: string, colour?: string) {
  await page
    .getByRole("list", { name: "Product results" })
    .getByRole("button", { name: new RegExp(name) })
    .click();
  if (colour) await page.getByRole("button", { name: colour, exact: true }).click();
  return page.getByRole("group", { name: /^Size/ });
}

async function addToCart(page: Page, name: string, colour: string, size: string) {
  const sizes = await pickProduct(page, name, colour);
  await sizes.getByRole("button", { name: new RegExp(`^${size},`) }).click();
  await page.getByRole("button", { name: /to cart$/ }).click();
}

async function leftOf(page: Page, name: string, colour: string, size: string) {
  const sizes = await pickProduct(page, name, colour);
  const label = await sizes
    .getByRole("button", { name: new RegExp(`^${size},`) })
    .getAttribute("aria-label");
  return Number(/(\d+) left/.exec(label ?? "")?.[1] ?? 0);
}

async function addPayment(page: Page, method: string, amount?: string, reference?: string) {
  await page
    .getByRole("group", { name: "Add a payment" })
    .getByRole("button", { name: method, exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  if (amount !== undefined) await dialog.getByLabel(/^Amount/).fill(amount);
  if (reference) await dialog.getByLabel(/reference|approval code/).fill(reference);
  await dialog.getByRole("button", { name: "Add payment" }).click();
  await expect(dialog).toBeHidden();
}

async function todaysSaleCount(page: Page) {
  await page.goto("/sales/");
  await expect(page.getByRole("heading", { name: /Sales history/i })).toBeVisible();
  return page.locator("table tbody tr").count();
}

test.beforeEach(async ({ page }) => {
  await freshStart(page);
});

test("cashier sells in USD with cash change and gets a receipt; stock drops by one", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await signIn(page, "musu");
  await expect(page.getByRole("heading", { name: "Current sale" })).toBeVisible();

  const before = await leftOf(page, "Classic Polo T-shirt", "Navy", "M");
  const otherBefore = await leftOf(page, "Classic Polo T-shirt", "Navy", "L");
  await addToCart(page, "Classic Polo T-shirt", "Navy", "M");

  const cart = page.getByRole("complementary", { name: "Current sale" });
  await expect(cart.getByText("$15.00").first()).toBeVisible();
  await addPayment(page, "Cash USD", "20");
  await expect(cart.getByText("Change: $5.00")).toBeVisible();

  await page.getByRole("button", { name: "Complete sale & print receipt" }).click();
  await page.waitForURL(/\/sales\/receipt\//);
  const receipt = page.locator(".receipt");
  await expect(receipt.getByText("Classic Polo T-shirt")).toBeVisible();
  await expect(receipt.getByText("M / Navy", { exact: false })).toBeVisible();
  await expect(receipt.getByText("$5.00")).toBeVisible();

  await page.getByRole("link", { name: "New sale" }).click();
  expect(await leftOf(page, "Classic Polo T-shirt", "Navy", "M")).toBe(before - 1);
  expect(await leftOf(page, "Classic Polo T-shirt", "Navy", "L")).toBe(otherBefore);
  expect(errors).toEqual([]);
});

test("LRD sale paid with US cash plus Orange Money gives change in LRD at the stored rate", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await signIn(page, "musu");
  await addToCart(page, "Slim-fit Oxford Shirt", "Blue", "M");
  await addToCart(page, "Classic Polo T-shirt", "White", "M");
  await page
    .getByRole("group", { name: "Sale currency" })
    .getByRole("button", { name: "LRD" })
    .click();

  const cart = page.getByRole("complementary", { name: "Current sale" });
  await expect(cart.getByText("L$7,400").first()).toBeVisible();
  // $40 at 185.00 = L$7,400 exactly; pay $30 cash (L$5,550) and L$1,850 by Orange Money.
  await addPayment(page, "Cash USD", "30");
  await addPayment(page, "Orange Money", "1850", "OM-55123");
  await expect(cart.getByText("Change: L$0")).toBeVisible();
  await page.getByRole("button", { name: /Remove Orange Money payment/ }).click();
  await addPayment(page, "Cash USD", "11");
  // $41 at 185 = L$7,585, so L$185 change in LRD cash.
  await expect(cart.getByText("Change: L$185")).toBeVisible();

  await page.getByRole("button", { name: "Complete sale & print receipt" }).click();
  await page.waitForURL(/\/sales\/receipt\//);
  const receipt = page.locator(".receipt");
  await expect(receipt.getByText("1 USD = 185.00").first()).toBeVisible();
  await expect(receipt.getByText("L$185")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a double click on Complete sale records exactly one sale", async ({ page }) => {
  await signIn(page, "musu");
  const before = await todaysSaleCount(page);
  await page.goto("/sell/");
  await addToCart(page, "Crew-neck Cotton Tee", "Black", "M");
  await addPayment(page, "Cash USD");
  await page.getByRole("button", { name: "Complete sale & print receipt" }).dblclick();
  await page.waitForURL(/\/sales\/receipt\//);
  expect(await todaysSaleCount(page)).toBe(before + 1);
});

test("out-of-stock sizes cannot be sold", async ({ page }) => {
  await signIn(page, "musu");
  const sizes = await pickProduct(page, "Comfort Slides");
  const buttons = sizes.getByRole("button");
  const n = await buttons.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) await expect(buttons.nth(i)).toBeDisabled();
});

test("closing a short shift needs a reason, then the shift is closed", async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, "musu");
  await page.goto("/cash-up/");
  await expect(page.getByRole("heading", { name: "End-of-day cash-up" })).toBeVisible();

  const table = page.getByRole("region", { name: "Counted versus expected" });
  for (const input of await table.getByRole("textbox").all()) await input.fill("0");
  await page.getByLabel("L$1000 notes").fill("1");

  await page.getByRole("button", { name: "Close shift & send to manager" }).click();
  await expect(page.getByText("Give the reason for the difference before closing.")).toBeVisible();

  await page
    .getByLabel(/Reason for difference/)
    .fill("Test count — drawer emptied for the e2e run.");
  await page.getByRole("button", { name: "Close shift & send to manager" }).click();
  await expect(page.getByText(/Shift closed with your note/)).toBeVisible();

  await page.goto("/sell/");
  await expect(page.getByRole("button", { name: /Open shift/i })).toBeVisible();
  await signOut(page);

  await signIn(page, "grace");
  await page.goto("/cash-up/");
  await expect(page.getByText("Test count — drawer emptied for the e2e run.")).toBeVisible();
  expect(errors).toEqual([]);
});
