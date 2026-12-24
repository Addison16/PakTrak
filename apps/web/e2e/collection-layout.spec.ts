import { expect, test, type Page } from "@playwright/test";
import { noPriceAlerts } from "./price-alert-fixture";
import { openCollectionInsights, openCollectionView } from "./navigation";

const printing = (i: number) => ({ id: "layout-" + i, name: "Fixture Card " + i, set_code: "tst", set_name: "Fixture set", collector_number: String(i), rarity: "rare", language: "en", finishes: ["nonfoil"], image_url: "/brand/paktrak-mark.svg" });
const items = Array.from({ length: 24 }, (_, i) => ({ printing: printing(i), quantity: 1, location_count: 0, locations: [], price_min: "1.50", price_max: "1.50", priced_copies: 1 }));

async function fixture(page: Page) {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/price-alerts") return route.fulfill({ json: noPriceAlerts });
    let json: unknown = { items: [], next_offset: null };
    if (path === "/api/auth/session") json = { owner_id: "layout-owner", display_name: "Collector", role: "member", csrf_token: "test", tour_dismissed: true, preferred_price_source: "tcgplayer", scan_cards_used: 0, scan_card_limit: null, scan_cards_remaining: null };
    else if (path === "/api/auth/status") json = { setup_required: false, guest_signup_enabled: true };
    else if (path === "/api/v1/capabilities") json = { max_upload_bytes: 104857600 };
    else if (path === "/api/v1/collection/cards") json = { copies: 24, cards: 24, items, next_offset: null, valuation: { provider: "tcgplayer", amount: "36.00", priced_copies: 24, unpriced_copies: 0, feed: null } };
    else if (path === "/api/v1/collection/filters") json = { sets: [], foil_types: [] };
    else if (path === "/api/v1/collection/value-history") json = { points: [], change: null };
    else if (path === "/api/v1/data/status") json = { feeds: [] };
    await route.fulfill({ json });
  });
  await page.goto("/#/collection");
  await expect(page.locator(".gallery-grid")).toHaveAttribute("aria-busy", "false");
}

for (const [width, height] of [[390, 844], [375, 667], [1280, 800]]) test(`the first cards show without scrolling at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await fixture(page);
  const first = await page.locator(".gallery-card").first().boundingBox();
  // The bottom tab bar shows on phones; on wide screens the window edge is the limit.
  const tabs = page.getByRole("navigation", { name: "Quick navigation", exact: true });
  const bottom = await tabs.isVisible() ? (await tabs.boundingBox())!.y : height;
  expect(first!.y + 20).toBeLessThan(bottom);
  // Price source and sorting wait behind View; value over time and the breakdown behind Insights.
  await expect(page.getByRole("combobox", { name: "Price source", exact: true })).toHaveCount(0);
  await expect(page.getByText("Value over time", { exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("View holds price source, sorting, layout and saved views", async ({ page }) => {
  await fixture(page);
  const view = page.getByRole("button", { name: /^View\b/ });
  await expect(view).toHaveAccessibleName(/View · Name/);
  await openCollectionView(page);
  await expect(view).toHaveAttribute("aria-expanded", "true");
  const options = page.getByRole("group", { name: "View options", exact: true });
  await expect(options.getByRole("combobox", { name: "Price source", exact: true })).toHaveValue("tcgplayer");
  await options.getByRole("combobox", { name: "Sort by", exact: true }).selectOption("price_desc");
  await expect(view).toHaveAccessibleName(/Price: High to low/);
  await options.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.locator(".gallery-grid")).toHaveClass(/gallery-list/);
  await expect(options.getByRole("group", { name: "Cards per row" })).toHaveCount(0);
  await expect(options.getByText("Saved collection views")).toBeVisible();
  await view.click();
  await expect(options).toHaveCount(0);
  // The layout chosen inside View stays after closing it.
  await expect(page.locator(".gallery-grid")).toHaveClass(/gallery-list/);
});

test("Insights opens value over time and the breakdown under the total", async ({ page }) => {
  await fixture(page);
  await openCollectionInsights(page);
  await expect(page.getByText("Value over time", { exact: true })).toBeVisible();
  await expect(page.getByText("Collection breakdown", { exact: true })).toBeVisible();
});

test("a wide screen shows more cards per row and opens Filters and View beside the cards", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixture(page);
  const tops = await page.locator(".gallery-card").evaluateAll((cards) => cards.map((card) => Math.round(card.getBoundingClientRect().top)));
  expect(tops.filter((top) => top === tops[0]).length).toBeGreaterThan(4);
  await page.getByRole("button", { name: /^Filters/ }).click();
  await openCollectionView(page);
  const [side, grid] = await Promise.all([page.locator(".collection-side").boundingBox(), page.locator(".gallery-grid").boundingBox()]);
  expect(side!.x + side!.width).toBeLessThanOrEqual(grid!.x);
  expect(Math.abs(side!.y - grid!.y)).toBeLessThan(120);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a phone keeps Filters and View above the cards", async ({ page }) => {
  await fixture(page);
  await page.getByRole("button", { name: /^Filters/ }).click();
  await openCollectionView(page);
  const [side, grid] = await Promise.all([page.locator(".collection-side").boundingBox(), page.locator(".gallery-grid").boundingBox()]);
  expect(side!.y + side!.height).toBeLessThanOrEqual(grid!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
