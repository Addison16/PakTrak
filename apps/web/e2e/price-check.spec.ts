import { expect, test, type Page } from "@playwright/test";
import { installCamera } from "./camera-fixture";
import { noPriceAlerts } from "./price-alert-fixture";

const photo = { name: "One.jpg", mimeType: "image/jpeg", buffer: Buffer.from("synthetic photo") };
const art = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="140"><rect width="100" height="140" rx="6" fill="#1b4742"/><rect x="7" y="9" width="86" height="70" fill="#83a792"/><circle cx="55" cy="39" r="20" fill="#eec374"/><rect x="7" y="83" width="86" height="48" fill="#f7ecce"/></svg>';

async function fixture(page: Page) {
  const creates: { body: any; key: string }[] = [];
  const uploads: number[] = [];
  const searches: URL[] = [];
  const nonReads: string[] = [];
  const options = { missed: false, interrupt: false, unsupported: false, available: true, failed: false, expired: false, loseAcceptance: false };
  const accepted = new Set<string>();
  let id = "", game = "", reads = 0;
  await installCamera(page, { scene: true });
  await page.addInitScript(() => {
    localStorage.setItem("paktrak.camera-mode", "continuous");
    localStorage.setItem("paktrak.scan-defaults.price-member", JSON.stringify({ scan_binder: "Keep separate", copy_limit: 2 }));
  });
  await page.route("**/api/**", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    const json = (data: unknown) => route.fulfill({ json: data });
    if (req.method() !== "GET") {
      nonReads.push(req.method() + " " + path);
      expect(req.headers()["x-csrf-token"]).toBe("fixture");
    }
    if (path === "/api/auth/session") return json({ owner_id: "price-member", role: "member", tour_dismissed: true,
      display_name: "Collector", csrf_token: "fixture", preferred_price_source: "cardkingdom",
      multiple_scan_games: true, scan_cards_remaining: null, scan_card_limit: null, scan_cards_used: 0 });
    if (path === "/api/auth/status") return json({ setup_required: false });
    if (path === "/api/v1/price-alerts") return json(noPriceAlerts);
    if (path === "/api/v1/capabilities") return json({ max_upload_bytes: 104857600 });
    if (path === "/api/v1/data/status") return json({ feeds: [], available_games: options.available ? ["pokemon", "yugioh"] : [] });
    if (path === "/api/v1/scans" && req.method() === "GET") return json({ items: [], review_count: 0, next_offset: null });
    if (path === "/api/v1/scans" && req.method() === "POST") {
      const body = req.postDataJSON(), key = req.headers()["idempotency-key"];
      if (creates.at(-1)?.key !== key) id = "check-" + (creates.length + 1);
      game = body.game; reads = 0;
      creates.push({ body, key });
      return json({ id, game, price_only: !options.unsupported, add_to_collection: options.unsupported,
        uploaded: accepted.has(id), accepted_at: accepted.has(id) ? new Date().toISOString() : null });
    }
    if (path.endsWith("/upload")) {
      uploads.push(req.postDataBuffer()!.length);
      if (options.interrupt) { options.interrupt = false; return route.fulfill({ status: 503, json: { detail: "Upload interrupted." } }); }
      return json({ uploaded: true });
    }
    if (path.endsWith("/finalize")) {
      accepted.add(id);
      if (options.loseAcceptance) { options.loseAcceptance = false; return route.abort(); }
      return json({ scan_id: id });
    }
    if (path.endsWith("/image")) return route.fulfill({ contentType: "image/svg+xml", body: art });
    const mtg = game === "mtg", pokemon = game === "pokemon";
    const printing = (index: number) => {
      const variant = mtg ? "" : pokemon ? ["Normal", "Reverse Holofoil"][index] : ["1st Edition", "Unlimited"][index];
      return { game, id: "printing-" + index, name: "Orchard Guardian", display_name: "Orchard Guardian" + (variant ? " · " + variant : ""),
        variant, set_code: "tst", collector_number: mtg ? "7" : pokemon ? "007/099" : "TST-EN007", language: "en",
        finishes: mtg ? ["nonfoil", "foil", "etched"] : [pokemon && !index ? "nonfoil" : "foil"],
        set_name: "Orchard Dawn", rarity: "Rare", image_url: "/api/v1/catalog/printings/test/image" };
    };
    if (path === "/api/v1/catalog/search") { searches.push(url); return json({ items: [printing(1)], next_offset: null }); }
    if (path.endsWith("/prices")) {
      if (options.expired) return route.fulfill({ status: 410, json: { detail: "This price check expired." } });
      if (options.failed) return json({ game, state: "FAILED", error: "The photo could not be decoded." });
      if (!reads++) return json({ game, state: "PROCESSING", stage: "Identifying card" });
      const manual = url.searchParams.get("printing_id");
      return json({ state: "PHOTO_READY", game, provider: mtg ? "cardkingdom" : "tcgplayer", kind: mtg ? "NM retail" : "Market · via TCGCSV",
        updated_at: "2026-12-30T01:00:00Z", stale: !!manual, close_match: !mtg && !manual, crop_url: "/api/v1/scans/" + id + "/image",
        candidates: manual ? [{ printing: printing(1), prices: {}, match_score: null }] : options.missed ? [] :
          (mtg ? [0] : [0, 1]).map(index => ({ printing: printing(index), match_score: 0.94,
            prices: mtg ? { nonfoil: "1.23", foil: "8.99" } : { [printing(index).finishes[0]]: index ? "16.80" : "3.49" } })) });
    }
    throw new Error("Unexpected request " + path);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Price check", exact: true }).click();
  return { creates, uploads, nonReads, searches, options };
}

test("camera checks Magic finishes without sending collection defaults or starting continuous capture", async ({ page }) => {
  const { creates, uploads, nonReads } = await fixture(page);
  const scan = page.getByRole("button", { name: "Scan a card" });
  await expect(scan).toBeDisabled();
  await page.getByRole("combobox", { name: "Card game", exact: true }).selectOption("mtg");
  await scan.click();
  await expect(page.locator(".camera-heading")).toContainText("PRICE CHECK · Magic");
  await expect(page.locator(".camera-outline")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continuous" })).toHaveCount(0);
  await page.evaluate(() => { (window as any).cameraFixture.scene.card = 2; });
  await page.getByRole("button", { name: "Capture photo" }).click();
  await page.getByRole("button", { name: "Check price" }).click();
  await expect(page.getByText("Identifying card")).toBeVisible();
  await expect(page.locator("dd")).toHaveText(["$1.23", "$8.99", "No quote"]);
  await expect(page.locator(".price-source")).toContainText("Card Kingdom");
  await expect(page.locator("dd").first()).toBeInViewport();
  await expect(page.locator(".printing-price")).toContainText("Etched foil");
  await expect(page.getByRole("button", { name: /approve|import/i })).toHaveCount(0);
  expect(creates).toHaveLength(1);
  expect(creates[0].body).toEqual({ game: "mtg", price_only: true, add_to_collection: false, filename: expect.any(String), size: uploads[0], content_type: "image/jpeg" });
  expect(nonReads).toEqual(["POST /api/v1/scans", "PUT /api/v1/scans/check-1/upload", "POST /api/v1/scans/check-1/finalize"]);
  await page.reload();
  await expect(page.locator("dd").first()).toHaveText("$1.23");
  await expect(page.getByRole("combobox", { name: "Card game", exact: true })).toHaveValue("mtg");
  await page.getByRole("button", { name: "Scan next card" }).click();
  await expect(page.getByRole("button", { name: "Capture photo" })).toBeEnabled();
  await page.getByRole("button", { name: "Close camera" }).click();
  await page.getByRole("button", { name: "Collection scan" }).click();
  await expect(page.getByText("Keep separate", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("paktrak.camera-mode"))).toBe("continuous");
  expect(creates).toHaveLength(1);
});

for (const game of ["pokemon", "yugioh"]) test("shows distinct editions and manual prices for " + game, async ({ page }) => {
  const { creates, searches } = await fixture(page);
  await page.getByRole("combobox", { name: "Card game", exact: true }).selectOption(game);
  const file = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose photo" }).click();
  await (await file).setFiles(photo);
  await expect(page.getByText("Several versions match")).toBeVisible();
  await expect(page.locator("dd")).toHaveText(["$3.49", "$16.80"]);
  await expect(page.locator(".printing-price").last()).toContainText(game === "pokemon" ? "Reverse Holofoil" : "Unlimited");
  await expect(page.locator(".price-source")).toContainText("TCGplayer");
  expect(creates[0].body.game).toBe(game);
  await expect(page.locator(".printing-price").last()).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator("dd").first()).toBeInViewport();
  }
  await page.getByRole("button", { name: "Find another printing" }).click();
  await page.locator(".printing-choice").click();
  expect(searches.at(-1)?.searchParams.get("game")).toBe(game);
  await expect(page.getByText("No price available for this printing.")).toBeVisible();
  await expect(page.locator(".price-result")).not.toContainText("$0.00");
  await expect(page.locator(".price-source")).toContainText("Prices may be out of date");
  await page.getByRole("button", { name: "Back to scan results" }).click();
  await expect(page.locator("dd")).toHaveText(["$3.49", "$16.80"]);
  await page.getByRole("combobox", { name: "Card game", exact: true }).selectOption("mtg");
  await expect(page.locator(".price-result")).toHaveCount(0);
  expect(creates).toHaveLength(1);
});

test("retry uses one key, no match offers catalog search and unconfirmed destinations fail closed", async ({ page }) => {
  const { creates, uploads, options } = await fixture(page);
  options.missed = true; options.interrupt = true;
  await page.getByRole("combobox", { name: "Card game", exact: true }).selectOption("mtg");
  const input = page.locator('.price-check input[type="file"]:not([capture])');
  await input.setInputFiles(photo);
  await page.getByRole("button", { name: "Retry upload" }).click();
  await expect(page.getByText("No match found")).toBeVisible();
  expect(creates[0].key).toBeTruthy();
  expect(creates[0].key).toBe(creates[1].key);
  await page.getByRole("searchbox", { name: "Find an exact printing" }).fill("Orchard");
  await page.locator(".printing-choice").click();
  await expect(page.getByText("Selected printing")).toBeVisible();
  options.unsupported = true;
  await input.setInputFiles(photo);
  await expect(page.getByRole("alert")).toContainText("could not confirm price-only mode");
  expect(uploads).toHaveLength(2);
});

test("missing game catalog blocks capture and a failed job offers a fresh scan", async ({ page }) => {
  const { options } = await fixture(page);
  options.available = false;
  const game = page.getByRole("combobox", { name: "Card game", exact: true });
  await game.selectOption("pokemon");
  await expect(page.getByText(/Ask your server administrator/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Scan a card" })).toBeDisabled();
  await game.selectOption("mtg");
  options.failed = true;
  await page.locator('.price-check input[capture]').setInputFiles(photo);
  await expect(page.getByRole("alert")).toContainText("could not be decoded");
  await expect(page.getByRole("button", { name: "Scan next card" })).toBeEnabled();
});

test("a lost receipt can be recovered once and an expired result cannot show a saved price", async ({ page }) => {
  const { creates, uploads, nonReads, options } = await fixture(page);
  options.loseAcceptance = true;
  await page.getByRole("combobox", { name: "Card game", exact: true }).selectOption("mtg");
  await page.locator('.price-check input[capture]').setInputFiles(photo);
  await page.getByRole("button", { name: "Retry upload" }).click();
  await expect(page.locator("dd").first()).toHaveText("$1.23");
  expect(creates).toHaveLength(2);
  expect(creates[0].key).toBe(creates[1].key);
  expect(uploads).toHaveLength(1);
  expect(nonReads.filter(path => path.endsWith("/finalize"))).toHaveLength(1);
  options.expired = true;
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("no longer available");
  await expect(page.locator(".printing-price")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry price check" })).toHaveCount(0);
});
