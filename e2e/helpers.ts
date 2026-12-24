import { expect, type Page } from "@playwright/test";

export async function freshStart(page: Page) {
  await page.goto("/login/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/login/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
}

export async function signIn(page: Page, username: string, pin = "1234") {
  await page.goto("/login/");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("PIN").fill(pin);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // The app's main area appears once signed in (Sign out is in a closed menu on phones).
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await expect(page.locator("main#main")).toBeVisible();
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
}

/** Collects console errors and page errors so a test can assert there were none. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}
