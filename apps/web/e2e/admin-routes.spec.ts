import { expect, test } from "@playwright/test";

const adminRoutes = [
  "/admin",
  "/admin/access",
  "/admin/vendors",
  "/admin/customers",
  "/admin/orders",
  "/admin/disputes",
  "/admin/moderation",
  "/admin/delivery",
  "/admin/finance",
  "/admin/analytics",
  "/admin/roles",
  "/admin/audit",
  "/admin/settings",
] as const;

for (const route of adminRoutes) {
  test(`${route} renders responsively without application errors`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.ok()).toBe(true);
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Application error");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test("admin operations call the API and never fake success", async ({ page }) => {
  await page.goto("/admin/vendors");
  await expect(page.locator("main")).toContainText("•••• 4321");
  await page.getByRole("button", { name: "Review Egbe Soup Corner" }).click();
  await page.getByLabel("Note").fill("Kitchen visit passed");
  await page.getByRole("button", { name: "Save decision" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Nothing was saved");

  await page.goto("/admin/disputes");
  await page.getByRole("button", { name: "Resolve case from Teni Adebayo" }).click();
  await page.getByLabel("Partial refund").check();
  await page.getByLabel("Refund amount (₦)").fill("1500");
  await page.getByLabel("Resolution note").fill("Leaking container");
  await page.getByRole("button", { name: "Resolve and refund" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Nothing was saved");

  await page.goto("/admin/moderation?vendor=vendor-amaka");
  await page.getByRole("button", { name: "Hide review by Kunle O." }).click();
  await page.getByLabel("Reason").fill("Abusive language");
  await page.getByRole("button", { name: "Hide review" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Nothing was saved");

  await page.goto("/admin/finance");
  await expect(page.locator("main")).toContainText(/no settlement, refund, or payout transfer is connected/i);
  await expect(page.getByRole("button", { name: /Create draft batch: not available yet/ })).toBeDisabled();
});

test("admin settings and mobile navigation are accessible", async ({ page, isMobile }) => {
  await page.goto("/admin/settings");
  await expect(page.getByLabel("Support email")).toBeVisible();
  await expect(page.getByLabel("Customer service-fee label")).toBeVisible();
  if (isMobile) {
    const more = page.getByRole("button", { name: "More" });
    await more.click();
    await expect(page.getByRole("link", { name: "Finance" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Settings" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: "More admin pages" })).toHaveCount(0);
    await expect(more).toBeFocused();
  }
});
