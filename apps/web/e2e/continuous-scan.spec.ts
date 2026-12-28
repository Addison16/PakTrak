import { expect, test, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { installCamera } from "./camera-fixture";
import { noPriceAlerts } from "./price-alert-fixture";

type Upload = { id: string; filename: string; bytes: Buffer };

async function continuousPage(page: Page, options: { game?: "pokemon" | "yugioh"; failUploads?: number; duplicate?: boolean } = {}) {
  await installCamera(page, { scene: true });
  const uploads: Upload[] = [], creates: any[] = [];
  const attempts: Buffer[] = [];
  const scans = new Map<string, any>();
  const keys = new Map<string, string>();
  let failures = options.failUploads || 0;
  await page.route("**/api/**", async (route) => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === "/api/v1/price-alerts") return route.fulfill({ json: noPriceAlerts });
    let json: any = {};
    if (path === "/api/auth/session") json = { multiple_scan_games: !!options.game, owner_id: "continuous-fixture", display_name: "Camera collector", csrf_token: "camera-csrf", role: "member", tour_dismissed: true, preferred_price_source: "tcgplayer", scan_cards_used: 0, scan_card_limit: null, scan_cards_remaining: null };
    else if (path === "/api/auth/status") json = { setup_required: false, guest_signup_enabled: true };
    else if (path === "/api/v1/data/status") json = { feeds: [{ name: options.game, enabled: true, state: "READY" }], available_games: [options.game] };
    else if (path === "/api/v1/capabilities") json = { max_upload_bytes: 104857600 };
    else if (path === "/api/v1/scans" && request.method() === "GET") json = { items: [...scans.values()].reverse(), next_offset: null };
    else if (path === "/api/v1/scans" && request.method() === "POST") {
      const key = request.headers()["idempotency-key"];
      if (keys.has(key)) return route.fulfill({ json: scans.get(keys.get(key)!) });
      keys.set(key, `sheet-${scans.size + 1}`);
      const id = `sheet-${scans.size + 1}`; creates.push(request.postDataJSON());
      const scan = { id, filename: request.postDataJSON().filename, state: "UPLOADING", uploaded: false, accepted_at: null, created_at: "2026-12-05T00:00:00Z", expires_at: null, width: null, height: null, thumbnail_url: null, duplicate_scan_id: null, job: null };
      scans.set(id, scan); json = scan;
    } else if (path.endsWith("/upload")) {
      const bytes = request.postDataBuffer()!;
      attempts.push(bytes);
      if (failures > 0) { failures--; return route.fulfill({ status: 503, json: { detail: "Upload interrupted. Try again." } }); }
      const id = path.split("/")[4], scan = scans.get(id);
      if (options.duplicate) scan.duplicate_scan_id = "prior-sheet";
      scan.uploaded = true; uploads.push({ id, filename: scan.filename, bytes });
      json = { uploaded: true };
    } else if (path.endsWith("/finalize")) {
      const scan = scans.get(path.split("/")[4]);
      scan.accepted_at = "2026-12-05T00:01:00Z"; scan.state = "QUEUED";
      scan.job = { id: scan.id + "-job", state: "QUEUED", stage: "Preparing your photo", attempts: 0, error_message: null };
      return route.fulfill({ status: 202, json: { scan_id: scan.id, safe_to_disconnect: true } });
    } else if (path.startsWith("/api/v1/scans/") && scans.has(path.split("/")[4])) json = scans.get(path.split("/")[4]);
    else throw new Error("Unexpected continuous fixture request: " + path);
    await route.fulfill({ json });
  });
  await page.goto("/");
  if (options.game) {
    const selector = page.getByLabel("Scan game");
    await expect(selector).toHaveValue("");
    for (const name of [/^Take photo$/, /^Choose photo$/, /^Continuous scan/]) {
      await expect(page.getByRole("button", { name })).toBeDisabled();
    }
    await selector.selectOption(options.game);
    await expect(page.getByRole("button", { name: "Take photo", exact: true })).toBeEnabled();
    await page.reload();
    await expect(selector).toHaveValue(options.game);
  }
  await page.getByRole("button", { name: "Take photo", exact: true }).click();
  await expect(page.getByRole("button", { name: "Capture photo", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Continuous", exact: true }).click();
  await expect(page.getByRole("button", { name: "Capture card now", exact: true })).toBeEnabled();
  return { uploads, creates, attempts };
}

const scene = (page: Page, value: { card: number | null; moving?: boolean; nudge?: number; clutter?: "glare" | "hand" | "box"; table?: "dark" }) =>
  page.evaluate((value) => { (window as any).cameraFixture.scene = { moving: false, ...value }; }, value);
const status = (page: Page) => page.locator(".camera-copy strong");

async function placeCard(page: Page, card: number, expected: number) {
  await scene(page, { card: null });
  await expect(page.locator(".camera-copy p").first()).toHaveText("Line up the card edges with the outline.");
  // The outline must stay empty for a moment, so a card lifted for an instant isn't taken twice.
  await page.waitForTimeout(450);
  await scene(page, { card });
  await expect(status(page)).toHaveText(`${expected} ${expected === 1 ? "card" : "cards"} captured`);
}

// Says whether the picture, the made-up camera or the scanning stopped when a check fails.
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const state = () => page.evaluate(() => {
    const video = document.querySelector<HTMLVideoElement>("dialog video"), source = document.querySelector<HTMLCanvasElement>("dialog canvas[aria-hidden=true]:not(.camera-last-card)");
    const track = (video?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    const middle = (from: CanvasImageSource | null | undefined, width = 0, height = 0) => {
      if (!from || !width) return null;
      const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d")!;
      const draw = (window as any).cameraFixture?.nativeDraw || context.drawImage;
      draw.call(context, from, width / 2, height / 2, 1, 1, 0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).join(",");
    };
    return { hint: document.querySelector(".camera-copy p")?.textContent, ready: video?.readyState, paused: video?.paused, time: video?.currentTime, track: track?.readyState, muted: track?.muted,
      size: `${video?.videoWidth}x${video?.videoHeight}`, video: middle(video, video?.videoWidth, video?.videoHeight), camera: middle(source, source?.width, source?.height), hidden: document.hidden, scene: (window as any).cameraFixture?.scene, drawn: (window as any).cameraFixture?.drawn };
  }).catch((error) => String(error));
  const seen = [await state()];
  await page.waitForTimeout(1000); seen.push(await state());
  // Does restarting playback bring back a picture that stopped changing?
  await page.evaluate(async () => { const video = document.querySelector<HTMLVideoElement>("dialog video"); video?.pause(); await video?.play(); }).catch(() => {});
  await page.waitForTimeout(1000); seen.push(await state());
  console.log("Camera at failure, a second later, and after restarting playback:", JSON.stringify(seen));
});

test("captures each settled card once and sends every 12 cards as one batch", async ({ page }, info) => {
  const { uploads, creates } = await continuousPage(page);
  await expect(page.locator(".camera-outline")).toBeVisible();
  await expect(page.locator(".camera-copy p").first()).toHaveText("Line up the card edges with the outline.");
  // The mode is remembered on this device.
  expect(await page.evaluate(() => localStorage.getItem("paktrak.camera-mode"))).toBe("continuous");

  // A moving card is not captured; once it settles, it is.
  await scene(page, { card: 1, moving: true });
  await page.waitForTimeout(1200);
  await expect(status(page)).toHaveText("Cards are captured when they settle in the outline.");
  await scene(page, { card: 1 });
  await expect(status(page)).toHaveText("1 card captured");
  await expect(page.locator(".camera-copy p").first()).toHaveText("Captured. Swap in the next card.");
  // The same card left in place is not captured again.
  await page.waitForTimeout(1500);
  await expect(status(page)).toHaveText("1 card captured");
  await expect(page.locator(".camera-last-card")).toBeVisible();

  // Another copy of the same card counts once the outline was emptied in between.
  await placeCard(page, 1, 2);
  // Swapping straight to a different card works without emptying the outline.
  await scene(page, { card: 2 });
  await expect(status(page)).toHaveText("3 cards captured");
  for (let card = 3; card <= 12; card++) await placeCard(page, card, card + 1);
  await expect.poll(() => uploads.length).toBe(1);
  await expect(page.locator(".camera-copy")).toContainText("12 cards sent as 1 batch. 1 of 12 on the next batch.");

  await placeCard(page, 13, 14);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await scene(page, { card: 14 });
  await page.waitForTimeout(1200);
  await expect(status(page)).toHaveText("14 cards captured");
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(status(page)).toHaveText("15 cards captured");

  // The Photo mode can't be chosen while cards are waiting.
  await expect(page.getByRole("button", { name: "Photo", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Finish and send 3 cards" }).click();
  await expect(page.locator(".camera-dialog")).toHaveCount(0);
  await expect(page.getByText("15 cards sent to Batches.")).toBeVisible();
  expect(uploads).toHaveLength(2);
  expect(uploads[0].filename).toMatch(/^PakTrak-continuous-.*\.jpg$/);
  expect((await page.evaluate(() => (window as any).cameraFixture.stats)).active).toBe(0);

  // Sheets are ordinary photos marked as card sheets: four tiles across, three down.
  const sizes = await page.evaluate(async (images) => Promise.all(images.map(async (base64) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (value) => value.charCodeAt(0))], { type: "image/jpeg" }));
    return [bitmap.width, bitmap.height];
  })), uploads.map((upload) => upload.bytes.toString("base64")));
  expect(sizes).toEqual([[3520, 3492], [3520, 3492]]);
  expect(creates.map((body) => body.sheet_cards)).toEqual([12, 3]);
  expect(creates.map((body) => body.capture_layout)).toEqual(["card-sheet-v1", "card-sheet-v1"]);
  if (process.env.CONTINUOUS_SHEETS) uploads.forEach((upload, index) => writeFileSync(`${process.env.CONTINUOUS_SHEETS}/sheet-${index + 1}.jpg`, upload.bytes));
  void info;
});

test("captures nothing until a card is in the outline, and never the same card twice", async ({ page }) => {
  await continuousPage(page);
  // An empty table, a reflection, a hand and a stray straight edge are not cards.
  for (const clutter of [undefined, "glare", "hand", "box"] as const) {
    await scene(page, { card: null, clutter });
    await page.waitForTimeout(900);
    await expect(page.locator(".camera-copy p").first()).toHaveText("Line up the card edges with the outline.");
  }
  await expect(status(page)).toHaveText("Cards are captured when they settle in the outline.");

  await scene(page, { card: 3 });
  await expect(status(page)).toHaveText("1 card captured");
  // The same card nudged a little, or briefly covered by a hand, isn't taken again.
  await scene(page, { card: 3, nudge: 8 });
  await page.waitForTimeout(1500);
  await scene(page, { card: null, clutter: "hand" });
  await page.waitForTimeout(150);
  await scene(page, { card: 3, nudge: -6 });
  await page.waitForTimeout(1500);
  await expect(status(page)).toHaveText("1 card captured");

  // A black-bordered card on a black desk is still found by its coloured frame.
  await scene(page, { card: null, table: "dark" });
  await page.waitForTimeout(900);
  await expect(page.locator(".camera-copy p").first()).toHaveText("Line up the card edges with the outline.");
  await scene(page, { card: 6, table: "dark" });
  await expect(status(page)).toHaveText("2 cards captured");

  // The manual button still captures on demand.
  await page.getByRole("button", { name: "Capture card now", exact: true }).click();
  await expect(status(page)).toHaveText("3 cards captured");
});

test("waits the chosen time between captures", async ({ page }) => {
  await continuousPage(page);
  const wait = page.getByRole("button", { name: /^Wait .* between captures/ });
  await expect(wait).toHaveText("Wait 1 s");
  await wait.click(); await expect(wait).toHaveText("Wait 2 s");
  await wait.click(); await expect(wait).toHaveText("Wait 3 s");
  expect(await page.evaluate(() => localStorage.getItem("paktrak.continuous-wait"))).toBe("3000");
  // The choice is remembered on this device.
  await page.reload();
  await page.getByRole("button", { name: "Take photo", exact: true }).click();
  await expect(wait).toHaveText("Wait 3 s");
  // The controls can render before WebKit has delivered a frame after reload.
  await expect(page.locator(".camera-copy p").first()).toHaveText("Line up the card edges with the outline.");

  await scene(page, { card: 1 });
  await expect(status(page)).toHaveText("1 card captured");
  const first = Date.now();
  // A different card swapped straight in waits out the 3 seconds.
  await scene(page, { card: 2 });
  await expect(status(page)).toHaveText("2 cards captured", { timeout: 8000 });
  expect(Date.now() - first).toBeGreaterThan(2500);
  // A card shown only during the wait doesn't let the previous card be taken again afterwards.
  await page.waitForTimeout(200);
  await scene(page, { card: 3 });
  await page.waitForTimeout(600);
  await scene(page, { card: 2 });
  await page.waitForTimeout(4000);
  await expect(status(page)).toHaveText("2 cards captured");

  await wait.click(); await expect(wait).toHaveText("Wait 0.5 s");
});

test("keeps captured cards when an upload fails and sends them on retry", async ({ page }) => {
  const { uploads, creates, attempts } = await continuousPage(page, { failUploads: 1 });
  await scene(page, { card: 4 });
  await expect(status(page)).toHaveText("1 card captured");
  await page.getByRole("button", { name: "Finish and send 1 card" }).click();
  await expect(page.locator(".camera-feedback[role=alert]")).toContainText("Your captured cards are kept here.");
  expect(attempts).toHaveLength(1);
  expect(uploads).toHaveLength(0);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.locator(".camera-dialog")).toHaveCount(0);
  await expect(page.getByText("1 card sent to Batches.")).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0].length).toBeGreaterThan(0);
  expect(attempts[1].equals(attempts[0])).toBe(true);
  expect(creates).toHaveLength(1);
  expect(creates[0]).toMatchObject({ sheet_cards: 1, capture_layout: "card-sheet-v1" });
  expect(uploads).toHaveLength(1);
});

test("asks before discarding cards that haven't been sent", async ({ page }) => {
  const { uploads } = await continuousPage(page);
  await page.getByRole("button", { name: "Capture card now", exact: true }).click();
  await expect(status(page)).toHaveText("1 card captured");
  let asked = "";
  page.once("dialog", (dialog) => { asked = dialog.message(); void dialog.dismiss(); });
  await page.getByRole("button", { name: "Close camera" }).click();
  expect(asked).toBe("Discard 1 card? It hasn't been sent to your batches yet.");
  await expect(page.locator(".camera-dialog")).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Close camera" }).click();
  await expect(page.locator(".camera-dialog")).toHaveCount(0);
  expect(uploads).toHaveLength(0);
});

for (const size of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 860 }]) {
  test(`fits the continuous controls at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size);
    await continuousPage(page);
    // Wait for the live detector to observe the empty table before changing the stream.
    await expect(page.locator(".camera-copy p").first()).toHaveText("Line up the card edges with the outline.");
    await scene(page, { card: 5 });
    await expect(status(page)).toHaveText("1 card captured");
    const finish = page.getByRole("button", { name: "Finish and send 1 card" });
    await expect(finish).toBeInViewport();
    for (const name of ["Capture card now", "Close camera", "Pause", "Continuous"]) {
      const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height + 1);
    }
    expect(await page.locator(".camera-dialog").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    if (process.env.CONTINUOUS_SHOTS) await page.screenshot({ path: `${process.env.CONTINUOUS_SHOTS}/continuous-${size.width}.png` });
  });
}


test("undo and reload recover just the remaining card", async ({ page }) => {
  const { uploads } = await continuousPage(page);
  const capture = page.getByRole("button", { name: "Capture card now", exact: true });
  await capture.click();
  await expect(status(page)).toHaveText("1 card captured");
  await capture.click();
  await expect(status(page)).toHaveText("2 cards captured");
  await page.getByRole("button", { name: "Undo last" }).click();
  await expect(status(page)).toHaveText("1 card captured");
  await expect(capture).toBeEnabled();
  await page.reload();
  await expect(page.getByText("1 unsent on this device")).toBeVisible();
  await page.getByRole("button", { name: "Send this sheet" }).click();
  await expect(page.getByText("1 unsent on this device")).toHaveCount(0);
  expect(uploads).toHaveLength(1);
});

test("a duplicate waits for explicit acceptance without uploading twice", async ({ page }) => {
  const { uploads, creates } = await continuousPage(page, { duplicate: true });
  await page.getByRole("button", { name: "Capture card now", exact: true }).click();
  await expect(status(page)).toHaveText("1 card captured");
  await page.getByRole("button", { name: "Finish and send 1 card" }).click();
  const send = page.getByRole("button", { name: "Send duplicate anyway" });
  await expect(send).toBeVisible();
  await expect(page.getByText("1 local · 0 accepted")).toBeVisible();
  await send.click();
  await expect(page.getByText("1 card sent to Batches.")).toBeVisible();
  expect(uploads).toHaveLength(1);
  expect(creates).toHaveLength(1);
});

for (const width of [390, 1280]) test(`Continuous scan is a full button beside Take photo and Choose photo at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await continuousPage(page);
  // Start from a device that last used single photos, so only the button chooses continuous mode.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const actions = page.locator(".capture-actions");
  const button = actions.getByRole("button", { name: /^Continuous scan/ });
  await expect(button).toHaveClass(/\bbutton\b/);
  await expect(button).toContainText("12 cards per batch");
  const [take, choose, continuous] = await Promise.all(["Take photo", "Choose photo"].map((name) => actions.getByRole("button", { name, exact: true }).boundingBox()).concat(button.boundingBox()));
  expect(continuous!.height).toBeGreaterThanOrEqual(44);
  if (width < 721) {
    // A phone gives it the full row under the other two.
    expect(continuous!.y).toBeGreaterThan(take!.y + take!.height - 1);
    expect(continuous!.width).toBeGreaterThan(take!.width + choose!.width);
  } else expect(Math.abs(continuous!.y - take!.y)).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button.click();
  await expect(page.getByRole("button", { name: "Capture card now", exact: true })).toBeEnabled();
});

for (const game of ["pokemon", "yugioh"] as const) test(`continuous guide records the game and occupied slots for ${game}`, async ({ page }) => {
  const { creates } = await continuousPage(page, { game });
  await expect(page.locator(".camera-heading")).toContainText(game === "pokemon" ? "Pokémon" : "Yu-Gi-Oh!");
  await page.getByRole("button", { name: "Capture card now", exact: true }).click();
  await page.getByRole("button", { name: "Finish and send 1 card", exact: true }).click();
  await expect.poll(() => creates.length).toBe(1);
  expect(creates[0]).toMatchObject({ game, sheet_cards: 1, capture_layout: "card-sheet-v1" });
});
