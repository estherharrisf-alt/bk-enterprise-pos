import { expect, test } from "@playwright/test";
import { freshStart, signIn, signOut, watchErrors } from "./helpers";

const ALL = [
  "/dashboard",
  "/sell",
  "/sales",
  "/cash-up",
  "/returns",
  "/customers",
  "/products",
  "/stock",
  "/purchases",
  "/suppliers",
  "/expenses",
  "/accounts",
  "/reports",
  "/audit",
  "/settings",
];
const ALLOWED: Record<string, string[]> = {
  bendu: ALL,
  grace: ALL.filter((r) => r !== "/audit" && r !== "/settings"),
  musu: ["/sell", "/sales", "/cash-up", "/customers", "/products", "/stock"],
  james: ["/products", "/stock", "/purchases", "/suppliers"],
};
const HOME: Record<string, string> = {
  bendu: "/dashboard",
  grace: "/dashboard",
  musu: "/sell",
  james: "/stock",
};

test("wrong PIN is refused", async ({ page }) => {
  await freshStart(page);
  await page.getByLabel("Username").fill("musu");
  await page.getByLabel("PIN").fill("9999");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Username or PIN is not right.")).toBeVisible();
});

for (const [username, allowed] of Object.entries(ALLOWED)) {
  test(`${username} sees and reaches only permitted screens`, async ({ page }) => {
    const errors = watchErrors(page);
    await freshStart(page);
    await signIn(page, username);
    await expect(page).toHaveURL(new RegExp(`${HOME[username]}/?$`));
    const nav = page.getByRole("navigation", { name: "Main" });
    const links = await nav
      .getByRole("link")
      .evaluateAll((els) =>
        els.map((e) => new URL((e as HTMLAnchorElement).href).pathname.replace(/\/$/, "")),
      );
    expect(links.sort()).toEqual([...allowed].sort());
    for (const route of ALL) {
      await page.goto(`${route}/`);
      if (allowed.includes(route)) {
        await expect(page.getByText("Not available for your role")).toHaveCount(0);
      } else {
        await expect(page.getByText("Not available for your role")).toBeVisible();
      }
    }
    await signOut(page);
    expect(errors).toEqual([]);
  });
}
