import { openCollectionView } from "./navigation";
import { expect, test, type Page } from "@playwright/test";
import { noPriceAlerts } from "./price-alert-fixture";

async function fixture(page: Page, seen: URL[] = []) {
  const items = [
    { name: "Normal copies", quantity: 2, finish_counts: { nonfoil: 2, foil: 0, etched: 0, unknown: 0 } },
    { name: "Unknown copies", quantity: 1, finish_counts: { nonfoil: 0, foil: 0, etched: 0, unknown: 1 } },
    { name: "Foil copies", quantity: 3, finish_counts: { nonfoil: 2, foil: 1, etched: 0, unknown: 0 } },
    { name: "Etched copies", quantity: 1, finish_counts: { nonfoil: 0, foil: 0, etched: 1, unknown: 0 } },
    { name: "Legacy copies", quantity: 2 },
    { name: "Galaxy copies", quantity: 2, finish_counts: { nonfoil: 0, foil: 2, etched: 0, unknown: 0 }, foil_type: "galaxy" },
  ].map(({ foil_type, ...card }, index) => ({ ...card, printing: { id: "finish-" + index, name: card.name, set_code: "tst", collector_number: String(index + 1), rarity: "rare", language: "en", finishes: foil_type ? ["foil"] : ["nonfoil", "foil", "etched"], ...(foil_type ? { foil_type } : {}), image_url: "/brand/paktrak-mark.svg" }, location_count: 1, locations: [{ id: "red", name: "Red binder", kind: "binder", quantity: card.quantity }], value: "1.00", priced_copies: card.quantity, price_min: "1.00", price_max: "1.00" }));
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url()), path = url.pathname;
    seen.push(url);
    if (path === "/api/v1/price-alerts") return route.fulfill({ json: noPriceAlerts });
    let json: unknown = {};
    if (path === "/api/auth/session") json = { owner_id: "foil-owner", display_name: "Collector", role: "member", csrf_token: "test", tour_dismissed: true, preferred_price_source: "tcgplayer", scan_cards_used: 0, scan_card_limit: null, scan_cards_remaining: null };
    else if (path === "/api/auth/status") json = { setup_required: false, guest_signup_enabled: true };
    else if (path === "/api/v1/capabilities") json = { max_upload_bytes: 104857600 };
    else if (path === "/api/v1/collection/cards") json = { copies: 9, cards: items.length, items, next_offset: null, valuation: { provider: "tcgplayer", amount: "9.00", priced_copies: 9, unpriced_copies: 0, feed: null } };
    else if (path === "/api/v1/collection/filters") json = { sets: [{ code: "tst", name: "Finish fixtures" }], foil_types: ["regular", "etched", "galaxy"] };
    else if (path === "/api/v1/binders") json = { items: [{ id: "ba125000-1234-4567-8910-123456789abc", kind: "binder", name: "Blue binder", copies: 9, version: 1, notes: "" }] };
    else if (path === "/api/v1/data/status") json = { feeds: [] };
    else if (["/api/v1/scans", "/api/v1/decks", "/api/v1/imports", "/api/v1/exports"].includes(path)) json = { items: [], next_offset: null };
    else { await route.fulfill({ status: 500, json: { detail: "Unexpected fixture endpoint " + path } }); return; }
    await route.fulfill({ json });
  });
  await page.goto("/#/collection");
  await expect(page.locator(".gallery-card")).toHaveCount(items.length);
  await expect(page.locator(".gallery-grid")).toHaveAttribute("aria-busy", "false");
}

test("only recorded owned foil and etched copies receive a finish reflection", async ({ page }) => {
  await fixture(page);
  await expect(page.locator(".card-finish-art[data-owned-finish]")).toHaveCount(3);
  await expect(page.getByRole("button", { name: /Open Normal copies/ }).locator(".card-finish-art")).not.toHaveAttribute("data-owned-finish");
  await expect(page.getByRole("button", { name: /Open Unknown copies/ }).locator(".card-finish-art")).not.toHaveAttribute("data-owned-finish");
  await expect(page.getByRole("button", { name: /Open Legacy copies/ }).locator(".card-finish-art")).not.toHaveAttribute("data-owned-finish");
  await expect(page.getByRole("button", { name: /Open Foil copies/ })).toHaveAccessibleName(/Includes 1 foil copy/);
  await expect(page.getByRole("button", { name: /Open Foil copies/ }).locator(".card-finish-label")).toHaveText("✧Foil · ×1");
  await expect(page.getByRole("button", { name: /Open Etched copies/ }).locator(".card-finish-art")).toHaveAttribute("data-owned-finish", "etched");
  await openCollectionView(page);
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.locator(".gallery-grid")).toHaveClass(/gallery-list/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("named foil types label cards and filter the collection", async ({ page }) => {
  const seen: URL[] = [];
  await fixture(page, seen);
  const galaxy = page.getByRole("button", { name: /Open Galaxy copies/ });
  await expect(galaxy).toHaveAccessibleName(/Includes 2 galaxy foil copies/);
  await expect(galaxy.locator(".card-finish-label")).toHaveText("✧Galaxy foil");
  await page.getByRole("button", { name: /^Filters/ }).click();
  const select = page.getByLabel("Foil type");
  await expect(select.locator("option")).toHaveText(["All cards", "Any foil", "Regular foil", "Etched foil", "Galaxy foil"]);
  await select.selectOption("galaxy");
  await expect.poll(() => seen.some((url) => url.pathname === "/api/v1/collection/cards" && url.searchParams.get("foil_type") === "galaxy")).toBe(true);
  await expect(page.getByRole("button", { name: /^Filters · 1/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("foil reflection runs once on focus and honors reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await fixture(page);
  const button = page.getByRole("button", { name: /Open Foil copies/ });
  const art = button.locator(".card-finish-art");
  await button.scrollIntoViewIfNeeded();
  expect(await art.evaluate((element) => getComputedStyle(element, "::after").animationName)).toBe("none");
  await button.focus();
  await expect(button).toBeFocused();
  expect(await art.evaluate((element) => getComputedStyle(element, "::after").animationIterationCount)).toBe("1");
  await expect.poll(() => art.evaluate((element) => element.getAnimations({ subtree: true }).some((animation) => animation.playState === "running"))).toBe(true);
  await expect.poll(() => art.evaluate((element) => element.getAnimations({ subtree: true }).some((animation) => animation.playState === "running"))).toBe(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await art.evaluate((element) => getComputedStyle(element, "::after").animationName)).toBe("none");
  expect(await art.evaluate((element) => getComputedStyle(element, "::before").transitionDuration)).toBe("0s");
  await expect(button).toBeFocused();
});

test.describe("touch finish reflection", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 780 } });
  test("recorded foils respond to a press without creating page overflow", async ({ page }) => {
    await fixture(page);
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    const button = page.getByRole("button", { name: /Open Etched copies/ });
    const art = button.locator(".card-finish-art");
    await button.scrollIntoViewIfNeeded();
    await button.hover();
    expect(await art.evaluate((element) => getComputedStyle(element, "::after").animationName)).toBe("none");
    await page.mouse.down();
    await expect.poll(() => art.evaluate((element) => getComputedStyle(element, "::before").opacity)).toBe("0.6");
    expect(await art.evaluate((element) => getComputedStyle(element, "::after").animationName)).toBe("owned-card-reflection");
    await page.mouse.move(0, 0); await page.mouse.up();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});


test("compact grids fit a narrow screen and location labels carry only a private filter", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await fixture(page);
  await openCollectionView(page);
  await page.getByRole("button", { name: "4 cards per row" }).click();
  await expect(page.locator(".gallery-grid")).toHaveAttribute("data-columns", "4");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByText("Manage storage locations", { exact: true }).click();
  await page.locator(".locations summary").filter({ hasText: "Blue binder" }).click();
  await page.getByRole("button", { name: "Make QR label" }).click();
  await expect(page.getByRole("img", { name: "QR code for Blue binder" })).toBeVisible();
  const href = await page.getByRole("link", { name: "Open location" }).getAttribute("href");
  const location = new URL(href!);
  expect(location.origin).toBe(new URL(page.url()).origin);
  expect(location.hash).toBe("#/collection?filters=binder%3Dba125000-1234-4567-8910-123456789abc");
});
