import { useState } from "react";
import { sections, type Deck } from "./deckTypes";

export default function DeckPullList({ deck, owner, query }: { deck: Deck; owner: string; query: string }) {
  const places = new Map<string, { name: string; rows: { key: string; label: string; quantity: number }[] }>();
  for (const card of deck.cards) {
    for (const place of card.pull_locations || []) {
      if (!places.has(place.id)) places.set(place.id, { name: place.name, rows: [] });
      const edition = deck.match_mode === "exact" ? ` · ${card.printing.set_code.toUpperCase()} #${card.printing.collector_number}` : "";
      places.get(place.id)!.rows.push({
        key: [place.id, card.printing.id, card.section, place.quantity].join(":"),
        label: `${card.printing.name}${edition} · ${sections[card.section]}`, quantity: place.quantity,
      });
    }
  }
  const storageKey = `paktrak.pull.${owner}.${deck.id}`;
  const [done, setDone] = useState<Set<string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved?.version === deck.version) return new Set(saved.keys);
    } catch { /* Keep checks for this visit. */ }
    return new Set();
  });
  const [temporary, setTemporary] = useState(false);
  function save(keys: Set<string>) {
    setDone(keys);
    try { localStorage.setItem(storageKey, JSON.stringify({ version: deck.version, keys: [...keys] })); }
    catch { setTemporary(true); }
  }
  if (!places.size) return <p>No copies to pull in this deck.</p>;
  const groups = [...places.values()].sort((a, b) => a.name.localeCompare(b.name));
  const pulled = groups.flatMap(group => group.rows).reduce((sum, row) => sum + (done.has(row.key) ? row.quantity : 0), 0);
  const matches = groups.map(group => ({
    ...group, rows: group.rows.filter(row => row.label.toLowerCase().includes(query.trim().toLowerCase())),
  })).filter(group => group.rows.length);
  return <section className="deck-pull" aria-label="Pull cards checklist">
    <strong role="status">{pulled} of {deck.owned_copies} pulled · {deck.owned_copies - pulled} left</strong>
    {!matches.length && <p>No matching cards to pull.</p>}
    <p className="fine">{temporary ? "Checks last until you leave." : "Checks stay on this device."} Your inventory stays unchanged.</p>
    {matches.map(group => <fieldset key={group.name}>
      <legend>{group.name} · {group.rows.filter(row => done.has(row.key)).length}/{group.rows.length} checked</legend>
      {group.rows.map(row => <label key={row.key}>
        <input type="checkbox" checked={done.has(row.key)} onChange={e => {
          const keys = new Set(done);
          if (e.target.checked) keys.add(row.key); else keys.delete(row.key);
          save(keys);
        }} />
        <span>{row.quantity} × {row.label}</span>
      </label>)}
    </fieldset>)}
    <button type="button" className="text-button" disabled={!pulled} onClick={() => save(new Set())}>Reset checklist</button>
  </section>;
}
