import ErrorNotice from "./ErrorNotice";
import { useRef, useState } from "react";
import { foilName, isQueued, labelInput, mutation, priceInput, queuedNotice, send, type Lot, type Printing, type Session } from "./api";
import PrintingPicker from "./PrintingPicker";
import { randomId } from "./randomId";

const finishes: Record<string, string> = { nonfoil: "Normal / nonfoil", foil: "Foil", etched: "Etched foil", unknown: "Unknown finish" };

function Editor({ lot, session, onSaved }: { lot: Lot; session: Session; onSaved: () => Promise<void> }) {
  const [printing, setPrinting] = useState(lot.printing);
  const [finish, setFinish] = useState(lot.finish);
  const [condition, setCondition] = useState(lot.condition);
  const [page, setPage] = useState(String(lot.binder_page ?? ""));
  const [pocket, setPocket] = useState(String(lot.binder_pocket ?? ""));
  const positionChanged = page !== String(lot.binder_page ?? "") || pocket !== String(lot.binder_pocket ?? "");
  const position = positionChanged ? { binder_page: Number(page) || null, binder_pocket: Number(pocket) || null } : {};
  const invalidPosition = (!!page && !/^[1-9]\d{0,3}$/.test(page)) || (!!pocket && !/^[1-9]\d{0,2}$/.test(pocket));
  const [notes, setNotes] = useState(lot.notes);
  const [labelText, setLabelText] = useState((lot.labels || []).join(", "));
  const [forTrade, setForTrade] = useState(!!lot.for_trade);
  const labels = labelInput(labelText);
  const labelsChanged = labels.join("\n") !== (lot.labels || []).join("\n");
  const tradeChanged = forTrade !== !!lot.for_trade;
  const was = lot.purchase_price || "";
  const [paid, setPaid] = useState(was);
  const price = priceInput(paid);
  const priceChanged = price !== null && price !== priceInput(was);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<"" | "saved" | "queued">("");
  const [error, setError] = useState<Error | string>("");
  const attempt = useRef({ body: "", key: "" });
  function choose(value: Printing) {
    setPrinting(value);
    if (value.variant && value.finishes.length === 1) setFinish(value.finishes[0]);
    else if (finish !== "unknown" && !value.finishes.includes(finish)) setFinish("");
  }
  async function save() {
    setBusy(true); setError("");
    const data = { ...position, printing_id: printing.id, finish, condition, notes, expected_version: lot.version, ...(priceChanged ? { purchase_price: price || null } : {}), ...(labelsChanged ? { labels } : {}), ...(tradeChanged ? { for_trade: forTrade } : {}) };
    const body = JSON.stringify(data);
    if (attempt.current.body !== body) attempt.current = { body, key: randomId() };
    const changes = [printing.id !== lot.printing.id && `Printing: ${printing.set_code.toUpperCase()} #${printing.collector_number}`, finish !== lot.finish && `Finish: ${finish === "foil" ? foilName(printing) : finishes[finish] || finish}`,
      condition !== lot.condition && `Condition: ${condition === "ungraded" ? "Ungraded" : condition}`, positionChanged && "Binder position changed", notes !== lot.notes && "Notes changed", priceChanged && (price ? `Paid: $${price} each` : "Paid price removed"), labelsChanged && (labels.length ? `Labels: ${labels.join(", ")}` : "Labels removed"), tradeChanged && (forTrade ? "Marked for trade" : "No longer for trade")].filter(Boolean).join(" · ");
    try {
      const result = await send(session, "/api/v1/collection/" + lot.id + "/details", mutation(session, data, attempt.current.key),
        { label: `Edit ${lot.printing.name} in ${lot.binder}`, detail: changes, resource: "lot:" + lot.id, preview: { ...position, finish, condition, notes, ...(priceChanged ? { purchase_price: price || null, market_price: null } : {}), ...(labelsChanged ? { labels } : {}), ...(tradeChanged ? { for_trade: forTrade } : {}) } });
      if (isQueued(result)) { setSaved("queued"); setBusy(false); return; }
      setSaved("saved");
    } catch (e) { setError(e as Error); setBusy(false); return; }
    try { await onSaved(); }
    catch { setError("Your correction was saved. Close and reopen the card to reload its details."); }
    finally { setBusy(false); }
  }
  return <div>
    <p className="fine">Applies to {lot.quantity.toLocaleString()} {lot.quantity === 1 ? "copy" : "copies"} in {lot.binder}. Match the set symbol and collector number printed on your card.</p>
    <fieldset disabled={busy || !!saved} className="card-edit-fields">
      <details onToggle={(e) => setChoosing(e.currentTarget.open)}><summary>Change set, rarity or card</summary>
        <p className="fine">Choose the correct printing below. Its rarity, artwork and price guide update together.</p>
        {choosing && <PrintingPicker initialPrinting={lot.printing} selectedId={printing.id} onSelect={choose} />}
      </details>
      <div className="chosen-printing" aria-label="Selected printing"><span className="eyebrow">Selected printing</span><strong>{printing.variant ? printing.display_name : printing.name}</strong><p>{printing.set_name} ({printing.set_symbol || printing.set_code.toUpperCase()}) · #{printing.collector_number}<br /><span className="rarity-text">{printing.rarity || "Rarity unavailable"}</span> · {printing.language.toUpperCase()}</p></div>
      <label>Card finish<select value={finish} onChange={(e) => setFinish(e.target.value)}>{!finish && <option value="" disabled>Choose a finish</option>}{[...printing.finishes, "unknown"].map((value) => <option key={value} value={value}>{value === "foil" ? foilName(printing) : finishes[value] || value}</option>)}</select></label>
      {!finish && <p className="fine">This printing does not have the previously recorded finish. Choose the finish on your copy.</p>}
      <label>Condition<select value={condition} onChange={(e) => setCondition(e.target.value)}>{["ungraded", "NM", "LP", "MP", "HP", "damaged"].map((value) => <option key={value} value={value}>{value === "ungraded" ? "Ungraded" : value}</option>)}</select></label>
      <label>Paid per copy (optional)<input inputMode="decimal" maxLength={12} placeholder="e.g. 3.50" value={paid} aria-invalid={price === null} onChange={(e) => setPaid(e.target.value)} /></label>
      {price === null && <p className="fine">Enter what you paid for one copy in dollars, like 3.50, or leave it empty.</p>}
      <label>Labels (optional)<input value={labelText} maxLength={280} placeholder="e.g. Signed, Cube" onChange={(e) => setLabelText(e.target.value)} /></label>
      <p className="fine">Your own tags, separated by commas. Find labeled cards with Filters in your collection. Only you see them.</p>
      <label className="checkbox"><input type="checkbox" checked={forTrade} onChange={(e) => setForTrade(e.target.checked)} />Available for trade</label>
      <p className="fine">Friends you share your collection with can list just your cards for trade.</p>
      <div className="form-grid">
        <label>Binder page<input inputMode="numeric" maxLength={4} value={page} onChange={e => setPage(e.target.value)} placeholder="Optional" /></label>
        <label>Pocket<input inputMode="numeric" maxLength={3} value={pocket} onChange={e => setPocket(e.target.value)} placeholder="Optional" /></label>
      </div>
      {invalidPosition && <p role="alert">Enter a page from 1 to 9999 and a pocket from 1 to 999, or leave either blank.</p>}
      <label>Copy notes<textarea rows={3} maxLength={4096} placeholder="Binder page, box divider, or anything useful for finding these copies" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <button type="button" className="button primary" disabled={invalidPosition || !finish || price === null || (!positionChanged && printing.id === lot.printing.id && finish === lot.finish && condition === lot.condition && notes === lot.notes && !priceChanged && !labelsChanged && !tradeChanged)} onClick={() => void save()}>{busy ? "Saving…" : saved === "queued" ? "Queued" : saved ? "Saved" : "Save card details"}</button>
    </fieldset>
    {saved === "queued" && <p className="message success" role="status">{queuedNotice}</p>}
    {error && <ErrorNotice error={error} onDismiss={() => setError("")} />}
  </div>;
}

export default function CardEditor(props: { lot: Lot; session: Session; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return <details className="card-editor" onToggle={(e) => setOpen(e.currentTarget.open)}><summary>Edit card details</summary>{open && <Editor {...props} />}</details>;
}
