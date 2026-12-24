import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { freshStart, signIn } from "./helpers";

const SCREENS: Record<string, string[]> = {
  bendu: [
    "/dashboard/",
    "/sales/",
    "/cash-up/",
    "/returns/",
    "/customers/",
    "/products/",
    "/products/edit/",
    "/stock/",
    "/stock/?tab=movements",
    "/stock/?tab=adjust",
    "/purchases/",
    "/purchases/?new=1",
    "/suppliers/",
    "/expenses/",
    "/accounts/",
    "/reports/",
    "/audit/",
    "/settings/",
  ],
  musu: ["/sell/", "/cash-up/", "/sales/"],
};

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} theme`, () => {
    // No stored choice, so the app follows the device setting emulated here.
    test.use({ colorScheme: scheme });
    test("login screen has no accessibility violations", async ({ page }) => {
      await freshStart(page);
      const r = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(
        r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`),
      ).toEqual([]);
    });

    for (const [user, paths] of Object.entries(SCREENS)) {
      test(`${user}'s screens have no accessibility violations`, async ({ page }) => {
        test.setTimeout(120_000);
        await freshStart(page);
        await signIn(page, user);
        const found: string[] = [];
        for (const path of paths) {
          await page.goto(path);
          await page.waitForLoadState("networkidle");
          await page.waitForTimeout(300);
          const r = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
            .analyze();
          for (const v of r.violations)
            found.push(
              `${path} ${v.id} (${v.impact}): ${v.nodes
                .slice(0, 3)
                .map((n) => n.target.join(" "))
                .join(" | ")}`,
            );
        }
        expect(found).toEqual([]);
      });
    }
  });
}

test("unknown address shows the branded not-found page", async ({ page }) => {
  const res = await page.goto("/no-such-screen/");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to the shop" })).toBeVisible();
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
});
