import { existsSync } from "node:fs";
import { expect, test, type Page, type Request } from "@playwright/test";
import { navigate } from "./navigation";

const dragon = { id: "offline-dragon", name: "Shivan Dragon", set_code: "off", collector_number: "1", set_name: "Offline fixtures", language: "en", rarity: "rare", type_line: "Creature — Dragon", finishes: ["nonfoil", "foil"], image_url: "/brand/paktrak-mark.svg" };

// A server that can be switched off. While "down" every API request fails the
// way an unreachable home server does from mobile data; "gateway" answers the
// way Cloudflare does while the server behind it restarts.
const gatewayPage = (status: number) => ({ status, contentType: "text/html", body: "<!doctype html><title>Bad gateway</title><h1>Error " + status + "</h1>" });
function offlineFixture(options: { reject?: boolean } = {}) {
  const state = { down: false as boolean | "gateway", gatewayStatus: 502, owner: "offline-owner", lot: { id: "lot-1", printing: dragon, quantity: 3, finish: "foil", condition: "NM", binder: "Red binder", binder_id: "red", binder_kind: "binder", notes: "", version: 1 },
    edits: [] as { path: string; body: any; csrf: string; key: string }[] };
  const card = () => ({ printing: dragon, quantity: state.lot.quantity, location_count: 1, locations: [{ id: "red", name: "Red binder", quantity: state.lot.quantity }], value: "9.00", price_min: "3.00", price_max: "3.00", priced_copies: state.lot.quantity });
  function reply(path: string, req?: Request) {
    let json: any = {}, status = 200;
    if (path === "/api/health/live") json = { status: "ok" };
    else if (path === "/api/auth/session") json = { owner_id: state.owner, display_name: "Collector", role: "member", csrf_token: "csrf-" + state.edits.length, tour_dismissed: true, preferred_price_source: "tcgplayer", scan_cards_used: 0, scan_card_limit: null, scan_cards_remaining: null };
    else if (path === "/api/auth/status") json = { setup_required: false, guest_signup_enabled: true };
    else if (path === "/api/v1/capabilities") json = { max_upload_bytes: 104857600 };
    else if (path === "/api/v1/collection/cards") json = { copies: state.lot.quantity, cards: state.lot.quantity ? 1 : 0, items: state.lot.quantity ? [card()] : [], next_offset: null, valuation: { provider: "tcgplayer", amount: "9.00", priced_copies: 3, unpriced_copies: 0, feed: null } };
    else if (path === "/api/v1/collection/cards/" + dragon.id) json = card();
    else if (path === "/api/v1/collection/printings/" + dragon.id) json = { printing: dragon, faces: [{ name: dragon.name, image_url: dragon.image_url }], legalities: {}, prices: [], released_at: null, scryfall_url: null };
    else if (path === "/api/v1/collection") json = { copies: state.lot.quantity, items: [state.lot], next_offset: null };
    else if (path === "/api/v1/collection/lot-1/quantity" && req) {
      const body = req.postDataJSON();
      state.edits.push({ path, body, csrf: req.headers()["x-csrf-token"], key: req.headers()["idempotency-key"] });
      if (options.reject) { status = 409; json = { detail: "These copies changed on another device. Reload and try again." }; }
      else if (body.expected_version !== state.lot.version) { status = 409; json = { detail: "Version conflict" }; }
      else { state.lot = { ...state.lot, quantity: body.quantity, version: state.lot.version + 1 }; json = { id: "lot-1", quantity: state.lot.quantity, version: state.lot.version }; }
    }
    else if (path === "/api/v1/collection/filters") json = { sets: [{ code: "off", name: "Offline fixtures" }] };
    else if (path === "/api/v1/binders") json = { items: [{ id: "red", name: "Red binder", kind: "binder", copies: 3, version: 1, notes: "" }] };
    else if (path === "/api/v1/data/status") json = { feeds: [] };
    else if (["/api/v1/decks", "/api/v1/scans", "/api/v1/imports", "/api/v1/exports"].includes(path)) json = { items: [], next_offset: null };
    else { status = 404; json = { detail: "Not in fixture: " + path }; }
    return { status, json };
  }
  return { state, reply };
}

async function fixture(page: Page, options: { reject?: boolean } = {}) {
  const { state, reply } = offlineFixture(options);
  await page.route("**/api/**", async (route) => {
    if (state.down === "gateway") { await route.fulfill(gatewayPage(state.gatewayStatus)); return; }
    if (state.down) { await route.abort("addressunreachable"); return; }
    const req = route.request();
    await route.fulfill(reply(new URL(req.url()).pathname, req));
  });
  return state;
}

async function openCopies(page: Page) {
  await page.getByRole("button", { name: /^Open Shivan Dragon/ }).click();
  const dialog = page.getByRole("dialog", { name: "Shivan Dragon" });
  await dialog.getByText("Manage copies").click();
  await expect(dialog.locator(".copy-groups .badge")).toHaveText("3 copies");
  return dialog;
}
const status = (page: Page) => page.locator(".connection-status");

test("edits made offline are queued, listed and sent in order when the server is back", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/#/collection");
  const dialog = await openCopies(page);
  await expect(status(page)).toHaveCount(0);

  state.down = true;
  page.on("dialog", (prompt) => void prompt.accept());
  await dialog.getByRole("button", { name: "Remove 1 copy" }).click();
  await expect(dialog.getByText(/Saved on this device/)).toBeVisible();
  await expect(dialog.locator(".copy-groups .badge")).toHaveText("2 copies");
  await expect(status(page)).toHaveText("Offline · 1");
  // A second edit made against the same version is sent with the version the first one produces.
  await dialog.getByRole("button", { name: "Remove 1 copy" }).click();
  await expect(dialog.locator(".copy-groups .badge")).toHaveText("1 copy");
  await expect(status(page)).toHaveText("Offline · 2");
  expect(state.edits).toHaveLength(0);

  await dialog.getByRole("button", { name: "Close card details" }).click();
  await status(page).click();
  await expect(page.getByRole("heading", { name: "Queued actions" })).toBeVisible();
  const list = page.getByRole("list", { name: "Queued changes" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").first()).toContainText("Remove 1 copy of Shivan Dragon");
  await expect(list.getByRole("listitem").first()).toContainText("Red binder · 2 copies stay");
  await expect(list.getByRole("listitem").first()).toContainText("Waiting");
  await expect(page.locator(".queue-connection")).toContainText("Offline");

  state.down = false;
  await page.getByRole("button", { name: "Check connection" }).click();
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  await expect(status(page)).toHaveCount(0);
  expect(state.edits.map((edit) => edit.body)).toEqual([{ quantity: 2, expected_version: 1 }, { quantity: 1, expected_version: 2 }]);
  // A fresh CSRF token is used, and each edit keeps its own Idempotency-Key.
  expect(state.edits.every((edit) => edit.csrf.startsWith("csrf-"))).toBeTruthy();
  expect(new Set(state.edits.map((edit) => edit.key)).size).toBe(2);
  expect(state.lot.quantity).toBe(1);
});

test("the collection opens from saved copies when the server can't be reached", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/#/collection");
  await openCopies(page);
  state.down = true;
  await page.reload();
  await expect(status(page)).toHaveText("Offline");
  // The open card comes back from its saved copy too.
  const dialog = page.getByRole("dialog", { name: "Shivan Dragon" });
  await dialog.getByText("Manage copies").click();
  await expect(dialog.locator(".copy-groups .badge")).toHaveText("3 copies");
  await expect(dialog.locator(".copy-groups")).toContainText("Red binder");
  await dialog.getByRole("button", { name: "Close card details" }).click();
  await expect(page.getByRole("button", { name: /^Open Shivan Dragon/ })).toBeVisible();
  // Something never opened while connected says so instead of failing silently.
  await navigate(page, "Queued actions");
  await expect(page.locator(".queue-connection")).toContainText("you’re seeing copies saved on this device");
});

test("another account signing in on the same device doesn’t get the previous account’s saved copies", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/#/collection");
  await openCopies(page);
  const savedFor = (owner: string) => page.evaluate((prefix) => new Promise<number>((resolve) => {
    const open = indexedDB.open("paktrak-offline");
    open.onsuccess = () => {
      const request = open.result.transaction("responses").objectStore("responses").getAllKeys();
      request.onsuccess = () => resolve((request.result as string[]).filter((key) => key.startsWith(prefix + " ")).length);
    };
    open.onerror = () => resolve(-1);
  }), owner);
  expect(await savedFor("offline-owner")).toBeGreaterThan(0);
  // Inspect the app's current schema. Both a single shot and a continuous
  // sheet belong to the signed-in collector and must be cleared on change.
  const pendingPhotos = (seed = false) => page.evaluate((insert) => new Promise<number[]>((resolve, reject) => {
    const open = indexedDB.open("paktrak-pending-photos");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["photos", "sheets"], insert ? "readwrite" : "readonly");
      const photos = tx.objectStore("photos"), sheets = tx.objectStore("sheets");
      if (insert) {
        const photo = { owner: "offline-owner", filename: "cards.jpg", savedAt: Date.now() };
        photos.put({ ...photo, file: new ArrayBuffer(8), mimeType: "image/jpeg" });
        sheets.put({ ...photo, key: "first", bytes: new ArrayBuffer(8), cards: 1, sealed: true });
      }
      const shots = photos.count(), batches = sheets.count();
      tx.oncomplete = () => { db.close(); resolve([shots.result, batches.result]); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), seed);
  expect(await pendingPhotos(true)).toEqual([1, 1]);
  // A second person signs in on this phone with an empty collection: the first
  // collector's copies are removed before anything of theirs is shown or saved.
  state.owner = "second-owner";
  state.lot = { ...state.lot, quantity: 0 };
  await page.reload();
  await expect(page.locator("main")).toContainText("0 copies");
  expect(await savedFor("offline-owner")).toBe(0);
  expect(await pendingPhotos()).toEqual([0, 0]);
  state.down = true;
  await page.reload();
  await expect(status(page)).toHaveText("Offline");
  await expect(page.locator("main")).toContainText("0 copies");
  await expect(page.getByRole("button", { name: /^Open Shivan Dragon/ })).toHaveCount(0);
});

test("an edit the server turns down stays in the list with the reason until removed", async ({ page }) => {
  const state = await fixture(page, { reject: true });
  await page.goto("/#/collection");
  const dialog = await openCopies(page);
  state.down = true;
  page.on("dialog", (prompt) => void prompt.accept());
  await dialog.getByRole("button", { name: "Remove 1 copy" }).click();
  await expect(status(page)).toHaveText("Offline · 1");
  await dialog.getByRole("button", { name: "Close card details" }).click();
  await navigate(page, "Queued actions");
  state.down = false;
  await page.getByRole("button", { name: "Check connection" }).click();
  const item = page.getByRole("list", { name: "Queued changes" }).getByRole("listitem");
  await expect(item).toContainText("Not sent");
  await expect(item).toContainText("These copies changed on another device.");
  await expect(status(page)).toHaveText("1 not sent");
  await page.getByRole("button", { name: "Remove from queue: Remove 1 copy of Shivan Dragon" }).click();
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  await expect(status(page)).toHaveCount(0);
  expect(state.edits).toHaveLength(1);
});

test("saving for offline lets any card's copies open later without a connection", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/#/queue");
  await page.getByRole("button", { name: "Save collection for offline" }).click();
  await expect(page.getByText(/^Saved 1 card and 0 decks/)).toBeVisible();
  state.down = true;
  await navigate(page, "Collection");
  // Manage copies was never opened while connected; the saved list of every copy fills in.
  await openCopies(page);
  await expect(status(page)).toHaveText("Offline");
});

test("a Bad gateway page from Cloudflare counts as offline: saved copies show and edits are queued", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/#/collection");
  const dialog = await openCopies(page);
  state.down = "gateway"; state.gatewayStatus = 521;
  page.on("dialog", (prompt) => void prompt.accept());
  await dialog.getByRole("button", { name: "Remove 1 copy" }).click();
  await expect(dialog.getByText(/Saved on this device/)).toBeVisible();
  await expect(status(page)).toHaveText("Offline · 1");
  expect(state.edits).toHaveLength(0);
  await dialog.getByRole("button", { name: "Close card details" }).click();
  await expect(dialog).toBeHidden();

  // Its other "server is down" answers work the same way when the app opens.
  for (const code of [502, 503, 530]) {
    state.gatewayStatus = code;
    await page.goto("/#/collection");
    await expect(status(page)).toHaveText("Offline · 1");
    await expect(page.getByRole("button", { name: /^Open Shivan Dragon/ })).toBeVisible();
  }

  await navigate(page, "Queued actions");
  state.down = false;
  await page.getByRole("button", { name: "Check connection" }).click();
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  expect(state.edits.map((edit) => edit.body)).toEqual([{ quantity: 2, expected_version: 1 }]);
});

test("the server's own 503 answer is shown as an error, not as offline", async ({ page }) => {
  const state = await fixture(page);
  await page.route("**/api/v1/collection/lot-1/quantity", (route) => route.fulfill({ status: 503, headers: { "X-Request-ID": "6f1c1a52-1111-4222-8333-944455556666" },
    json: { detail: "Photo storage is temporarily unavailable. Retry the same action.", error_code: "storage_unavailable" } }));
  await page.goto("/#/collection");
  const dialog = await openCopies(page);
  page.on("dialog", (prompt) => void prompt.accept());
  await dialog.getByRole("button", { name: "Remove 1 copy" }).click();
  await expect(dialog.getByText(/Photo storage is temporarily unavailable/).first()).toBeVisible();
  await expect(status(page)).toHaveCount(0);
  expect(state.down).toBe(false);
});

test.describe("installed app", () => {
  test.use({ serviceWorkers: "allow" });
  // Worker requests bypass page.route in WebKit. Serve the actual build with a
  // switchable local API so both engines encounter the same network failures.
  for (const [failure, name] of [
    ["offline", "opens with no connection at all once it has been loaded over HTTPS or localhost"],
    ["gateway", "opens from its saved copy when Cloudflare answers Bad gateway for the page"],
  ] as const) test(name, async ({ page, context }) => {
    test.skip(!existsSync("dist/sw.js"), "Run npm run build to test the installed app.");
    const { preview } = await import("vite");
    const { state, reply } = offlineFixture();
    let failedPages = 0;
    const server = await preview({
      configFile: false, logLevel: "error", preview: { host: "127.0.0.1", port: 0 },
      plugins: [{
        name: "offline-fixture",
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            const path = new URL(req.url || "/", "http://localhost").pathname;
            if (state.down === "gateway") {
              if (path === "/") failedPages++;
              const error = gatewayPage(state.gatewayStatus);
              res.writeHead(error.status, { "Content-Type": error.contentType }).end(error.body);
            } else if (state.down) res.destroy();
            else if (path.startsWith("/api/")) {
              const { status, json } = reply(path);
              res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(json));
            } else next();
          });
        },
      }],
    });
    try {
      await page.goto(new URL("/#/collection", server.resolvedUrls!.local[0]).href);
      const card = page.getByRole("button", { name: /^Open Shivan Dragon/ });
      await expect(card).toBeVisible();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
      state.down = failure === "offline" ? true : "gateway";
      if (failure === "offline") await context.setOffline(true);
      await page.reload();
      await expect(card).toBeVisible();
      await expect(status(page)).toHaveText("Offline");
      if (failure === "gateway") expect(failedPages).toBeGreaterThan(0);
    } finally {
      await context.setOffline(false);
      await server.close();
    }
  });
});

test("an incomplete offline refresh keeps the previous download usable", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/#/queue");
  const save = page.getByRole("button", { name: "Save collection for offline" });
  await save.click();
  await expect(page.getByText(/^Saved 1 card and 0 decks/)).toBeVisible();
  await page.route("**/api/v1/collection?offset=0", route =>
    route.fulfill({ json: { copies: 0, items: [], next_offset: null } }), { times: 1 });
  await save.click();
  await expect(page.getByText(/previous download is unchanged/)).toBeVisible();
  state.down = true;
  await page.reload();
  await navigate(page, "Collection");
  await openCopies(page);
  await expect(status(page)).toHaveText("Offline");
});
