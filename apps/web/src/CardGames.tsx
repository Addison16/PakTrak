import { useEffect, useState } from "react";
import { mutation, request, type DataFeed, type Game, type Session } from "./api";
import "./card-games.css";

export const gameNames = { mtg: "Magic: The Gathering", pokemon: "Pokémon", yugioh: "Yu-Gi-Oh!" };
export const extras = ["pokemon", "yugioh"] as const;
export function gameOf(value?: string): Game {
  return value === "pokemon" || value === "yugioh" ? value : "mtg";
}

export function CatalogButton({ session, game, enabled, changed }: {
  session: Session; game: Game; enabled: boolean; changed: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true); setError("");
    try {
      await request("/api/v1/catalog/games/" + game + "?enabled=" + !enabled, {
        ...mutation(session), method: "PUT", action: "Change card catalogs",
      });
      changed();
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="text-button" onClick={() => void save()} disabled={busy}>
      {busy ? "Saving…" : (enabled ? "Pause " : "Download ") + gameNames[game] + " catalog"}
    </button>
    {error && <p role="alert" className="fine">{error}</p>}
  </>;
}

export default function CardGames({ session, game, onChange, disabled, label, onReady, needsChoice, choiceHint }: {
  session: Session; game: Game; onChange: (game: Game) => void; disabled?: boolean; label: string;
  onReady?: (game: Game | null) => void; needsChoice?: boolean; choiceHint?: string;
}) {
  const [revision, setRevision] = useState(0);
  const [info, setInfo] = useState<{ game: Game; ready: boolean; feed?: DataFeed }>();
  const [error, setError] = useState("");
  useEffect(() => {
    setError("");
    if (game === "mtg") return;
    let stopped = false;
    let timer = 0;
    async function refresh() {
      if (stopped) return;
      try {
        const data = await request<{ feeds: DataFeed[]; available_games?: string[] }>("/api/v1/data/status", { quiet: true, fresh: true });
        if (stopped) return;
        const feed = data.feeds.find((entry) => entry.name === game);
        const ready = !!data.available_games?.includes(game);
        setInfo({ game, ready, feed }); setError("");
        onReady?.(ready ? game : null);
        if (ready && (feed?.state === "READY" || !feed?.enabled)) return;
      } catch (reason) { if (!stopped) setError((reason as Error).message); }
      if (!stopped) timer = window.setTimeout(refresh, 5000);
    }
    void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [game, revision, session.owner_id, onReady]);
  const feed = info?.game === game ? info.feed : undefined;
  const ready = info?.game === game && info.ready;
  return <div className="game-selector">
    <label>{label}<select disabled={disabled} required={needsChoice} value={needsChoice ? "" : game} onChange={(event) => onChange(gameOf(event.target.value))}>
      {needsChoice && <option value="" disabled>Choose a game</option>}
      {Object.entries(gameNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    {needsChoice && <p className="fine">{choiceHint || "Pick one game per batch. PakTrak searches just that catalog and remembers your choice on this device."}</p>}
    {game !== "mtg" && <>
      {error ? <p className="fine" role="alert">{error}</p> : info?.game !== game ? <p className="fine">Checking the catalog…</p>
        : !feed?.enabled && !ready ? <div className="game-install">
          <p className="fine">This server needs the English {gameNames[game]} catalog. Daily updates include TCGplayer market prices.</p>
          {session.role === "admin" ? <CatalogButton session={session} game={game} enabled={false} changed={() => setRevision(v => v + 1)} /> : <p className="fine">Ask your server administrator to enable this catalog.</p>}
        </div> : feed?.state === "FAILED" && feed.enabled ? <p className="fine" role="status">{feed.error} {ready && "Saved cards are available."}</p>
        : feed?.enabled && feed.state !== "READY" ? <p className="fine" role="status">{feed.progress?.total ? `Loading sets · ${feed.progress.done} of ${feed.progress.total}` : "Waiting for the catalog worker…"} {ready ? "Some sets are available now." : "You can leave this page."}</p>
        : <p className="fine">{game === "pokemon" ? "Check normal, holo and reverse holo versions." : "Check the set code, rarity and edition."} {!feed?.enabled && "Updates are paused."}</p>}
    </>}
  </div>;
}
