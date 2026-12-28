import FoilTilt from "./FoilTilt";
import ErrorNotice from "./ErrorNotice";
import usePriceSource from "./usePriceSource";
import useBackgroundError from "./useBackgroundError";
import { useEffect, useRef, useState } from "react";
import { linkedCollectionQuery, navigation, restoreScroll, useRoute } from "./navigation";
import ValueChart, { changeText } from "./ValueChart";
import "./social.css";
import { ApiError, isPriceSource, money, mutation, providers, request, type Game, foilName, foilTypes, type HistoryChange, type HistoryPoint, type CollectionCard, type DataFeed, type Location, type PricingIssues, type Session } from "./api";
import CardDetail, { CardArt } from "./CardDetail";
import { captureCardFlight, preloadCardBack, type CardFlightOrigin } from "./CardArrival";
import { gameNames } from "./CardGames";
import DataUpdates from "./DataUpdates";
import Locations from "./Locations";
import { Icon } from "./Icon";
import BulkCollection from "./BulkCollection";
import AddCard from "./AddCard";
import CollectionBreakdown from "./CollectionBreakdown";
import CountUp from "./CountUp";
import "./collection-qol.css";
import "./card-foil.css";
import { usePullRefresh } from "./pullRefresh";
import { CardSkeletons, LoadingNote } from "./Loading";
import { randomId } from "./randomId";
import { connection } from "./offline";

type Result = { revision?: string; copies: number; cards: number; items: CollectionCard[]; next_offset: number | null; valuation: { provider: string; amount: string | null; priced_copies: number; unpriced_copies: number; pricing_issues?: PricingIssues; feed: DataFeed | null } };
const collections = [["", "All games"], ["mtg", "Magic"], ["pokemon", gameNames.pokemon], ["yugioh", gameNames.yugioh]] as const;
const colors = [["", "All"], ["W", "White"], ["U", "Blue"], ["B", "Black"], ["R", "Red"], ["G", "Green"], ["M", "Multi"], ["C", "Colorless"]];
const sortNames: Record<string, string> = { name: "Name", price_asc: "Price: Low to high", price_desc: "Price: High to low", quantity: "Most copies", newest: "Recently added", mana: "Mana value", shuffle: "Shuffled" };
const initial = { game: "", binder: "", color: "", rarity: "", card_type: "", set_code: "", finish: "", foil_type: "", label: "", for_trade: "", min_price: "", max_price: "" };
type View = { query: string; filters: typeof initial; sort: string; seed: string; view: string };
type SavedView = { name: string; value: string };
function readSetting<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch { return fallback; }
}
function remember(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function decodeView(value: string | undefined): View {
  const params = new URLSearchParams(typeof value === "string" ? value.slice(0, 2400) : "");
  const filters = { ...initial };
  for (const key of Object.keys(filters) as (keyof typeof initial)[]) filters[key] = (params.get(key) || "").slice(0, 255);
  if (!Object.hasOwn(gameNames, filters.game)) filters.game = "";
  if (!colors.some(([color]) => color === filters.color)) filters.color = "";
  if (!["", "nonfoil", "foil", "etched", "unknown"].includes(filters.finish)) filters.finish = "";
  filters.label = filters.label.slice(0, 32); if (filters.for_trade !== "true") filters.for_trade = "";
  if (filters.foil_type && filters.foil_type !== "any" && !Object.hasOwn(foilTypes, filters.foil_type)) filters.foil_type = "";
  for (const key of ["min_price", "max_price"] as const) if (filters[key] && (!Number.isFinite(Number(filters[key])) || Number(filters[key]) < 0)) filters[key] = "";
  // The API expects a binder UUID and a set code of at most 16 characters; a stale bookmark must not make every poll fail.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(filters.binder)) filters.binder = "";
  filters.set_code = filters.set_code.slice(0, 16);
  const sort = params.get("sort") || "name";
  return { query: (params.get("q") || "").slice(0, 255), filters, sort: ["name", "price_asc", "price_desc", "quantity", "newest", "mana", "shuffle"].includes(sort) ? sort : "name", seed: (params.get("seed") || "").slice(0, 80), view: params.get("view") === "list" ? "list" : "gallery" };
}
function encodeView(value: View) {
  return new URLSearchParams(Object.entries({ q: value.query, ...value.filters, sort: value.sort, seed: value.seed, view: value.view }).filter(([, entry]) => entry)).toString();
}

function ownedSheen(card: CollectionCard) {
  function count(finish: "foil" | "etched") {
    const value = card.finish_counts?.[finish];
    return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= card.quantity ? value : 0;
  }
  const foil = count("foil"), etched = count("etched");
  if (!foil && !etched) return undefined;
  const amount = foil + etched;
  const label = foil && etched ? "Foil finishes" : `${foil ? foilName(card.printing) : "Etched"}${amount < card.quantity ? ` · ×${amount.toLocaleString()}` : ""}`;
  const description = [foil && `${foil.toLocaleString()} ${foilName(card.printing).toLowerCase()} ${foil === 1 ? "copy" : "copies"}`, etched && `${etched.toLocaleString()} etched ${etched === 1 ? "copy" : "copies"}`].filter(Boolean).join(" and ");
  return { finish: foil ? "foil" : "etched", label, description };
}


export default function Gallery({ session }: { session: Session }) {
  return <AccountGallery key={session.owner_id} session={session} />;
}

function AccountGallery({ session }: { session: Session }) {
  const route = useRoute();
  useEffect(preloadCardBack, []);
  const active = route.page === "collection";
  const settingsKey = "paktrak.collection." + session.owner_id;
  const [start] = useState(() => {
    const value = decodeView(route.collectionQuery ?? readSetting<string>(settingsKey, ""));
    return route.collectionQuery !== undefined && route.collectionQuery === linkedCollectionQuery ? value : { ...value, query: "" };
  });
  const [data, setData] = useState<Result | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [gameRarities, setGameRarities] = useState<Record<string, string[]>>({});
  const [sets, setSets] = useState<{ code: string; name: string; game?: string }[]>([]);
  const [pinnedGames, setPinnedGames] = useState<Game[]>(session.collection_games || []);
  const [savingGame, setSavingGame] = useState<{ id: Game; enabled: boolean } | null>(null);
  const [gameError, setGameError] = useState("");
  useEffect(() => { setPinnedGames(session.collection_games || []); }, [session.collection_games]);
  const ownedGames = new Set(sets.map(set => set.game || "mtg"));
  const visibleGames = collections.filter(([id]) => !id || ownedGames.has(id) || pinnedGames.includes(id));
  const [ownedFoils, setOwnedFoils] = useState<string[]>([]);
  const [ownedLabels, setOwnedLabels] = useState<{ labels: string[]; trade: boolean }>({ labels: [], trade: false });
  const [query, setQuery] = useState(start.query); const [search, setSearch] = useState(start.query);
  const [filters, setFilters] = useState(start.filters);
  const currentGame = useRef(start.filters.game);
  const otherGame = filters.game === "pokemon" || filters.game === "yugioh";
  const searchHint = filters.game === "pokemon" ? "Name or #003/189"
    : filters.game === "yugioh" ? "Name or #LOB-027"
    : filters.game === "mtg" ? "Name or Plains #287" : "Name, text or number";
  const { provider: chosenSource, ready: sourceReady, saving: sourceSaving, preferenceError, retry, change: changeSource, retrySave } = usePriceSource(session);
  const provider = otherGame ? "tcgplayer" : chosenSource;
  const [minPrice, setMinPrice] = useState(start.filters.min_price); const [maxPrice, setMaxPrice] = useState(start.filters.max_price);
  const [priceError, setPriceError] = useState("");
  const [sort, setSort] = useState(start.sort); const [seed, setSeed] = useState(start.seed);
  const gridRef = useRef<HTMLUListElement>(null);
  const [columns, setColumns] = useState(() => {
    try { return localStorage.getItem("paktrak.columns") || ""; } catch { return ""; }
  });
  function resizeGrid(value: string) {
    setColumns(value);
    try { localStorage.setItem("paktrak.columns", value); } catch { /* This view only. */ }
  }
  const [offset, setOffset] = useState(0); const [view, setView] = useState(start.view);
  // "More cards" adds the next page below the cards already shown instead of replacing them.
  const [kept, setKept] = useState<CollectionCard[]>([]);
  // Offsets of the earlier pages still shown, so a refresh can refetch them too.
  const [keptOffsets, setKeptOffsets] = useState<number[]>([]);
  useEffect(() => { if (offset === 0) { setKept([]); setKeptOffsets([]); } }, [offset]);
  const [savedViews, setSavedViews] = useState<SavedView[]>(() => {
    const values = readSetting<unknown>(settingsKey + ".saved", []);
    return Array.isArray(values) ? values.filter((item): item is SavedView => item && typeof item.name === "string" && typeof item.value === "string" && item.value.length <= 2400).slice(0, 20) : [];
  });
  const [viewName, setViewName] = useState("");
  const [selectionMode, setSelectionMode] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [organizing, setOrganizing] = useState(false);
  const [addingCard, setAddingCard] = useState(false);
  const [selectedCard, setSelectedCard] = useState<CollectionCard | null>(null);
  const [cardFlight, setCardFlight] = useState<{ cardKey: string; origin: CardFlightOrigin } | null>(null);
  const [cardError, setCardError] = useState<Error | null>(null);
  const [cardRetry, setCardRetry] = useState(0);
  const encoded = encodeView({ query: search, filters, sort, seed, view });
  const lastEncoded = useRef(route.collectionQuery);
  const hydrating = useRef(false);
  const selected = active ? route.card : undefined;
  function setSelected(id: string | null, source?: HTMLElement) {
    const origin = id && source ? captureCardFlight(source, id) : null;
    setCardFlight(id && origin ? { cardKey: id, origin } : null);
    if (id) navigation.go({ ...navigation.route, page: "collection", card: id });
    else if (navigation.route.page === "collection" && navigation.route.card) navigation.close({ ...navigation.route, card: undefined });
  }
  const [notice, setNotice] = useState("");
  const backgroundError = useBackgroundError(); const [loading, setLoading] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [shownProvider, setShownProvider] = useState(provider);
  const priceFiltered = Boolean(filters.min_price || filters.max_price);
  const filterCount = Object.entries(filters).filter(([key, value]) => !["game", "min_price", "max_price"].includes(key) && value).length + Number(priceFiltered);
  function applyFilters(next: typeof initial) {
    if (next.game !== currentGame.current) {
      currentGame.current = next.game;
      setData(null); setLoading(true); setKept([]); setKeptOffsets([]);
      setSelection([]); setSelectionMode(false); setAddingCard(false); setNotice("");
    }
    setFilters(next); setOffset(0);
  }
  function loadView(value: string | undefined) {
    const next = decodeView(value);
    setQuery(next.query); setSearch(next.query); applyFilters(next.filters); setSort(next.sort); setSeed(next.seed); setView(next.view); setMinPrice(next.filters.min_price); setMaxPrice(next.filters.max_price); setPriceError("");
  }
  // The page stays mounted between visits; the search starts empty each time the person comes back from another screen.
  // Filters, sort and layout stay. Opening a card keeps the search, since that stays on this screen.
  const wasActive = useRef(active);
  const returning = useRef(false);
  useEffect(() => {
    if (wasActive.current && !active) { setQuery(""); setSearch(""); setOffset(0); returning.current = true; }
    wasActive.current = active;
  }, [active]);
  useEffect(() => {
    if (!active) return;
    const back = returning.current; returning.current = false;
    // Going Back into the collection reopens its history entry; drop the old search from it too.
    const incoming = back && route.collectionQuery !== undefined ? encodeView({ ...decodeView(route.collectionQuery), query: "" }) : route.collectionQuery;
    if (incoming === undefined || incoming === lastEncoded.current) return;
    lastEncoded.current = incoming;
    // A view equal to the current state changes nothing, so the clearing effect below would never run.
    if (encodeView(decodeView(incoming)) === encoded) return;
    hydrating.current = true; loadView(incoming);
  }, [route.collectionQuery, active]);
  useEffect(() => {
    if (!active) return;
    if (hydrating.current) { hydrating.current = false; return; }
    // The device copy reopens the collection after a reload, so it keeps the view without the search.
    remember(settingsKey, encodeView({ query: "", filters, sort, seed, view })); lastEncoded.current = encoded;
    navigation.go({ ...navigation.route, collectionQuery: encoded }, { replace: true });
  }, [encoded, active, settingsKey]);
  function saveView() {
    const name = viewName.trim(); if (!name) return;
    const next = [...savedViews.filter((item) => item.name !== name), { name, value: encoded }].slice(-20);
    setSavedViews(next); setViewName("");
    setNotice(remember(settingsKey + ".saved", next) ? "Collection view saved on this device. Its URL can also be bookmarked." : "Browser storage is unavailable. Bookmark this view’s URL to keep it.");
  }
  useEffect(() => { setSelection([]); }, [filters.binder]);
  useEffect(() => {
    setCardFlight((current) => current && current.cardKey !== selected ? null : current);
  }, [selected]);
  useEffect(() => {
    setSelectedCard(null); setCardError(null);
    if (!selected || !sourceReady) return;
    let cancelled = false;
    request<CollectionCard>(`/api/v1/collection/cards/${selected}?provider=${provider}`).then((value) => { if (!cancelled) setSelectedCard(value); }).catch((error: Error) => { if (!cancelled) setCardError(error); });
    return () => { cancelled = true; };
  }, [selected, provider, sourceReady, cardRetry]);

  useEffect(() => { setOffset(0); }, [provider]);
  useEffect(() => { const timer = setTimeout(() => { setSearch(query.trim()); setOffset(0); }, 300); return () => clearTimeout(timer); }, [query]);
  const metaLoaded = useRef(0);
  // The server's code for the collection as last shown, so checking back only reloads pages that changed.
  const revision = useRef("");
  const metaRevision = useRef("");
  // After an edit, locations and sets may have changed too.
  const refreshAll = () => { metaLoaded.current = 0; return refresh(); };
  usePullRefresh(active && sourceReady, refreshAll);
  async function refresh(isCurrent = () => true) {
    const params = new URLSearchParams({ q: search, offset: String(offset), provider, sort, seed, ...filters });
    if (!filters.game) params.delete("game");
    if (!filters.label) params.delete("label"); if (!filters.for_trade) params.delete("for_trade");
    params.delete("binder"); if (filters.binder) params.set("binder_id", filters.binder);
    if (!filters.min_price) params.delete("min_price"); if (!filters.max_price) params.delete("max_price");
    // Locations and the set list rarely change; refresh them with the cards about once a minute.
    const meta = Date.now() - metaLoaded.current > 60000;
    // After "More cards", the earlier pages are refetched too so kept cards do not go stale.
    const earlier = offset > 0 ? keptOffsets.filter((at) => at < offset) : [];
    let savedCopy = false; const watchSource = { onSavedCopy: () => { savedCopy = true; } };
    const page = (at: number) => { const query = new URLSearchParams(params); query.set("offset", String(at)); return request<Result>("/api/v1/collection/cards?" + query, watchSource); };
    const [pages, bins, options] = await Promise.all([
      Promise.all([...earlier, offset].map(page)), meta ? request<{ items: Location[] }>("/api/v1/binders", watchSource) : null, meta ? request<{ game_rarities?: Record<string, string[]>; sets: { code: string; name: string; game?: string }[]; foil_types?: string[]; labels?: string[]; for_trade?: boolean }>("/api/v1/collection/filters", watchSource) : null,
    ]);
    // An in-flight refresh after a manual add can finish after the user switches games.
    if (!isCurrent() || currentGame.current !== filters.game) return;
    if (bins && options) { metaLoaded.current = Date.now(); setLocations(bins.items); setSets(options.sets); setGameRarities(options.game_rarities || {}); setOwnedFoils((options.foil_types || []).filter((key) => Object.hasOwn(foilTypes, key))); setOwnedLabels({ labels: options.labels || [], trade: !!options.for_trade }); }
    const result = pages[pages.length - 1];
    if (earlier.length) setKept(pages.slice(0, -1).flatMap((item) => item.items));
    revision.current = pages.every((item) => item.revision === result.revision) ? result.revision || "" : "";
    // The cards changed but the locations and filter choices weren't due: load them on the next check.
    // A saved copy may be out of date, so nothing it answered counts as current either.
    if (savedCopy) { metaLoaded.current = 0; revision.current = ""; }
    else if (meta) metaRevision.current = revision.current;
    else if (metaRevision.current !== revision.current) { metaLoaded.current = 0; revision.current = ""; }
    setData(result); setShownProvider(provider); setLoading(false); backgroundError.recovered();
    requestAnimationFrame(restoreScroll);
    if (selected) {
      try {
        const detail = await request<CollectionCard>(`/api/v1/collection/cards/${selected}?provider=${provider}`);
        if (isCurrent() && navigation.route.card === selected) setSelectedCard(detail);
      } catch (error) {
        if (isCurrent() && navigation.route.card === selected) {
          if (error instanceof ApiError && error.status === 404) { setSelectedCard(null); navigation.close({ ...navigation.route, card: undefined }, true); }
          else setCardError(error as Error);
        }
      }
    }
  }
  useEffect(() => {
    if (!sourceReady || !active) return;
    let stopped = false; let busy = false; setLoading(true); revision.current = "";
    async function unchanged() {
      if (!revision.current || !connection().reachable) return false;
      try { return !!(await request<{ unchanged?: boolean }>("/api/v1/collection/cards?known=" + revision.current, { fresh: true, quiet: true })).unchanged; }
      catch { return false; /* The full reload below reports problems and falls back to saved copies. */ }
    }
    async function poll() {
      // Offline, requests answer from saved copies (see offline.ts).
      if (busy || document.hidden) return;
      busy = true;
      try { if (await unchanged()) { if (!stopped) backgroundError.recovered(); } else await refresh(() => !stopped); } catch (e) { if (!stopped) { backgroundError.failed(e as Error); setLoading(false); } } finally { busy = false; }
    }
    void poll(); const timer = window.setInterval(() => void poll(), 15000);
    document.addEventListener("visibilitychange", poll); window.addEventListener("online", poll); window.addEventListener("paktrak:synced", poll);
    return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", poll); window.removeEventListener("online", poll); window.removeEventListener("paktrak:synced", poll); };
  }, [search, filters, provider, sourceReady, sort, seed, offset, active]);
  function filter(key: keyof typeof initial, value: string) { setFilters({ ...filters, [key]: value }); setOffset(0); }
  function clearFilters(game = filters.game) { applyFilters({ ...initial, game }); setQuery(""); setSearch(""); setMinPrice(""); setMaxPrice(""); setPriceError(""); }
  // A saved view can outlive the last copy or a tab unpinned on another device.
  const gameVisible = visibleGames.some(([id]) => id === filters.game);
  useEffect(() => {
    if (!loading && data && !gameVisible && !data.cards) clearFilters("");
  }, [loading, data, gameVisible]);
  async function pinGame(game: Game, enabled: boolean) {
    setSavingGame({ id: game, enabled }); setGameError("");
    try {
      const saved = await request<{ collection_games: Game[] }>(`/api/auth/collection-games/${game}?enabled=${enabled}`, {
        ...mutation(session), method: "PUT", action: "Save game tabs",
      });
      setPinnedGames(saved.collection_games);
      if (!enabled && filters.game === game) clearFilters("");
    } catch (error) { setGameError((error as Error).message); }
    finally { setSavingGame(null); }
  }
  function clearPrice() { setFilters({ ...filters, min_price: "", max_price: "" }); setMinPrice(""); setMaxPrice(""); setPriceError(""); setOffset(0); }
  function applyPrice() {
    if (minPrice && maxPrice && Number(minPrice) > Number(maxPrice)) { setPriceError("Minimum price must not exceed maximum price."); return; }
    setPriceError(""); setFilters({ ...filters, min_price: minPrice, max_price: maxPrice }); setOffset(0);
  }
  const viewSummary = (sortNames[sort] || "Name") + (view === "list" ? ", list" : "");
  const shown = [...kept.filter((item) => !data?.items.some((row) => row.printing.id === item.printing.id)), ...(data?.items || [])];
  // Previous/next card in the order shown; replaces the history entry so Back still closes the card.
  function stepCard(delta: number) {
    const index = shown.findIndex((item) => item.printing.id === selected), target = index < 0 ? undefined : shown[index + delta];
    return target ? () => { setCardFlight(null); navigation.go({ ...navigation.route, page: "collection", card: target.printing.id }, { replace: true }); } : null;
  }
  const card = selectedCard?.printing.id === selected ? selectedCard : shown.find((item) => item.printing.id === selected);
  const value = data?.valuation;
  // "More cards" keeps the earlier page on screen; its next_offset is the page now loading.
  const appending = loading && offset > 0 && data?.next_offset === offset;
  return <section className="panel gallery-panel">
    <div className="collection-heading"><div><span className="eyebrow">A place for every pull</span><h2>{otherGame ? (filters.game === "pokemon" ? "Pokémon" : "Yu-Gi-Oh!") : filters.game === "mtg" ? "Magic" : "Your collection"}</h2></div><span className="badge">{(data?.copies || 0).toLocaleString()} copies</span></div>
    {visibleGames.length > 1 && <div className="view-switch collection-games" role="group" aria-label="Game collections">
      {visibleGames.map(([game, label]) => <button key={game} type="button" aria-pressed={filters.game === game}
        onClick={() => { if (game !== filters.game) clearFilters(game); }}>{label}</button>)}
    </div>}
    {notice && <p className="message" role="status">{notice}</p>}
    <div className="library-stats"><div><strong>{(data?.cards || 0).toLocaleString()}</strong><span>unique printings</span></div><div><strong>{value?.amount == null ? money(null) : <CountUp value={Number(value.amount)} format={money} />}</strong><span>{providers[shownProvider]} reference value</span></div></div>
    <p id="price-source-status" className={sourceSaving || !sourceReady || preferenceError ? "fine" : "sr-only"} role="status">{sourceSaving ? "Saving your price source…" : !sourceReady ? preferenceError ? "Retry to load your saved price source." : "Loading your saved price source…" : preferenceError ? "Your choice is not saved to your account yet." : "Price source is remembered for your account."}</p>
    {preferenceError && <p className="message error" role="alert">{preferenceError} <button className="text-button" disabled={sourceSaving} onClick={() => void retrySave()}>{retry ? "Retry saving price source" : "Retry loading price source"}</button></p>}
    {active && sourceReady && <details className="collection-insights"><summary>Insights<span>{filterCount || search ? "Totals match your filters" : filters.game ? "Prices for this game" : `Value over time, breakdown${value?.pricing_issues && value.unpriced_copies > 0 ? ", unpriced copies" : ""}`}</span></summary>
      <p className="fine value-note">{value ? `${value.priced_copies.toLocaleString()} priced · ${value.unpriced_copies.toLocaleString()} unpriced copies` : "Loading your library…"}{value?.feed?.updated_at ? ` · ${value.feed.stale ? "Older prices · " : "Updated "}${new Date(value.feed.updated_at).toLocaleDateString()}` : " · Prices update daily"}.</p>
      {filters.game ? <p className="fine">Choose All games for value history and the full collection breakdown.</p> : <>
        <ValueOverTime provider={provider} />
        <CollectionBreakdown provider={provider} onOpen={(id) => setSelected(id)} />
      </>}
      {value?.pricing_issues && value.unpriced_copies > 0 && <details className="pricing-help"><summary>Why are some copies unpriced?</summary>
        {value.pricing_issues.unknown_finish > 0 && <p className="fine">{value.pricing_issues.unknown_finish.toLocaleString()} copies have no recorded finish. Normal, foil and etched copies have different prices. <button className="text-button" onClick={() => { filter("finish", "unknown"); setFiltersOpen(true); }}>Show copies needing a finish</button></p>}
        {value.pricing_issues.missing_price > 0 && <p className="fine">{value.pricing_issues.missing_price.toLocaleString()} copies have no {providers[shownProvider]} quote for their printing and finish. Another price source may have one.</p>}
        {value.pricing_issues.custom_value > 0 && <p className="fine">{value.pricing_issues.custom_value.toLocaleString()} altered or misprinted copies need an individual valuation.</p>}
      </details>}
    </details>}
    <div className="collection-controls">
    <form className="gallery-search" role="search" onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()); setOffset(0); }}><label className="sr-only" htmlFor="collection-query">Find a card</label><input id="collection-query" type="search" value={query} maxLength={255} placeholder={searchHint} onChange={(e) => setQuery(e.target.value)} /><button className="button primary" aria-label="Search collection">Search</button></form>
    {!otherGame && <div className="color-filters" aria-label="Color identity">{colors.map(([id, name]) => <button key={id} className={"filter-chip color-" + id} aria-pressed={filters.color === id} onClick={() => filter("color", id)}>{id && <span className="color-dot" aria-hidden="true" />}{name}</button>)}</div>}
    <div className="gallery-toolbar"><button className="filter-chip" aria-expanded={filtersOpen} aria-controls="collection-filters" onClick={() => setFiltersOpen(!filtersOpen)}>Filters{filterCount ? " · " + filterCount : ""} <span aria-hidden="true">⌄</span></button><button className="filter-chip" aria-expanded={viewOpen} aria-controls="collection-view-options" onClick={() => setViewOpen(!viewOpen)}>View<span className="view-summary"> · {viewSummary}</span> <span aria-hidden="true">⌄</span></button>{view === "gallery" && shown.some(ownedSheen) && <FoilTilt grid={gridRef} />}</div>
    </div>
    {priceFiltered && <div className="active-price-filter"><span>{filters.min_price && filters.max_price ? `${money(filters.min_price)}–${money(filters.max_price)}` : filters.min_price ? `${money(filters.min_price)} and up` : `Up to ${money(filters.max_price)}`} per copy</span><button type="button" className="text-button" aria-label="Clear price filter" onClick={clearPrice}>Clear ×</button></div>}
    <div className="collection-body" data-side={filtersOpen || viewOpen || undefined}>
    {(filtersOpen || viewOpen) && <div className="collection-side">
    {viewOpen && <div id="collection-view-options" className="collection-view-options" role="group" aria-label="View options">
      <h3>View</h3>
      <details className="game-tabs-options">
        <summary>Game tabs</summary>
        <p className="fine">A game appears when you scan it or own a card. You can also show an empty tab on your account. Catalog downloads are separate.</p>
        {collections.map(([id, label]) => id && <label key={id} className="checkbox">
          <input type="checkbox" disabled={!!savingGame || ownedGames.has(id)}
            checked={ownedGames.has(id) || (savingGame?.id === id ? savingGame.enabled : pinnedGames.includes(id))}
            onChange={event => void pinGame(id, event.target.checked)} />
          {label}{ownedGames.has(id) && <span className="fine">In collection</span>}
        </label>)}
        {gameError && <p role="alert" className="fine">{gameError}</p>}
      </details>
      <label className="gallery-price-source">Price source<select value={provider} disabled={otherGame || !sourceReady || sourceSaving} aria-describedby="price-source-status" onChange={(e) => { if (isPriceSource(e.target.value)) void changeSource(e.target.value); }}>{Object.entries(providers).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <div className="gallery-sort"><label>Sort by<select value={sort} onChange={(e) => { setSort(e.target.value); setOffset(0); }}><option value="name">Name</option><option value="price_asc">Price: Low to high</option><option value="price_desc">Price: High to low</option><option value="quantity">Most copies</option><option value="newest">Recently added</option><option value="mana">Mana value</option><option value="shuffle">Shuffled</option></select></label></div>
      <div className="collection-view-row"><span>Layout</span><div className="view-switch" role="group" aria-label="Collection layout"><button aria-pressed={view === "gallery"} onClick={() => setView("gallery")}>Gallery</button><button aria-pressed={view === "list"} onClick={() => setView("list")}>List</button></div></div>
      {view === "gallery" && <div className="collection-view-row"><span>Cards per row</span><div className="view-switch" role="group" aria-label="Cards per row">
        {["", "2", "3", "4"].map(count => <button key={count} type="button" aria-pressed={columns === count} aria-label={count ? `${count} cards per row` : "Automatic grid"} onClick={() => resizeGrid(count)}>{count || "Auto"}</button>)}
      </div></div>}
      <button className="text-button" onClick={() => { setSort("shuffle"); setSeed(randomId()); setOffset(0); }}>Shuffle cards ↝</button>
      <details className="saved-collection-views"><summary>Saved collection views{savedViews.length ? ` · ${savedViews.length}` : ""}</summary><p className="fine">Keep favorite searches, filters, sorting and layout on this device. Bookmark this page to share the view.</p><form className="gallery-search" onSubmit={(event) => { event.preventDefault(); saveView(); }}><label className="sr-only" htmlFor="view-name">View name</label><input id="view-name" value={viewName} maxLength={60} placeholder="e.g. Blue cards for Commander" onChange={(event) => setViewName(event.target.value)} /><button className="button secondary" disabled={!viewName.trim()}>Save view</button></form><div className="saved-view-list">{savedViews.map((item) => <span key={item.name}><button onClick={() => loadView(item.value)}>{item.name}</button><button aria-label={`Remove saved view ${item.name}`} onClick={() => { const next = savedViews.filter((value) => value.name !== item.name); setSavedViews(next); remember(settingsKey + ".saved", next); }}>×</button></span>)}</div></details>
    </div>}
    {filtersOpen && <form id="collection-filters" className="price-range-filter" onSubmit={(e) => { e.preventDefault(); applyPrice(); }}><h3>Price range</h3><p className="fine">USD per copy from {providers[provider]}. Only copies with a listed price are included.</p><div className="form-grid">
      <label>Minimum price ($)<input type="number" inputMode="decimal" min="0" step="0.01" placeholder="No minimum" value={minPrice} onChange={(e) => { setMinPrice(e.target.value); setPriceError(""); }} /></label>
      <label>Maximum price ($)<input type="number" inputMode="decimal" min="0" step="0.01" placeholder="No maximum" value={maxPrice} onChange={(e) => { setMaxPrice(e.target.value); setPriceError(""); }} /></label>
    </div>{priceError && <p className="message error" role="alert">{priceError}</p>}<div className="actions"><button className="button secondary">Apply price range</button>{priceFiltered && <button type="button" className="text-button" onClick={clearPrice}>Clear price range</button>}</div></form>}
    {filtersOpen && <div className="gallery-filters"><div className="form-grid">
      <label>Storage location<select value={filters.binder} onChange={(e) => filter("binder", e.target.value)}><option value="">All locations</option>{locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}</select></label>
      {!otherGame && <label>Card type<select value={filters.card_type} onChange={(e) => filter("card_type", e.target.value)}><option value="">All types</option>{["Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker", "Land", "Battle"].map((type) => <option key={type}>{type}</option>)}</select></label>}
      <label>Rarity<select value={filters.rarity} onChange={(e) => filter("rarity", e.target.value)}><option value="">All rarities</option>{(otherGame ? gameRarities[filters.game] || [] : ["common", "uncommon", "rare", "mythic", "special", "bonus"]).map((rarity) => <option key={rarity} value={rarity}>{rarity[0].toUpperCase() + rarity.slice(1)}</option>)}</select></label>
      <label>Set<select value={filters.set_code} onChange={(e) => filter("set_code", e.target.value)}><option value="">All sets</option>{sets.filter((set) => !filters.game || filters.game === (set.game || "mtg")).map((set) => <option key={set.code} value={set.code}>{set.name}</option>)}</select></label>
      <label>Owned finish<select value={filters.finish} onChange={(e) => filter("finish", e.target.value)}><option value="">All finishes</option><option value="nonfoil">Nonfoil</option><option value="foil">Foil</option><option value="etched">Etched foil</option><option value="unknown">Unknown finish</option></select></label>
      {(ownedLabels.trade || ownedLabels.labels.length > 0 || filters.label || filters.for_trade) && <label>Label<select value={filters.for_trade ? "t:" : filters.label ? "l:" + filters.label : ""} onChange={(e) => { setFilters({ ...filters, for_trade: e.target.value === "t:" ? "true" : "", label: e.target.value.startsWith("l:") ? e.target.value.slice(2) : "" }); setOffset(0); }}><option value="">All cards</option>{(ownedLabels.trade || filters.for_trade) && <option value="t:">For trade</option>}{[...new Set([...ownedLabels.labels, ...(filters.label ? [filters.label] : [])])].map((label) => <option key={label} value={"l:" + label}>{label}</option>)}</select></label>}
      <label>Foil type<select value={filters.foil_type} onChange={(e) => filter("foil_type", e.target.value)}><option value="">All cards</option><option value="any">Any foil</option>{[...new Set([...ownedFoils, ...(filters.foil_type && filters.foil_type !== "any" ? [filters.foil_type] : [])])].map((key) => <option key={key} value={key}>{foilTypes[key]}</option>)}</select></label>
    </div><button className="text-button" onClick={() => clearFilters()}>Clear search & filters</button></div>}
    </div>}
    <div className="collection-main">
    {backgroundError.error && <ErrorNotice error={backgroundError.error} onDismiss={backgroundError.dismiss} />}
    {selected && !card && <div className="message" role={cardError ? "status" : undefined}>{cardError ? <><ErrorNotice error={cardError} onDismiss={() => setSelected(null)} /><button className="text-button" onClick={() => setCardRetry((value) => value + 1)}>Retry opening card</button><button className="text-button" onClick={() => setSelected(null)}>Close card</button></> : <LoadingNote>Opening card details…</LoadingNote>}</div>}
    <div className="collection-result-row">
    <div className="gallery-result-note" role={loading ? undefined : "status"}>{loading ? <LoadingNote slow="Big collections can take a moment. Your cards are on the way.">{appending ? "Loading more cards…" : "Finding your cards…"}</LoadingNote> : data?.cards ? `${data.cards.toLocaleString()} ${data.cards === 1 ? "printing" : "printings"}${search ? " matching “" + search + "”" : ""}` : "No cards in this view"}</div>
    <div className="collection-selection-toolbar" data-selecting={selectionMode || undefined}>{!selectionMode && <button className="filter-chip" aria-expanded={addingCard} onClick={() => setAddingCard(!addingCard)}>{addingCard ? "Done adding" : "Add a card"}</button>}<button className="filter-chip" aria-pressed={selectionMode} onClick={() => { setSelectionMode(!selectionMode); setSelection([]); setAddingCard(false); }}>{selectionMode ? "Done selecting" : "Select cards"}</button>{selectionMode && <><button className="text-button" disabled={loading} onClick={() => setSelection((current) => [...new Set([...current, ...(data?.items.map((item) => item.printing.id) || [])])].slice(0, 100))}>Select this page</button><button className="text-button" disabled={!selection.length} onClick={() => setSelection([])}>Clear selection</button><span className="fine" role="status">{selection.length} / 100 selected</span><button className="button primary" disabled={!selection.length} onClick={() => setOrganizing(true)}>Organize selected</button></>}</div>
    </div>
    {addingCard && !selectionMode && <AddCard session={session} preferredGame={filters.game} locations={locations} preferredLocation={filters.binder} onAdded={() => void refreshAll().catch(() => undefined)} />}
    {!loading && data?.cards === 0 && <div className="gallery-empty"><span aria-hidden="true">✧</span><h3>{filterCount || search ? "Try another discovery" : "A collection worth exploring"}</h3><p>{filterCount || search ? "Clear a filter or try a different card name or ability." : "Add a card by name, import your card list or add cards from a scan. Their artwork, details and locations will be waiting here."}</p>{(filterCount > 0 || search) && <button className="button secondary" onClick={() => clearFilters()}>{filters.game ? "Show all cards in this game" : "Show all my cards"}</button>}</div>}
    <ul ref={gridRef} data-columns={view === "gallery" ? columns || undefined : undefined} className={"gallery-grid " + (view === "list" ? "gallery-list" : "")} aria-label="Your cards" aria-busy={loading} data-refreshing={loading && shown.length > 0 && !appending || undefined}>{loading && !shown.length && <CardSkeletons count={view === "list" ? 5 : 8} />}{shown.map((item) => { const sheen = ownedSheen(item); return <li className="collection-card" data-selected={selection.includes(item.printing.id)} key={item.printing.id}>{selectionMode && <label className="collection-select"><input type="checkbox" aria-label={`Select ${item.printing.name}`} checked={selection.includes(item.printing.id)} disabled={!selection.includes(item.printing.id) && selection.length >= 100} onChange={(event) => setSelection((current) => event.target.checked ? [...current, item.printing.id] : current.filter((id) => id !== item.printing.id))} /><span>Select</span></label>}<button className="gallery-card" data-printing-id={item.printing.id} disabled={loading} aria-label={"Open " + (item.printing.variant ? item.printing.display_name : item.printing.name) + " · " + (item.printing.set_symbol || item.printing.set_code.toUpperCase()) + " #" + item.printing.collector_number + (sheen ? " · Includes " + sheen.description : "")} onClick={(event) => setSelected(item.printing.id, event.currentTarget)}>
      <div className="card-finish-art" data-owned-finish={sheen?.finish}><CardArt url={item.printing.image_url} name={item.printing.name} />{sheen && <span className="card-finish-label" aria-hidden="true" title={"Includes " + sheen.description}><span>✧</span>{sheen.label}</span>}</div><div className="gallery-card-info"><div className="gallery-card-title"><strong>{item.printing.name}</strong><span className="quantity-badge">×{item.quantity.toLocaleString()}</span></div>{item.printing.game && item.printing.game !== "mtg" && <span className="game-version">{gameNames[item.printing.game]} · {item.printing.variant} · {item.printing.rarity}</span>}<span className="gallery-card-set">{item.printing.set_symbol || item.printing.set_code.toUpperCase()} · #{item.printing.collector_number} <span className={"rarity-dot rarity-" + item.printing.rarity} title={item.printing.rarity} /></span>
        <span className="gallery-card-price">{item.price_min ? money(item.price_min) + (item.price_max !== item.price_min ? "–" + money(item.price_max) : "") : item.pricing_issues?.unknown_finish ? "Finish not set" : item.pricing_issues?.custom_value ? "Custom value" : "No price available"}<small>{item.price_min ? item.priced_copies < item.quantity ? "per priced copy" : "per copy" : item.pricing_issues?.unknown_finish ? "Normal, foil or etched?" : item.pricing_issues?.custom_value ? "Altered or misprinted" : "No quote from " + providers[shownProvider]}</small></span><span className="gallery-card-location"><Icon name="pin" /><span>{item.locations[0]?.name}{item.location_count > 1 ? ` +${item.location_count - 1}` : ""}</span></span>
      </div></button></li>; })}{appending && <CardSkeletons count={4} start={0} />}</ul>
    <div className="pagination">{data?.next_offset != null && <button className="button secondary" disabled={loading} onClick={() => { setKept((current) => [...current, ...data.items]); setKeptOffsets((current) => [...current, offset]); setOffset(data.next_offset!); }}>{appending ? "Loading more…" : "More cards"}</button>}{offset > 0 && <button className="text-button" disabled={loading} onClick={() => { setOffset(0); window.scrollTo(0, 0); }}>Back to the first cards</button>}</div>
    </div>
    </div>
    <Locations locations={locations} session={session} onSaved={refreshAll} />
    <DataUpdates session={session} onEnabled={game => setPinnedGames(current => current.includes(game) ? current : [...current, game])} />
    <p className="fine gallery-credit">Magic imagery © Wizards of the Coast via Scryfall · Pokémon and Yu-Gi-Oh! data via TCGCSV, images via TCGplayer. Artwork belongs to its respective owners.</p>
    {organizing && <BulkCollection ids={selection} binder={filters.binder} locations={locations} session={session} onClose={() => setOrganizing(false)} onSaved={async (copies) => { setNotice(`${copies} copies updated. Import history and notes are preserved.`); setSelection([]); try { await refreshAll(); } catch (error) { backgroundError.failed(error as Error); } }} />}
    {card && <CardDetail key={card.printing.id} card={card} origin={cardFlight?.cardKey === card.printing.id ? cardFlight.origin : null} binder={filters.binder} locations={locations} session={session} onSaved={refreshAll} onCorrected={async () => { await refreshAll(); setSelected(null); setNotice("Card details saved. Your collection and prices are updated."); }} onClose={() => setSelected(null)} onStep={stepCard} />}
  </section>;
}

/** The collection's value on each day PakTrak saved prices, plus today's live value. */
function ValueOverTime({ provider }: { provider: string }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(90);
  const [history, setHistory] = useState<{ points: HistoryPoint[]; change: HistoryChange } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setFailed(false);
    request<{ points: HistoryPoint[]; change: HistoryChange }>(`/api/v1/collection/value-history?provider=${provider}&days=${days}`, { signal: controller.signal, quiet: true })
      .then(setHistory).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [open, provider, days]);
  const change = history && changeText(history.change);
  return <details className="value-history" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Value over time{change ? ` · ${change}` : ""}</summary>
    <label className="value-history-range">Show<select value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last year</option></select></label>
    {failed ? <p className="fine">The value history couldn’t load. Try again later.</p> : !history ? <p role="status" className="fine">Loading value history…</p>
      : <ValueChart points={history.points} label={`Collection value, ${providers[provider]}`} empty="PakTrak saves your collection’s value once a day when prices update. The chart appears after the second day." />}
  </details>;
}
