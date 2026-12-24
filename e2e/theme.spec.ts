import { expect, test } from "@playwright/test";
import { freshStart, signIn } from "./helpers";

const theme = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.documentElement.getAttribute("data-theme"));

test.describe("follows the device until a choice is made", () => {
  test.use({ colorScheme: "dark" });
  test("dark device gives the dark theme", async ({ page }) => {
    await freshStart(page);
    await expect.poll(() => theme(page)).toBe("dark");
    await expect(page.getByRole("radio", { name: /^Auto/ })).toBeChecked();
  });
});

test.describe("light device", () => {
  test.use({ colorScheme: "light" });
  test("light device gives the light theme", async ({ page }) => {
    await freshStart(page);
    await expect.poll(() => theme(page)).toBe("light");
  });
});

test.describe("choosing a theme", () => {
  test.use({ colorScheme: "light" });

  test("the choice is kept across reloads and applied before the app loads", async ({ page }) => {
    await freshStart(page);
    await page.getByRole("radio", { name: "Dark" }).click();
    await expect.poll(() => theme(page)).toBe("dark");
    await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();

    await page.reload();
    await expect.poll(() => theme(page)).toBe("dark");

    // With every script bundle blocked, only the inline head script can set the theme:
    // proof that the page is themed before React loads (no flash of the wrong theme).
    await page.route("**/_next/static/**/*.js", (r) => r.abort());
    await page.goto("/login/");
    await expect.poll(() => theme(page)).toBe("dark");
    await page.unroute("**/_next/static/**/*.js");
  });

  test("arrow keys move the choice, and the sidebar follows the theme", async ({ page }) => {
    await freshStart(page);
    await signIn(page, "bendu");
    const nav = page.getByRole("complementary").filter({ has: page.getByRole("navigation") });
    await page.getByRole("radio", { name: "Light" }).click();
    await expect.poll(() => theme(page)).toBe("light");
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => theme(page)).toBe("dark");
    await expect(page.getByRole("radio", { name: "Dark" })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => theme(page)).toBe("light");
    await expect(nav).not.toHaveAttribute("data-theme");
    const bg = await nav.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe("rgb(255, 255, 255)");

    await page.getByRole("radio", { name: /^Auto/ }).click();
    await expect.poll(() => theme(page)).toBe("light");
    expect(await page.evaluate(() => localStorage.getItem("bk-perfect-fit/theme"))).toBeNull();
  });
});
