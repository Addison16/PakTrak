import { request, type CollectionCard, type Lot, type Session } from "./api";
import type { Deck, DeckSummary } from "./deckTypes";
import { addOfflineFallback, connection, replaceSnapshot, savedResponses } from "./offline";
import { imageLimit, offlineImagesReady } from "./serviceWorker";

// Saves the whole collection and every deck so they open offline. The URLs
// match what the Collection and Decks screens ask for, so their saved copies
// are found later. Runs on its own about once a day; the Queued actions page
// can also run it with card pictures.
const dailyKey = (owner: string) => "paktrak:offline-saved:" + owner;

export async function saveForOffline(session: Session, options: { images: boolean; progress?: (message: string) => void }) {
  const progress = options.progress || (() => {});
  const provider = session.preferred_price_source || "tcgplayer";
  const images = new Set<string>();
  const pages = new Map<string, unknown>();
  async function download<T>(path: string): Promise<T> {
    if (connection().owner !== session.owner_id) throw new Error("Account changed while saving.");
    const data = await request<T>(path, { quiet: true, fresh: true });
    pages.set(path, data);
    return data;
  }
  const incomplete = () => new Error("Your collection changed or a page was missed. The previous download is unchanged. Please retry.");
  const quantities = new Map<string, number>();
  let expectedCards: number | undefined;
  let offset: number | null = 0, cards = 0;
  while (offset !== null) {
    const result: { items: CollectionCard[]; cards: number; next_offset: number | null } = await download("/api/v1/collection/cards?" + new URLSearchParams({ offset: String(offset), provider, sort: "name" }));
    cards += result.items.length;
    expectedCards ??= result.cards;
    if (result.cards !== expectedCards || (result.next_offset !== null && result.next_offset <= offset)) throw incomplete();
    for (const item of result.items) {
      if (quantities.has(item.printing.id)) throw incomplete();
      quantities.set(item.printing.id, item.quantity);
      if (item.printing.image_url) images.add(item.printing.image_url);
    }
    offset = result.next_offset;
    progress(`Saving your collection… ${cards.toLocaleString()} cards so far`);
  }
  if (cards !== expectedCards) throw incomplete();
  // Every copy, so Manage copies opens for any card (see the fallback below).
  for (let lotOffset: number | null = 0; lotOffset !== null;) {
    const result: { items: Lot[]; next_offset: number | null } = await download("/api/v1/collection?offset=" + lotOffset);
    if (result.next_offset !== null && result.next_offset <= lotOffset) throw incomplete();
    for (const lot of result.items) {
      const remaining = (quantities.get(lot.printing.id) ?? 0) - lot.quantity;
      if (remaining < 0) throw incomplete();
      if (remaining) quantities.set(lot.printing.id, remaining);
      else quantities.delete(lot.printing.id);
    }
    lotOffset = result.next_offset;
  }
  if (quantities.size) throw incomplete();
  await Promise.all([download("/api/v1/binders"), download("/api/v1/collection/filters"), download("/api/v1/scans?offset=0")]);
  let deckOffset: number | null = 0, decks = 0;
  while (deckOffset !== null) {
    const list: { items: DeckSummary[]; next_offset: number | null } = await download("/api/v1/decks?offset=" + deckOffset);
    if (list.next_offset !== null && list.next_offset <= deckOffset) throw incomplete();
    for (const summary of list.items) {
      const deck = await download<Deck>("/api/v1/decks/" + summary.id); decks++;
      for (const card of deck.cards) if (card.printing.image_url) images.add(card.printing.image_url);
      progress(`Saving your decks… ${decks.toLocaleString()} so far`);
    }
    deckOffset = list.next_offset;
  }
  await replaceSnapshot(session.owner_id, pages);
  pages.clear();
  let pictures = 0;
  const wanted = options.images && offlineImagesReady() ? [...images].slice(0, imageLimit) : [];
  for (let i = 0; i < wanted.length; i += 6) {
    await Promise.all(wanted.slice(i, i + 6).map((url) => fetch(url, { credentials: "same-origin" }).then((response) => { if (response.ok) pictures++; }).catch(() => {})));
    progress(`Saving card pictures… ${Math.min(i + 6, wanted.length).toLocaleString()} of ${wanted.length.toLocaleString()}`);
  }
  try { localStorage.setItem(dailyKey(session.owner_id), String(Date.now())); } catch { /* Runs again next time. */ }
  return `Saved ${cards.toLocaleString()} ${cards === 1 ? "card" : "cards"} and ${decks.toLocaleString()} ${decks === 1 ? "deck" : "decks"}` +
    (wanted.length ? ` with ${pictures.toLocaleString()} card pictures${images.size > imageLimit ? ` (the first ${imageLimit.toLocaleString()}; the rest show when you’re connected)` : ""}.` : ".");
}

let automatic = false;
/** Keeps the saved copies fresh without anyone asking, at most once a day. */
export function saveDaily(session: Session) {
  let last = 0;
  try { last = Number(localStorage.getItem(dailyKey(session.owner_id))) || 0; } catch { return; }
  if (automatic || Date.now() - last < 24 * 60 * 60 * 1000 || !connection().reachable) return;
  automatic = true;
  void saveForOffline(session, { images: false }).catch(() => {}).finally(() => { automatic = false; });
}

// One card's copies, from the saved pages of every copy.
addOfflineFallback(/^\/api\/v1\/collection$/, async (path) => {
  const params = new URLSearchParams(path.split("?")[1] || "");
  const printing = params.get("printing_id");
  if (!printing || params.get("q") || Number(params.get("offset") || 0) > 0) return;
  const pages = await savedResponses<{ items: Lot[]; next_offset: number | null }>("/api/v1/collection?offset=");
  if (!pages.length) return;
  const binder = params.get("binder_id");
  const seen = new Set<string>();
  const items = pages.flatMap((page) => page.data.items).filter((lot) => lot.printing.id === printing && (!binder || lot.binder_id === binder) && !seen.has(lot.id) && seen.add(lot.id));
  return { copies: items.reduce((sum, lot) => sum + lot.quantity, 0), items, next_offset: null };
});
