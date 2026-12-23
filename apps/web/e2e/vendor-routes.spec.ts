import { expect, test } from "@playwright/test";

const vendorRoutes = [
  "/vendor",
  "/vendor/onboarding",
  "/vendor/orders",
  "/vendor/menu",
  "/vendor/drops",
  "/vendor/content",
  "/vendor/weekly-plans",
  "/vendor/customers",
  "/vendor/delivery",
  "/vendor/earnings",
  "/vendor/analytics",
  "/vendor/storefront",
  "/vendor/settings",
  "/vendor/verification",
  "/vendor/notifications",
  "/vendor/support",
  "/vendor/payouts",
  "/apply",
  "/apply/status",
] as const;

for (const route of vendorRoutes) {
  test(`${route} renders without customer-shell leakage or horizontal overflow`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.ok()).toBe(true);
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Application error");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test("vendor operational previews remain local and separate", async ({ page, isMobile }) => {
  await page.goto("/vendor");
  await page.getByRole("button", { name: "Pause orders" }).click();
  await expect(page.getByText("Orders paused").first()).toBeVisible();

  await page.goto("/vendor/orders");
  await expect(page.getByRole("region", { name: "Order status summary" })).toContainText("New");
  await expect(page.getByRole("region", { name: "Order status summary" })).toContainText("Due soon");
  await expect(page.getByText("Placed 14 min ago")).toBeVisible();
  await expect(page.getByText("Paid — frontend preview").first()).toBeVisible();

  const orderStatus = page.getByRole("combobox", { name: "Order status" });
  await expect(orderStatus).toHaveValue("all");
  await orderStatus.selectOption("preparing");
  await expect(page.getByRole("tabpanel")).toContainText("Teni Adebayo");
  await orderStatus.selectOption("all");

  await page.getByLabel("Sort orders").selectOption("priority");
  await expect(page.getByLabel("Sort orders")).toHaveValue("priority");
  await page.getByRole("button", { name: "Delivery" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Delivery");
  await page.getByPlaceholder("Search order, customer or meal").fill("no matching meal");
  await expect(page.getByRole("heading", { name: "No matching immediate orders" })).toBeVisible();
  await page.getByPlaceholder("Search order, customer or meal").fill("");
  await page.getByRole("button", { name: "All fulfilment" }).click();

  const details = page.getByRole("button", { name: "Details" }).first();
  await details.click();
  if (isMobile) {
    const dialog = page.getByRole("dialog", { name: "Order MH-20481" });
    await expect(dialog).toContainText("Items");
    await expect(dialog).toContainText("Extra: Fried plantain");
    await expect(dialog).toContainText("Contact controls are preview-only; no call or message is sent.");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(details).toBeFocused();
  } else {
    const panel = page.getByRole("complementary", { name: "Selected order details" });
    await expect(panel).toContainText("Order MH-20481");
    await expect(panel).toContainText("Teni Adebayo");
    await expect(panel).toContainText("Delivery address");
    await expect(panel).toContainText("Fulfilment timeline");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }

  const advanceOrder = isMobile
    ? page.getByRole("tabpanel").getByRole("button", { name: "Mark ready" })
    : page.getByRole("complementary", { name: "Selected order details" }).getByRole("button", { name: "Mark ready" });
  await advanceOrder.click();
  await expect(page.getByRole("status").first()).toContainText(/marked ready in this frontend preview only/i);
  await expect(page.getByRole("region", { name: "Order status summary" })).toContainText("Ready");
  if (!isMobile) {
    await expect(page.getByRole("complementary", { name: "Selected order details" })).toContainText("Dispatch");
  }

  await page.getByRole("button", { name: "Preparation list" }).click();
  await expect(page.getByRole("dialog", { name: "Preparation list" })).toContainText("Jollof Rice & Chicken");
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: /Meal Drops/ }).click();
  await expect(page.getByText("Pre-ordered yesterday")).toBeVisible();
  await expect(page.getByRole("region", { name: "Meal Drop preparation summary" })).toContainText("Batch prep starts Sunday, 11:30 AM");
  await expect(page.getByRole("region", { name: "Meal Drop preparation summary" })).toContainText("23 of 40 portions reserved");
  await expect(page.getByRole("region", { name: "Meal Drop preparation summary" })).toContainText("2 portions to prepare");

  await page.getByRole("tab", { name: /Immediate/ }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Teni Adebayo");
  const immediate = page.getByRole("tab", { name: /Immediate/ });
  await immediate.focus();
  await immediate.press("ArrowRight");
  const dropsTab = page.getByRole("tab", { name: /Meal Drops/ });
  await expect(dropsTab).toHaveAttribute("aria-selected", "true");
  await expect(dropsTab).toBeFocused();
  await expect(page.getByRole("tabpanel")).toContainText("MH-D118");
  await expect(page.locator("main")).not.toContainText("Chidera Okafor");

  await page.goto("/vendor/drops");
  await expect(page.getByRole("button", { name: "Cutoff passed" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Close pre-orders" })).toHaveCount(0);
  await page.getByRole("button", { name: "Create Meal Drop" }).click();
  await page.getByLabel("Drop name").fill("Friday Party Tray Drop");
  await page.getByRole("button", { name: "Publish drop preview" }).click();
  await expect(page.getByRole("button", { name: "Close pre-orders" })).toBeEnabled();

  await page.goto("/vendor/earnings");
  await expect(page.locator("main")).toContainText(/no payout transfer is connected/i);
});

test("vendor content and delivery controls provide frontend feedback", async ({ page }) => {
  await page.goto("/vendor/content");
  await page.getByRole("button", { name: /Publish preview/ }).click();
  await expect(page.getByText("Published in this frontend preview")).toBeVisible();

  await page.goto("/vendor/delivery");
  const zone = page.getByRole("button", { name: /Pause Ikotun delivery/ });
  await zone.click();
  await expect(page.getByRole("button", { name: /Enable Ikotun delivery/ })).toHaveAttribute("aria-pressed", "false");

  await page.getByRole("button", { name: "Add zone" }).click();
  await page.getByLabel("Area name").fill("Surulere");
  await page.getByRole("button", { name: "Add zone preview" }).click();
  await expect(page.locator("main")).toContainText("Surulere");
});

test("vendor menu renders compact dish cards and adds a local preview dish", async ({ page }) => {
  await page.goto("/vendor/menu");
  await expect(page.getByRole("region", { name: "Immediate menu dishes" })).toContainText("Jollof Rice & Chicken");
  await page.getByRole("button", { name: "Add dish" }).click();
  await page.getByLabel("Dish name").fill("Catfish pepper soup");
  await page.getByLabel("Price (₦)").fill("4200");
  await page.getByRole("button", { name: "Add protein" }).click();
  await page.getByLabel("Protein choices option 1 name").fill("Fresh catfish");
  await page.getByLabel("Protein choices option 1 extra price").fill("500");
  await page.getByRole("button", { name: "Add extra" }).click();
  await page.getByLabel("Extras & sides option 1 name").fill("Boiled yam");
  await page.getByLabel("Extras & sides option 1 extra price").fill("700");
  await page.getByRole("button", { name: "Add to preview menu" }).click();
  await expect(page.getByRole("status")).toContainText("Catfish pepper soup was added to this frontend preview only.");
  await expect(page.getByRole("region", { name: "Immediate menu dishes" })).toContainText("Catfish pepper soup");
  await expect(page.getByRole("region", { name: "Immediate menu dishes" })).toContainText("1 protein · 1 extra");
  await expect(page.getByLabel("Set Catfish pepper soup availability")).toBeChecked();
});

test("vendor forms, new vendor sections, and mobile navigation remain reachable and labelled", async ({ page, isMobile }) => {
  await page.goto("/vendor/storefront");
  await expect(page.getByLabel("Kitchen name")).toBeVisible();
  await expect(page.getByLabel("Kitchen story")).toBeVisible();

  await page.goto("/vendor/customers");
  await expect(page.locator("main")).toContainText("Teni Adebayo");

  await page.goto("/vendor/verification");
  await expect(page.locator("main")).toContainText("Business verification");

  if (isMobile) {
    const more = page.getByRole("button", { name: "More" });
    await more.click();
    await expect(page.getByRole("link", { name: "Delivery" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Settings" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: "More vendor pages" })).toHaveCount(0);
    await expect(more).toBeFocused();
  }
});

test("vendor notifications, payouts and kitchen application never fake a saved action", async ({ page }) => {
  await page.goto("/vendor/notifications");
  await expect(page.locator("main")).toContainText("New paid order MH-20481");
  await page.getByRole("button", { name: 'Mark "New paid order MH-20481" as read' }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("Nothing was saved");

  await page.goto("/vendor/payouts");
  await expect(page.getByRole("heading", { name: "Not available yet" })).toBeVisible();

  await page.goto("/apply");
  await page.getByLabel("Kitchen name").fill("Egbe Soup Corner");
  await page.getByLabel("Food category").fill("Soups");
  await page.getByLabel("Public area name").fill("Egbe, Lagos");
  await page.getByLabel(/Kitchen address/).fill("12 Community Road, Egbe");
  await page.getByLabel("Egbe, Lagos").check();
  await page.getByLabel("Bank name").fill("Preview Bank");
  await page.getByLabel("Account name").fill("Ada Obi");
  await page.getByLabel(/Account number/).fill("12345");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByText("Enter the 10-digit NUBAN account number.")).toBeVisible();
  await page.getByLabel(/Account number/).fill("0123456789");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("Nothing was saved");
  await expect(page).toHaveURL(/\/apply$/);
});

test("weekly plan saves are refused in the frontend preview", async ({ page }) => {
  await page.goto("/vendor/weekly-plans");
  await page.getByLabel("Plan name").fill("Lunch week");
  await page.getByLabel("Weekly price (₦)").fill("9000");
  await page.getByLabel("Description").fill("Weekday lunches");
  await page.getByRole("button", { name: "Save weekly plan" }).click();
  await expect(page.locator(".notice--danger")).toContainText("Nothing was saved");
});
