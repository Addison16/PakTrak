import type { StoreLinks } from "./storeLinks";
import { checkConnection, connection, enqueue, markReachable, markSavedCopy, offlineReadable, queuedActions, savedOrDerived, saveResponse } from "./offline";
import { randomId } from "./randomId";
export type PriceSource = "tcgplayer" | "cardkingdom" | "manapool";
export type Session = { multiple_scan_games?: boolean; collection_games?: Game[]; store_links?: StoreLinks; trade_offers_waiting?: number; scans_paused?: boolean; suspended?: boolean; scan_card_limit_override?: number | null; account_version?: number; membership_welcome?: boolean; approved_at?: string | null; tour_dismissed: boolean; preferred_price_source: PriceSource | null; owner_id: string; display_name: string; csrf_token: string; role: "admin" | "member" | "guest"; scan_cards_used: number; scan_card_limit: number | null; scan_cards_remaining: number | null };
export type Location = { id: string; name: string; kind: "binder" | "box" | "other"; notes: string; version: number; copies: number };
export type Lot = { binder_page?: number | null; binder_pocket?: number | null; id: string; printing: Printing; quantity: number; finish: string; condition: string; binder: string; binder_id: string; binder_kind: string; notes: string; version: number; purchase_price?: string | null; purchase_currency?: string; market_price?: string | null; labels?: string[]; for_trade?: boolean };
export type PricingIssues = { unknown_finish: number; custom_value: number; missing_price: number };
export type CollectionCard = { printing: Printing; quantity: number; location_count: number; locations: { id: string; name: string; kind: string; quantity: number }[]; value: string | null; priced_copies: number; price_min: string | null; price_max: string | null; pricing_issues?: PricingIssues; finish_counts?: Partial<Record<"nonfoil" | "foil" | "etched" | "unknown", number>> };
export type Game = "mtg" | "pokemon" | "yugioh";
export type Printing = { game?: Game; variant?: string; set_symbol?: string; product_id?: number; id: string; name: string; display_name?: string; set_code: string; collector_number: string; language: string; finishes: string[]; set_name?: string; type_line?: string; mana_cost?: string; cmc?: number | null; produced_mana?: string[]; foil_type?: string; rarity?: string; colors?: string[]; image_url?: string | null };
export type Finish = "nonfoil" | "foil" | "etched";
// Named foil treatments from the card data. Each belongs to its own printing, whose foils are always that kind.
export const foilTypes: Record<string, string> = {
  regular: "Regular foil", etched: "Etched foil", surge: "Surge foil", galaxy: "Galaxy foil", fracture: "Fracture foil", singularity: "Singularity foil", cosmic: "Cosmic foil", textured: "Textured foil", gilded: "Gilded foil", confetti: "Confetti foil", halo: "Halo foil", neon_ink: "Neon ink foil", oil_slick: "Oil slick foil", step_and_compleat: "Step-and-compleat foil", double_rainbow: "Double rainbow foil", raised: "Raised foil", ripple: "Ripple foil", silver: "Silver foil", invisible_ink: "Invisible ink foil", dragonscale: "Dragonscale foil", chocobo_track: "Chocobo track foil", mana: "Mana foil", rainbow: "Rainbow foil", first_place: "First place foil", dazzle: "Dazzle foil", facet: "Facet foil", embossed: "Embossed foil", silver_scroll: "Silver scroll foil", gleaming_gold: "Gleaming gold foil",
};
/** "Galaxy foil" rather than "Foil" when the printing's foils have a named treatment. */
export function foilName(printing: Pick<Printing, "foil_type">, fallback = "Foil") {
  return (printing.foil_type && foilTypes[printing.foil_type]) || fallback;
}
export type WantedFinish = Finish | "any";
export type WishlistItem = { id: string; printing: Printing; finish: WantedFinish; quantity: number; notes?: string; price_finish: Finish | null; unit_amount: string | null; target_price?: string | null; at_target?: boolean; owned: number };
export type Wishlist = { provider: PriceSource; items: WishlistItem[]; copies: number; priced_copies: number; amount: string | null; at_target?: number };
export type OfferCard = { printing: Printing; finish: Finish; quantity: number; unit_amount: string | null };
export type TradeOffer = { id: string; direction: "incoming" | "outgoing"; friend: { id: string | null; name: string }; state: "pending" | "accepted" | "declined" | "cancelled"; message: string; created_at: string; responded_at: string | null; applied: boolean; attention: null | "respond" | "apply" | "declined" | "cancelled"; give: OfferCard[]; get: OfferCard[]; give_amount: string | null; get_amount: string | null; give_unpriced: number; get_unpriced: number; provider: PriceSource };
// server is the address of the friend's own PakTrak when it isn't this one.
export type Friend = { id: string; user_id: string; name: string; since: string | null; shares_collection: boolean; shares_wishlist: boolean; server?: string | null };
export type HistoryPoint = { day: string; amount: string };
export type HistoryChange = { amount: string; percent: number | null; since: string } | null;
export type WorkProgress = { phase: string; done: number; total: number | null; unit: string; eta_seconds: number | null; measured_at: string };
export type DataFeed = { enabled?: boolean; name: string; state: string; progress: Partial<WorkProgress>; updated_at?: string; source_time?: string; next_at?: string; records?: number; error?: string; stale: boolean };
export const providers: Record<string, string> = { tcgplayer: "TCGplayer", cardkingdom: "Card Kingdom", manapool: "ManaPool" };
export const isPriceSource = (value: unknown): value is PriceSource => typeof value === "string" && Object.hasOwn(providers, value);
export const money = (value: string | number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value));

/** Labels typed as "Signed, Cube": trimmed, one of each, at most eight of 32 characters. */
export function labelInput(value: string) {
  const seen = new Set<string>();
  return value.split(",").map((label) => label.trim().slice(0, 32)).filter((label) => label && !seen.has(label.toLowerCase()) && seen.add(label.toLowerCase())).slice(0, 8);
}

/** A typed price such as "3.50" as the server expects it; "" when empty, null when it isn't a price. */
export function priceInput(value: string) {
  const text = value.trim().replace("$", "").replace(",", ".");
  if (!text) return "";
  return /^[0-9]{1,7}([.][0-9]{1,2})?$/.test(text) ? Number(text).toFixed(2) : null;
}

export class ApiError extends Error {
  detail: Record<string, string>;
  status?: number;
  requestId?: string;
  code?: string;
  action: string;
  userMessage: string;
  occurredAt: string;
  constructor(message: string, detail: Record<string, string> = {}, status?: number, info: { requestId?: string; code?: string; action?: string } = {}) {
    const readable = info.action ? `${info.action}: ${message}` : message;
    super(readable + (info.requestId ? ` Reference: ${info.requestId}.` : ""));
    this.name = "ApiError"; this.detail = detail; this.status = status; this.requestId = info.requestId;
    this.code = info.code; this.action = info.action || "Request"; this.userMessage = readable; this.occurredAt = new Date().toISOString();
  }
}

type RequestOptions = RequestInit & { action?: string; quiet?: boolean; fresh?: boolean; /** Called when the answer is a saved copy instead of the server's own. */ onSavedCopy?: () => void };
export function requestAction(path: string, method = "GET") {
  const endpoint = path.split("?")[0];
  if (endpoint === "/api/auth/session") return "Refresh sign-in";
  if (endpoint === "/api/auth/logout") return "Sign out";
  if (endpoint.endsWith("/reset-password")) return "Reset user password";
  if (endpoint.startsWith("/api/auth/")) return method === "GET" ? "Load account details" : "Save account changes";
  if (endpoint.startsWith("/api/v1/diagnostics/")) return "Load error logs";
  if (endpoint.endsWith("/finishes")) return "Save card finishes";
  if (endpoint.endsWith("/approve")) return "Import scanned cards";
  if (endpoint.endsWith("/finalize")) return "Start photo processing";
  if (endpoint.endsWith("/upload")) return "Upload photo";
  if (endpoint.endsWith("/identify")) return "Recheck photo";
  if (endpoint.startsWith("/api/v1/scans")) return method === "GET" ? endpoint === "/api/v1/scans" ? "Refresh batches" : "Refresh batch" : method === "DELETE" ? "Delete batch" : "Save photo batch";
  if (endpoint.startsWith("/api/v1/decks")) return endpoint.endsWith("/legality") ? "Check deck legality" : endpoint.endsWith("/import-preview") ? "Preview deck list" : endpoint.endsWith("/restore") ? "Restore decks" : method === "GET" ? "Load decks" : "Save deck";
  if (endpoint.startsWith("/api/v1/catalog")) return "Find cards";
  if (endpoint.startsWith("/api/v1/wishlist")) return method === "GET" ? "Load wishlist" : "Save wishlist";
  if (endpoint.startsWith("/api/v1/friends")) return method === "GET" ? "Load friends" : "Save friend settings";
  if (endpoint.startsWith("/api/v1/trade-offers")) return method === "GET" ? "Load trade offers" : "Save trade offer";
  if (endpoint.startsWith("/api/v1/collection/sets")) return "Load set completion";
  if (endpoint.endsWith("-history")) return "Load price history";
  if (endpoint.startsWith("/api/v1/collection")) return method === "GET" ? "Load collection" : "Save collection changes";
  if (endpoint.startsWith("/api/v1/imports")) return "Import collection";
  if (endpoint.startsWith("/api/v1/exports")) return "Export collection";
  if (endpoint.startsWith("/api/v1/binders")) return method === "GET" ? "Load storage locations" : "Save storage location";
  return method === "GET" ? "Load app data" : "Save changes";
}

function reportError(error: ApiError, quiet?: boolean) {
  if (!quiet) console.warn("PakTrak request error", { action: error.action, status: error.status, code: error.code, request_id: error.requestId, time: error.occurredAt });
  return error;
}

function fieldMessage(details: { loc?: (string | number)[]; msg?: string }[]) {
  return details.filter((item) => item && typeof item === "object").slice(0, 4).map((item) => {
    const field = (Array.isArray(item.loc) ? item.loc : []).filter((part) => (typeof part === "string" || typeof part === "number") && !["body", "query", "path", "header"].includes(String(part))).map((part) => typeof part === "number" ? String(part + 1) : part.replaceAll("_", " ")).join(" · ");
    return `${field ? field[0].toUpperCase() + field.slice(1) + ": " : ""}${typeof item.msg === "string" ? item.msg : "Check this value."}`;
  }).join(" ") || "Some request fields were invalid. Review your entries and try again.";
}

// Answers that mean PakTrak's server itself can't be reached, for example
// while the container restarts after an update: nginx with no API behind it
// (502, 504), or Cloudflare with no server behind it (502, 503, 504, 520-527,
// 530). The API's own 503s are JSON with an X-Request-ID and show as errors instead.
export function serverUnreachable(response: Response) {
  const status = response.status;
  if (status === 503) return !response.headers.has("X-Request-ID") && !response.headers.get("Content-Type")?.includes("json");
  return status === 502 || status === 504 || status >= 520 && status <= 527 || status === 530;
}
const unreachableMessage = "PakTrak’s server isn’t answering right now. It may be restarting; try again in a minute.";
const savedCopyWait = 8000;

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { quiet, fresh, onSavedCopy, action = requestAction(path, options.method), ...init } = options;
  // Reads a screen opted into keep a copy on this device and fall back to it
  // when the server can't be reached (see offline.ts).
  const cacheable = !fresh && (init.method || "GET").toUpperCase() === "GET" && offlineReadable(path);
  let lookup: Promise<{ data: T } | undefined> | undefined;
  const saved = cacheable ? () => lookup ||= savedOrDerived<T>(path) : undefined;
  if (saved && !connection().reachable) {
    const copy = await saved();
    if (copy) { markSavedCopy(); onSavedCopy?.(); void checkConnection(false); return copy.data; }
  }
  let response: Response;
  try {
    const pending = fetch(path, { ...init, credentials: "same-origin" });
    // A server that has gone quiet (for example a home server seen from mobile
    // data) can take a minute to fail; show the saved copy sooner.
    response = await withSavedCopyTimeout(pending, saved);
  }
  catch (e) {
    if (init.signal?.aborted || (e as Error).name === "AbortError") throw e;
    if (e instanceof SavedCopy) { markReachable(false, true); onSavedCopy?.(); return e.data as T; }
    markReachable(false);
    const copy = await saved?.();
    if (copy) { markReachable(false, true); onSavedCopy?.(); return copy.data; }
    throw reportError(new ApiError(cacheable ? "You’re offline, and this hasn’t been saved on this device yet. Open it once while connected to keep a copy for offline use."
      : navigator.onLine ? "The server could not be reached. Check your connection and try again." : "You’re offline. Reconnect and try again.", {}, undefined, { action, code: "network_error" }), quiet);
  }
  const rawId = response.headers.get("X-Request-ID");
  const requestId = rawId && /^[a-f0-9-]{36}$/i.test(rawId) ? rawId : undefined;
  if (serverUnreachable(response)) {
    markReachable(false);
    const copy = await saved?.();
    if (copy) { markReachable(false, true); onSavedCopy?.(); return copy.data; }
    throw reportError(new ApiError(cacheable ? "PakTrak’s server isn’t answering, and this hasn’t been saved on this device yet. Open it once while connected to keep a copy for offline use." : unreachableMessage,
      {}, response.status, { action, code: "server_unreachable" }), quiet);
  }
  markReachable(true);
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const data = payload && typeof payload === "object" ? payload : {};
    const fallback = response.status >= 500 ? "The server is temporarily unavailable. Try again shortly."
      : response.status === 429 ? "Too many requests or an account limit was reached. Wait a moment and try again."
      : response.status === 404 ? "This item is no longer available. Refresh the list and try again."
      : response.status === 403 ? "This action could not be verified or is not allowed for this account."
      : response.status === 422 ? "Some request fields were invalid. Review your entries and try again."
      : `The server returned error ${response.status}. Try the action again.`;
    const detail = typeof data.detail === "string" ? data.detail : Array.isArray(data.detail) ? fieldMessage(data.detail) : typeof data.detail?.message === "string" ? data.detail.message : fallback;
    throw reportError(new ApiError(response.status === 401 ? "Your session ended. Sign in again to see your saved work." : detail, data.detail && typeof data.detail === "object" && !Array.isArray(data.detail) ? data.detail : {}, response.status, { action, requestId, code: typeof data.error_code === "string" ? data.error_code : undefined }), quiet);
  }
  try {
    const data = await response.json();
    if (cacheable) void saveResponse(path, data);
    return data;
  }
  catch (e) {
    if (init.signal?.aborted || (e as Error).name === "AbortError") throw e;
    throw reportError(new ApiError("The server returned an unreadable response. Try the action again.", {}, response.status, { action, requestId, code: "invalid_response" }), quiet);
  }
}

class SavedCopy { data: unknown; constructor(data: unknown) { this.data = data; } }
// Resolves with the response, or rejects with the saved copy once the server
// has been silent for a while. The request keeps going and still marks the
// server reachable if it answers later.
function withSavedCopyTimeout(pending: Promise<Response>, saved?: () => Promise<{ data: unknown } | undefined>) {
  if (!saved) return pending;
  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => void saved().then((copy) => {
      if (settled || !copy) return;
      settled = true; reject(new SavedCopy(copy.data));
    }), savedCopyWait);
    pending.then((value) => { window.clearTimeout(timer); if (!settled) { settled = true; resolve(value); } else if (!serverUnreachable(value)) markReachable(true); },
      (error) => { window.clearTimeout(timer); if (!settled) { settled = true; reject(error); } });
  });
}

export type Queued = { queued: true; id: string };
export const isQueued = (value: unknown): value is Queued => !!value && typeof value === "object" && (value as Queued).queued === true;
export const queuedNotice = "Saved on this device. It will be sent when PakTrak is reachable again; see Queued actions in the menu.";
/**
 * Sends an edit, or keeps it in the offline queue when the server can't be
 * reached. Only use it for edits that are safe to replay later in order: the
 * queue keeps the Idempotency-Key, adds a fresh CSRF token when it sends, and
 * for edits sharing a resource updates expected_version from each response.
 */
export async function send<T>(session: Session, path: string, init: RequestInit & { action?: string }, offline: { label: string; detail?: string; resource?: string; preview?: unknown }): Promise<T | Queued> {
  const queue = async () => {
    const headers = new Headers(init.headers);
    const action = await enqueue({ ...offline, path, method: (init.method || "POST").toUpperCase(), body: typeof init.body === "string" ? init.body : undefined,
      contentType: headers.get("Content-Type") || undefined, idempotencyKey: headers.get("Idempotency-Key") || randomId() });
    window.dispatchEvent(new CustomEvent("paktrak:queued", { detail: { owner: session.owner_id } }));
    return { queued: true, id: action.id } as Queued;
  };
  // Later edits wait behind earlier queued ones so they reach the server in order.
  if (!connection().reachable || connection().waiting > 0 && (await queuedActions(session.owner_id)).some((item) => item.state !== "failed")) return queue();
  // A server that stopped answering can take a minute to fail. Queue instead; the
  // Idempotency-Key keeps a copy that did arrive from being applied twice.
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), sendWait);
  try { return await request<T>(path, { ...init, signal: controller.signal }); }
  catch (e) {
    if (controller.signal.aborted) { markReachable(false); return queue(); }
    if (e instanceof ApiError && (e.code === "network_error" || e.code === "server_unreachable")) return queue();
    throw e;
  }
  finally { window.clearTimeout(timer); }
}
const sendWait = 15000;

export function mutation(session: Session, data?: unknown, key: string = randomId()): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": session.csrf_token, "Idempotency-Key": key },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }) };
}

// A source change can outlive the Collection screen. Finish it before a remount
// reads the account, and serialize a later explicit choice behind that write.
const priceSourceSaves = new Map<string, Promise<{ preferred_price_source: PriceSource }>>();
export async function waitForPriceSourceSave(owner: string) {
  await priceSourceSaves.get(owner)?.catch(() => {});
}
export async function savePriceSource(session: Session, source: PriceSource, migration: boolean) {
  const previous = priceSourceSaves.get(session.owner_id);
  const pending = (async () => {
    await previous?.catch(() => {});
    return request<{ preferred_price_source: PriceSource }>("/api/auth/preferences", {
      ...mutation(session, { price_source: source, ...(migration ? { only_if_unset: true } : {}) }), method: "PATCH",
    });
  })();
  priceSourceSaves.set(session.owner_id, pending);
  try {
    const result = await pending;
    window.dispatchEvent(new CustomEvent("paktrak:price-source", { detail: { owner: session.owner_id } }));
    return result;
  }
  finally { if (priceSourceSaves.get(session.owner_id) === pending) priceSourceSaves.delete(session.owner_id); }
}
