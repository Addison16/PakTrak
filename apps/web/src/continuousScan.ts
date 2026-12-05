import { drawSharpest, photoFile, type Area } from "./camera";

// Continuous scanning watches a card-shaped outline in the live view. When a
// new card settles there, it keeps the sharpest of a few frames of the area
// around the outline and lays it on a sheet as one tile. A full (or finished)
// sheet is one ordinary photo upload marked "card-sheet-v1", so each sheet
// becomes one batch with the usual matching and review. The server looks for
// one card inside each tile (detect_sheet_regions in detection.py), so these
// numbers must match the ones there.
export const SHEET_LAYOUT = "card-sheet-v1";
export const SHEET_COLUMNS = 4, SHEET_ROWS = 3, SHEET_CARDS = SHEET_COLUMNS * SHEET_ROWS;
const TILE_WIDTH = 820, TILE_HEIGHT = 1100, GAP = 48, SHEET_BACKGROUND = "#808080";
// The card outline's height as a share of the tile.
export const OUTLINE_HEIGHT = .76, CARD_RATIO = 63 / 88;

// The area kept from each frame: the tile's shape, centered, as large as fits
// a little inside the picture.
export function captureArea(width: number, height: number): Area {
  const scale = Math.min(width * .94 / TILE_WIDTH, height * .94 / TILE_HEIGHT);
  const w = Math.round(TILE_WIDTH * scale), h = Math.round(TILE_HEIGHT * scale);
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h };
}

// The card outline inside that area, in the same coordinates.
export function cardOutline(area: Area): Area {
  const height = area.height * OUTLINE_HEIGHT, width = height * CARD_RATIO * (area.width / area.height) / (TILE_WIDTH / TILE_HEIGHT);
  return { x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) / 2, width, height };
}

export class Sheet {
  readonly canvas = document.createElement("canvas");
  private context: CanvasRenderingContext2D;
  count = 0;
  constructor() {
    // 3520 × 3492 stays under iPhone Safari's 16.7-megapixel canvas limit.
    this.canvas.width = SHEET_COLUMNS * TILE_WIDTH + (SHEET_COLUMNS + 1) * GAP;
    this.canvas.height = SHEET_ROWS * TILE_HEIGHT + (SHEET_ROWS + 1) * GAP;
    const context = this.canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Continuous scanning is unavailable in this browser. Use Photo instead.");
    this.context = context;
    this.clear();
  }
  clear() {
    this.count = 0;
    this.context.fillStyle = SHEET_BACKGROUND;
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }
  get full() { return this.count >= SHEET_CARDS; }
  // Adds the sharpest of a few frames and returns the tile's place on the sheet.
  async add(video: HTMLVideoElement, frames = 3): Promise<Area> {
    const area = captureArea(video.videoWidth, video.videoHeight);
    const column = this.count % SHEET_COLUMNS, row = Math.floor(this.count / SHEET_COLUMNS);
    const tile = { x: GAP + column * (TILE_WIDTH + GAP), y: GAP + row * (TILE_HEIGHT + GAP), width: TILE_WIDTH, height: TILE_HEIGHT };
    this.context.imageSmoothingQuality = "high";
    await drawSharpest(video, this.context, area, tile, frames);
    this.count++;
    return tile;
  }
  // Draws one tile, scaled, into a small preview canvas.
  preview(tile: Area, target: HTMLCanvasElement) {
    const context = target.getContext("2d");
    if (!context) return;
    const outline = cardOutline(tile);
    context.clearRect(0, 0, target.width, target.height);
    context.drawImage(this.canvas, outline.x, outline.y, outline.width, outline.height, 0, 0, target.width, target.height);
  }
  async photo(): Promise<File> {
    const blob = await new Promise<Blob>((resolve, reject) => this.canvas.toBlob((value) => {
      if (value) resolve(value); else reject(new Error("This sheet of cards couldn't be saved. Try again."));
    }, "image/jpeg", .92));
    return photoFile(blob, "jpg", "continuous-");
  }
  release() { this.canvas.width = 0; this.canvas.height = 0; }
}

// A tiny grey copy of the kept area, used to tell a still card from a moving
// hand and a new card from the one already captured.
const PROBE = 72;
export type Look = { present: boolean; still: boolean; waiting: boolean };

export class Watcher {
  private canvas = document.createElement("canvas");
  private context: CanvasRenderingContext2D | null;
  private previous: Float32Array | null = null;
  private captured: Float32Array | null = null;
  private steady = 0;
  // Set once the outline has been emptied or shows something new since the last capture.
  private armed = true;
  constructor() {
    this.canvas.width = PROBE; this.canvas.height = PROBE;
    this.context = this.canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  }
  private read(video: HTMLVideoElement) {
    if (!this.context) return null;
    const area = captureArea(video.videoWidth, video.videoHeight);
    this.context.drawImage(video, area.x, area.y, area.width, area.height, 0, 0, PROBE, PROBE);
    const { data } = this.context.getImageData(0, 0, PROBE, PROBE);
    const light = new Float32Array(PROBE * PROBE);
    for (let i = 0; i < light.length; i++) light[i] = data[i * 4] * .299 + data[i * 4 + 1] * .587 + data[i * 4 + 2] * .114;
    return light;
  }
  // Looks at the current frame. Returns "capture" when a new card has settled.
  look(video: HTMLVideoElement): { look: Look; capture: boolean } | null {
    if (video.readyState < 2 || !video.videoWidth) return null;
    const light = this.read(video);
    if (!light) return null;
    const present = cardPresent(light);
    const motion = this.previous ? difference(light, this.previous, 0, 0, PROBE, PROBE) : 255;
    const inner = artArea();
    const change = this.captured ? difference(light, this.captured, inner.x, inner.y, inner.width, inner.height) : 255;
    const likeness = this.captured ? similarity(light, this.captured, inner) : 0;
    this.previous = light;
    if (!present || change > NEW_CARD || likeness < SAME_CARD) this.armed = true;
    this.steady = motion < STILL ? this.steady + 1 : 0;
    const capture = this.armed && present && this.steady >= SETTLE;
    return { look: { present, still: this.steady > 0, waiting: !this.armed }, capture };
  }
  // Remembers what was captured so the same card isn't taken again.
  remember(video: HTMLVideoElement) {
    const light = this.read(video);
    if (light) this.captured = light;
    this.armed = false; this.steady = 0;
  }
  release() { this.canvas.width = 0; this.canvas.height = 0; }
}

// Mean brightness change per pixel (0–255) that still counts as holding still,
// and how many looks in a row must be still before capturing.
const STILL = 6, SETTLE = 3;
// A different card is there when the picture inside the outline changed a lot
// against the last capture, or its pattern no longer lines up with it (the
// same card held a little differently still correlates strongly).
const NEW_CARD = 18, SAME_CARD = .8;

// Where a card's art sits inside the outline: different cards share their
// frame and text box layout, so compare the art to tell them apart.
function artArea(): Area {
  const outline = cardOutline({ x: 0, y: 0, width: PROBE, height: PROBE });
  return { x: Math.round(outline.x + outline.width * .12), y: Math.round(outline.y + outline.height * .13), width: Math.round(outline.width * .76), height: Math.round(outline.height * .38) };
}

function innerArea(): Area {
  const outline = cardOutline({ x: 0, y: 0, width: PROBE, height: PROBE });
  const insetX = outline.width * .15, insetY = outline.height * .12;
  return { x: Math.round(outline.x + insetX), y: Math.round(outline.y + insetY), width: Math.round(outline.width - 2 * insetX), height: Math.round(outline.height - 2 * insetY) };
}

function difference(a: Float32Array, b: Float32Array, x0: number, y0: number, width: number, height: number) {
  let total = 0;
  for (let y = y0; y < y0 + height; y++) for (let x = x0; x < x0 + width; x++) total += Math.abs(a[y * PROBE + x] - b[y * PROBE + x]);
  return total / (width * height);
}

// Correlation (-1 to 1) of the two pictures' light and dark patterns inside `area`.
function similarity(a: Float32Array, b: Float32Array, area: Area) {
  let sumA = 0, sumB = 0, count = 0;
  for (let y = area.y; y < area.y + area.height; y++) for (let x = area.x; x < area.x + area.width; x++) { sumA += a[y * PROBE + x]; sumB += b[y * PROBE + x]; count++; }
  const meanA = sumA / count, meanB = sumB / count;
  let cross = 0, varA = 0, varB = 0;
  for (let y = area.y; y < area.y + area.height; y++) for (let x = area.x; x < area.x + area.width; x++) {
    const da = a[y * PROBE + x] - meanA, db = b[y * PROBE + x] - meanB;
    cross += da * db; varA += da * da; varB += db * db;
  }
  return varA && varB ? cross / Math.sqrt(varA * varB) : 1;
}

function stats(light: Float32Array, area: Area) {
  let sum = 0, detail = 0, count = 0;
  for (let y = area.y; y < area.y + area.height - 1; y++) for (let x = area.x; x < area.x + area.width - 1; x++) {
    const here = light[y * PROBE + x];
    sum += here; detail += Math.abs(light[y * PROBE + x + 1] - here) + Math.abs(light[(y + 1) * PROBE + x] - here); count++;
  }
  return { mean: sum / count, detail: detail / count };
}

// A card stands out from the table beside the outline: it is brighter or
// darker, or it has much more detail (art and text) than the surface.
export function cardPresent(light: Float32Array) {
  const outline = cardOutline({ x: 0, y: 0, width: PROBE, height: PROBE });
  const inner = stats(light, innerArea());
  const strip = Math.max(3, Math.floor(outline.x) - 2);
  const left = stats(light, { x: 0, y: 0, width: strip, height: PROBE }), right = stats(light, { x: PROBE - strip, y: 0, width: strip, height: PROBE });
  const surface = { mean: (left.mean + right.mean) / 2, detail: (left.detail + right.detail) / 2 };
  return Math.abs(inner.mean - surface.mean) > 20 || inner.detail > surface.detail * 1.8 + 3;
}
