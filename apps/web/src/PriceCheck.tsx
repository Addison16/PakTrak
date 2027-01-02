import { useEffect, useRef, useState } from "react";
import { ApiError, foilName, money, mutation, providers, request, type Game, type PriceSource, type Printing, type Session } from "./api";
import CameraCapture from "./CameraCapture";
import CardGames, { gameNames, gameOf } from "./CardGames";
import { Icon } from "./Icon";
import { navigation, useNavigationGuard, useRoute } from "./navigation";
import { photoAccept, photoFormatLabel, photoMime } from "./photoFormats";
import PrintingPicker from "./PrintingPicker";
import { randomId } from "./randomId";
import type { Scan } from "./scanTypes";
import "./price-check.css";

type Match = { printing: Printing; match_score: number | null; prices: Record<string, string> };
type Quote = {
  state: "PHOTO_READY"; game: Game; crop_url: string | null; provider: PriceSource; kind: string;
  updated_at: string | null; stale: boolean; close_match: boolean; candidates: Match[];
};
type CheckResult = Quote | { state: "QUEUED" | "PROCESSING" | "FAILED"; game: Game; stage: string; error?: string };
type Upload = { file: File; key: string; game: Game };

function PrintingPrice({ match, scanId }: { match: Match; scanId: string }) {
  const { printing, prices, match_score } = match;
  const label = (finish: string) => finish === "foil" ? foilName(printing) : finish === "etched" ? "Etched foil" : "Nonfoil";
  const symbol = printing.set_symbol || printing.set_code.toUpperCase();
  const number = printing.game === "yugioh" && printing.collector_number.startsWith(symbol + "-")
    ? printing.collector_number : symbol + " #" + printing.collector_number;
  return <article className="printing-price">
    <div className="price-identity">
      {printing.image_url && <img loading="lazy" alt="" src={"/api/v1/scans/" + scanId + "/reference/" + printing.id + "/image"} onError={e => { e.currentTarget.hidden = true; }} />}
      <div>
        <h3>{printing.display_name || printing.name}</h3>
        <p>{printing.set_name} · {number}</p>
        <p>{[printing.rarity, printing.language.toUpperCase(), match_score === null ? "Your selection" : Math.round(match_score * 100) + "% match"].filter(Boolean).join(" · ")}</p>
      </div>
    </div>
    <dl>{printing.finishes.map(finish => <div key={finish}>
      <dt>{label(finish)}</dt>
      <dd>{prices[finish] ? money(prices[finish]) : <span>No quote</span>}</dd>
    </div>)}</dl>
    {!Object.keys(prices).length && <p className="fine">No price available for this printing.</p>}
  </article>;
}

function PriceResult({ id, onGame }: { id: string; onGame: (game: Game) => void }) {
  const [result, setResult] = useState<CheckResult>();
  const [printing, setPrinting] = useState<string>();
  const [search, setSearch] = useState(false);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState<Error>();
  useEffect(() => {
    const controller = new AbortController();
    let timer = 0;
    const path = "/api/v1/scans/" + id + "/prices" + (printing ? "?printing_id=" + encodeURIComponent(printing) : "");
    async function read() {
      try {
        const value = await request<CheckResult>(path, { signal: controller.signal, fresh: true, action: "Check price" });
        if (controller.signal.aborted) return;
        onGame(value.game);
        setResult(value);
        if (value.state === "QUEUED" || value.state === "PROCESSING") timer = window.setTimeout(read, 1500);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason as Error);
      }
    }
    setResult(undefined); setError(undefined);
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [id, printing, retry, onGame]);

  if (error instanceof ApiError && (error.status === 410 || error.status === 404 && !printing)) {
    return <p className="message error" role="alert">This price check is no longer available. Scan the card again.</p>;
  }
  if (error) return <p className="message error" role="alert">{error.message} <button type="button" className="text-button" onClick={() => setRetry(v => v + 1)}>Retry price check</button>
    {printing && <button type="button" className="text-button" onClick={() => setPrinting(undefined)}>Back to scan results</button>}
  </p>;
  if (result?.state === "FAILED") return <p className="message error" role="alert">{result.error || "This photo could not be read. Try a new photo."}</p>;
  if (result?.state !== "PHOTO_READY") return <div className="price-wait" role="status">
    <p>{result?.stage || "Checking prices…"}</p><progress aria-label="Checking prices" />
  </div>;
  const [top, ...others] = result.candidates;
  const name = gameNames[result.game];
  return <div className="price-result">
    <div className="price-suggestion" role="status">
      {result.crop_url && <img src={result.crop_url} alt="Your scanned card" onError={e => { e.currentTarget.hidden = true; }} />}
      <div><strong>{!top ? "No match found" : printing ? "Selected printing" : result.close_match ? "Several versions match" : "Suggested printing"}</strong>
        <p>{!top ? "Try a clearer photo or search the " + name + " catalog below." : result.close_match ? "Compare the set, number and finish on your card with the prices below." : "Check the set, card number and finish against your card."}</p>
      </div>
    </div>
    {top && <PrintingPrice key={top.printing.id} match={top} scanId={id} />}
    {others.length > 0 && <details open={result.close_match} className="price-alternatives">
      <summary>Other possible printings ({others.length})</summary>
      {others.map(match => <PrintingPrice key={match.printing.id} match={match} scanId={id} />)}
    </details>}
    {top && <p className="fine price-source">{providers[result.provider]} · {result.kind} · USD per card
      <br />{result.updated_at ? "Updated " + new Date(result.updated_at).toLocaleString() + ". " : ""}{result.stale && "Prices may be out of date. "}Condition and grading can change the value.</p>}
    {printing && <button type="button" className="text-button" onClick={() => { setPrinting(undefined); setSearch(false); }}>Back to scan results</button>}
    {top && <button type="button" className="text-button" aria-expanded={search} onClick={() => setSearch(!search)}>{search ? "Close search" : "Find another printing"}</button>}
    {(!top || search) && <PrintingPicker game={result.game} initialPrinting={top?.printing} onSelect={card => { setSearch(false); setPrinting(card.id); }} />}
  </div>;
}

export default function PriceCheck({ session, initialGame, maxBytes }: { session: Session; initialGame?: Game; maxBytes: number }) {
  const route = useRoute();
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [game, setGame] = useState<Game | undefined>(initialGame && Object.hasOwn(gameNames, initialGame) ? initialGame : session.multiple_scan_games ? undefined : "mtg");
  const [ready, setReady] = useState<Game | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Upload>();
  const sending = useRef(false);
  const cameraOpen = route.overlay === "camera";
  const blocked = !game || (game !== "mtg" && game !== ready) || !!session.scans_paused || session.scan_cards_remaining === 0;
  useNavigationGuard(() => !sending.current);

  // A price check never shares the collection's recovery photo, binder or continuous queue.
  // Keep the exact file and request key together in memory in case a response is lost.
  async function upload(file?: File) {
    if (!file || sending.current || !game) return false;
    // A lost acceptance response could already have used the account's last scan.
    // The same key can still recover that receipt. The server checks any new work.
    const previous = retry?.file === file && retry.game === game ? retry : undefined;
    if (blocked && !previous) {
      setError("Scanning is unavailable for this game or account. Close the camera to check the status.");
      return false;
    }
    const mime = photoMime(file);
    if (!mime || !file.size || file.size > maxBytes) {
      setError("Choose a " + photoFormatLabel + " photo up to " + Math.floor(maxBytes / 1024 / 1024) + " MB.");
      return false;
    }
    const attempt = previous || { file, game, key: randomId() };
    sending.current = true; setBusy(true); setError(""); setRetry(undefined);
    try {
      const scan = await request<Scan>("/api/v1/scans", {
        ...mutation(session, { filename: file.name, size: file.size, content_type: mime, game, price_only: true, add_to_collection: false }, attempt.key),
        action: "Start price check",
      });
      if (!scan.price_only || scan.add_to_collection !== false || scan.game !== game) throw new Error("The server could not confirm price-only mode. Update PakTrak and try again.");
      const path = "/api/v1/scans/" + scan.id;
      if (!scan.accepted_at) {
        if (!scan.uploaded) await request(path + "/upload", {
          method: "PUT", headers: { "Content-Type": mime, "X-CSRF-Token": session.csrf_token }, body: await file.arrayBuffer(), action: "Upload card",
        });
        await request(path + "/finalize", { ...mutation(session, undefined, attempt.key), action: "Start price check" });
      }
      navigation.go({ page: "price", check: scan.id }, { replace: true, force: true });
      return true;
    } catch (reason) {
      setError((reason as Error).message); setRetry(attempt); return false;
    } finally {
      sending.current = false; setBusy(false);
      if (camera.current) camera.current.value = "";
      if (picker.current) picker.current.value = "";
    }
  }
  function closeCamera() {
    if (navigation.route.overlay === "camera") navigation.close({ ...navigation.route, overlay: undefined }, true);
  }
  function reset() { setError(""); setRetry(undefined); }
  return <section className="panel price-check" aria-labelledby="price-heading">
    <h2 id="price-heading">Price check</h2>
    {!route.check && <p>Check one card without adding it to your collection, decks or saved batches.</p>}
    <CardGames label="Card game" session={session} game={gameOf(game)} needsChoice={!game} choiceHint="Choose the game printed on your card to search its catalog." disabled={busy || cameraOpen && !!game}
      onReady={setReady} onChange={next => {
        setReady(null); setGame(next); reset();
        if (route.check) navigation.go({ page: "price" }, { replace: true });
      }} />
    <input hidden ref={camera} type="file" capture="environment" accept={photoAccept} onChange={e => void upload(e.target.files?.[0])} />
    <input hidden ref={picker} type="file" accept={photoAccept} onChange={e => void upload(e.target.files?.[0])} />
    <div className="actions price-actions">
      <button className="button primary" disabled={blocked || busy} onClick={() => { reset(); navigation.go({ ...route, overlay: "camera" }); }}>
        <Icon name="camera" />{route.check ? "Scan next card" : "Scan a card"}
      </button>
      <button className="button secondary" disabled={blocked || busy} onClick={() => picker.current?.click()}><Icon name="image" />Choose photo</button>
    </div>
    {!route.check && <p className="fine">Center one face-up card with all four edges visible. Each detected card uses one scan. Results expire after an hour.</p>}
    {busy && !cameraOpen && <p role="status">Uploading your card…</p>}
    {error && !cameraOpen && <p role="alert" className="message error">{error} {retry && <button type="button" className="text-button" onClick={() => void upload(retry.file)}>Retry upload</button>}</p>}
    {route.check && !busy && !error && <PriceResult key={route.check} id={route.check} onGame={setGame} />}
    {cameraOpen && game && <CameraCapture session={session} priceOnly initialContinuous={false} destination={{ game }} progress={null}
      uploadError={error} onUpload={upload} onClose={closeCamera} onDiscard={async () => reset()}
      onNativeCamera={() => { closeCamera(); camera.current?.click(); }}
      onChoosePhoto={() => { closeCamera(); picker.current?.click(); }} />}
  </section>;
}
