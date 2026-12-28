import { drawSharpest, photoFile, type Area } from "./camera";

// Continuous scanning watches a card-shaped outline in the live view. When a
// new card settles there, it keeps the sharpest of a few frames of the area
// around the outline and lays it on a sheet as one tile. A full (or finished)
// sheet is one ordinary photo upload marked "card-sheet-v1", so each sheet
// becomes one batch with the usual matching and review. The server crops each
// filled tile to this same outline (detect_sheet_regions in detection.py), so these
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
  undo(preview: HTMLCanvasElement | null) {
    if (!this.count) return;
    const tile = (index: number) => ({
      x: GAP + (index % SHEET_COLUMNS) * (TILE_WIDTH + GAP),
      y: GAP + Math.floor(index / SHEET_COLUMNS) * (TILE_HEIGHT + GAP),
      width: TILE_WIDTH, height: TILE_HEIGHT,
    });
    const last = tile(--this.count);
    this.context.fillStyle = SHEET_BACKGROUND;
    this.context.fillRect(last.x, last.y, last.width, last.height);
    if (preview && this.count) this.preview(tile(this.count - 1), preview);
    else if (preview) preview.getContext("2d")?.clearRect(0, 0, preview.width, preview.height);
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

// A small grey copy of the kept area, used to tell a card from an empty
// table, a still card from a moving hand, and a new card from the one already
// captured.
const PROBE = 96;
export type Look = { present: boolean; still: boolean; waiting: boolean };

// Wait between captures, in milliseconds, so the same card is never taken twice in a row.
export const CAPTURE_GAPS = [500, 1000, 2000, 3000];
export const DEFAULT_CAPTURE_GAP = 1000;

export class Watcher {
  private canvas = document.createElement("canvas");
  private context: CanvasRenderingContext2D | null;
  private previous: Float32Array | null = null;
  private captured: Float32Array | null = null;
  private steady = 0;
  private absent = 0;
  private capturedAt = -Infinity;
  // Set once the outline has stayed empty for a moment since the last capture.
  private armed = true;
  constructor(public gap = DEFAULT_CAPTURE_GAP, private now: () => number = () => performance.now()) {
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
    const motion = this.previous ? difference(light, this.previous, { x: 0, y: 0, width: PROBE, height: PROBE }) : 255;
    this.previous = light;
    // A single missed look (a glare, a finger) doesn't count as emptying the outline.
    this.absent = present ? 0 : this.absent + 1;
    if (this.absent >= EMPTY) this.armed = true;
    this.steady = present && motion < STILL ? this.steady + 1 : 0;
    const settled = present && this.steady >= SETTLE;
    // Swapped straight to another card: only a settled card that clearly
    // differs from the last capture counts, even if it shifted a little. This
    // is checked on every look rather than remembered, so a card shown only
    // during the wait doesn't let the previous card back in afterwards.
    const fresh = this.armed || (settled && !!this.captured && isNewCard(light, this.captured));
    const capture = fresh && settled && this.now() - this.capturedAt >= this.gap;
    return { look: { present, still: this.steady > 0, waiting: !fresh }, capture };
  }
  // Remembers what was captured so the same card isn't taken again.
  remember(video: HTMLVideoElement) {
    const light = this.read(video);
    if (light) this.captured = light;
    this.armed = false; this.steady = 0; this.absent = 0; this.capturedAt = this.now();
  }
  release() { this.canvas.width = 0; this.canvas.height = 0; }
}

// Mean brightness change per pixel (0–255) that still counts as holding still,
// how many looks in a row must be still before capturing, and how many looks
// in a row the outline must be empty before the next card may be captured.
const STILL = 6, SETTLE = 3, EMPTY = 3;
// A different card is there when the art inside the outline changed a lot
// against the last capture and its pattern no longer lines up with it at any
// small shift (the same card nudged a little still lines up).
const NEW_CARD = 18, SAME_CARD = .8, SHIFT = 3;

function outlineIn(size: number) { return cardOutline({ x: 0, y: 0, width: size, height: size }); }

// Where a card's art sits inside the outline: different cards share their
// frame and text box layout, so compare the art to tell them apart.
function artArea(): Area {
  const outline = outlineIn(PROBE);
  return { x: Math.round(outline.x + outline.width * .12), y: Math.round(outline.y + outline.height * .13), width: Math.round(outline.width * .76), height: Math.round(outline.height * .38) };
}

function difference(a: Float32Array, b: Float32Array, area: Area, dx = 0, dy = 0) {
  let total = 0;
  for (let y = area.y; y < area.y + area.height; y++) for (let x = area.x; x < area.x + area.width; x++) total += Math.abs(a[y * PROBE + x] - b[(y + dy) * PROBE + x + dx]);
  return total / (area.width * area.height);
}

// Correlation (-1 to 1) of the two pictures' light and dark patterns inside `area`.
function similarity(a: Float32Array, b: Float32Array, area: Area, dx = 0, dy = 0) {
  let sumA = 0, sumB = 0, count = 0;
  for (let y = area.y; y < area.y + area.height; y++) for (let x = area.x; x < area.x + area.width; x++) { sumA += a[y * PROBE + x]; sumB += b[(y + dy) * PROBE + x + dx]; count++; }
  const meanA = sumA / count, meanB = sumB / count;
  let cross = 0, varA = 0, varB = 0;
  for (let y = area.y; y < area.y + area.height; y++) for (let x = area.x; x < area.x + area.width; x++) {
    const da = a[y * PROBE + x] - meanA, db = b[(y + dy) * PROBE + x + dx] - meanB;
    cross += da * db; varA += da * da; varB += db * db;
  }
  return varA && varB ? cross / Math.sqrt(varA * varB) : 1;
}

function isNewCard(light: Float32Array, captured: Float32Array) {
  const art = artArea();
  for (let dy = -SHIFT; dy <= SHIFT; dy++) for (let dx = -SHIFT; dx <= SHIFT; dx++) {
    if (difference(light, captured, art, dx, dy) <= NEW_CARD || similarity(light, captured, art, dx, dy) >= SAME_CARD) return false;
  }
  return true;
}

// How much of one side of the outline has a straight edge near it: the
// card's border against the table, or its coloured frame inside a black
// border on a dark table. Looks a little outside and inside the outline, since
// a card is rarely placed exactly on it, and allows a slight tilt.
function edgeCover(light: Float32Array, size: number, vertical: boolean, at: number, from: number, to: number, before: number, after: number) {
  const pixel = (along: number, across: number) => vertical ? light[along * size + across] : light[across * size + along];
  const first = Math.max(2, Math.round(at - before)), last = Math.min(size - 3, Math.round(at + after));
  const start = Math.round(from), end = Math.round(to);
  let best = 0;
  for (let line = first; line <= last; line++) {
    let hits = 0;
    for (let along = start; along < end; along++) {
      let strongest = 0;
      for (let across = line - 1; across <= line + 1; across++) strongest = Math.max(strongest, Math.abs(pixel(along, across + 1) - pixel(along, across - 1)));
      if (strongest > EDGE) hits++;
    }
    best = Math.max(best, hits / (end - start));
  }
  return best;
}
// Brightness step across an edge (0–255) that counts, and how much of a side
// must show one.
const EDGE = 22, COVER = .6;

// A card is in the outline when at least three of its four sides show a long
// straight edge where the outline expects one. An empty table, a playmat, a
// hand or a shadow doesn't line up that way.
export function cardPresent(light: Float32Array, size = PROBE) {
  const outline = outlineIn(size);
  const left = outline.x, right = outline.x + outline.width, top = outline.y, bottom = outline.y + outline.height;
  const rows = [top + outline.height * .12, bottom - outline.height * .12] as const, columns = [left + outline.width * .12, right - outline.width * .12] as const;
  const w = outline.width, h = outline.height;
  const sides = [
    edgeCover(light, size, true, left, ...rows, w * .12, w * .16),
    edgeCover(light, size, true, right, ...rows, w * .16, w * .12),
    edgeCover(light, size, false, top, ...columns, h * .1, h * .12),
    edgeCover(light, size, false, bottom, ...columns, h * .12, h * .1),
  ];
  return sides.filter((cover) => cover >= COVER).length >= 3;
}
