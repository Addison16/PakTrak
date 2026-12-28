import { useEffect, useRef, useState } from "react";
import { ApiError, mutation, request, type Session } from "./api";
import { checkpointSheet, forgetSheet, pendingSheets, type PendingSheet } from "./pendingPhoto";
import type { Scan } from "./scanTypes";

export class DuplicateSheet extends Error {
  readonly previous: string;
  constructor(previous: string) {
    super("This sheet matches an earlier batch. Confirm before adding it again.");
    this.previous = previous;
  }
}
export function PreviousBatch({ id }: { id: string }) {
  return <a href={`/#/batches/${encodeURIComponent(id)}`} target="_blank" rel="noopener noreferrer" className="text-button">Open previous batch ↗</a>;
}
export function temporaryFailure(error: unknown) {
  return error instanceof ApiError && (error.code === "network_error" || error.status === 429 || (error.status || 0) >= 500);
}

// A retry always uses the same key, filename, bytes, destination and limits. Never
// finalize a duplicate in the background or rely on a cached pre-upload status.
export async function sendSheet(session: Session, item: PendingSheet, allowDuplicate = false) {
  if (item.owner !== session.owner_id || !item.sealed) throw new Error("Check this sheet before sending.");
  const { file, key, targetDeck, collect, scan_binder, copy_limit } = item;
  const scan = await request<Scan>("/api/v1/scans", {
    ...mutation(session, {
      filename: file.name, size: file.size, content_type: file.type, foil_count: 0,
      target_deck_id: targetDeck, add_to_collection: targetDeck ? !!collect : undefined,
      capture_layout: "card-sheet-v1", game: item.game, sheet_cards: item.guide ? item.cards : undefined, scan_binder, copy_limit,
    }, key), quiet: true,
  });
  const path = "/api/v1/scans/" + scan.id;
  if (!scan.accepted_at) {
    if (!scan.uploaded) await request(path + "/upload", {
      method: "PUT", headers: { "Content-Type": file.type, "X-CSRF-Token": session.csrf_token },
      body: await file.arrayBuffer(), quiet: true,
    });
    const current = await request<Scan>(path, { fresh: true, quiet: true });
    if (!current.accepted_at) {
      if (current.duplicate_scan_id && !allowDuplicate) throw new DuplicateSheet(current.duplicate_scan_id);
      await request(path + "/finalize", { ...mutation(session, undefined, key), quiet: true });
    }
  }
  await forgetSheet(item.owner, key);
}

export default function SheetRecovery({ session, onSent }: { session: Session; onSent: () => void }) {
  const [items, setItems] = useState<PendingSheet[]>([]);
  const [message, setMessage] = useState("");
  const [duplicate, setDuplicate] = useState("");
  const [sending, setSending] = useState(false);
  const [delay, setDelay] = useState(0);
  const busy = useRef(false);
  const next = items[0];
  useEffect(() => {
    let stopped = false;
    void pendingSheets(session.owner_id).then(rows => { if (!stopped) setItems(rows); }).catch(() => {});
    return () => { stopped = true; };
  }, [session.owner_id]);
  async function resume(confirmed = false) {
    if (busy.current || !next) return;
    busy.current = true; setSending(true);
    try {
      if (!next.sealed) {
        const sealed = { ...next, sealed: true };
        if (!await checkpointSheet(sealed)) throw new Error("Couldn’t save this sheet. Check free space.");
        setItems(current => [sealed, ...current.slice(1)]);
      }
      await sendSheet(session, { ...next, sealed: true }, confirmed);
      advance(); onSent();
    } catch (error) {
      setMessage((error as Error).message); setDuplicate(error instanceof DuplicateSheet ? error.previous : "");
      setDelay(temporaryFailure(error) ? Math.min((delay || 2500) * 2, 60000) : 0);
    } finally { busy.current = false; setSending(false); }
  }
  function advance() {
    setMessage(""); setDelay(0); setDuplicate(""); setItems(current => current.slice(1));
  }
  useEffect(() => {
    if (!next?.sealed || sending || (message && !delay)) return;
    const retry = () => void resume();
    const timer = window.setTimeout(retry, delay || 500);
    window.addEventListener("online", retry);
    return () => { clearTimeout(timer); window.removeEventListener("online", retry); };
  }, [next, sending, message, delay, session]);
  if (!next) return null;
  return <aside className="message" aria-label="Recovered scans">
    <strong>{items.reduce((n, item) => n + item.cards, 0)} unsent on this device</strong>
    <p>{next.cards} on the next sheet · {next.targetDeck ? "Deck scan" : next.scan_binder || "Scanned cards"} · Kept for 7 days</p>
    {message && <p role="status">{message}{delay > 0 && " Retrying automatically."}</p>}
    {duplicate && <PreviousBatch id={duplicate} />}
    <div className="actions"><button className="button primary" disabled={sending} onClick={() => void resume(!!duplicate)}>
      {sending ? "Sending…" : duplicate ? "Send duplicate anyway" : "Send this sheet"}</button>
      <button className="text-button" disabled={sending} onClick={async () => {
        if (window.confirm("Discard the saved copy of this sheet on this device?")) {
          if (await forgetSheet(next.owner, next.key)) advance(); else setMessage("Couldn’t remove the saved sheet.");
        }
      }}>Discard local copy</button></div>
  </aside>;
}
