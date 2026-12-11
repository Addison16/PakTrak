import { useEffect, useState } from "react";
import { providers, money, request, type Printing, type PriceSource } from "./api";

type Overview = { copies: number; priced: number; provider: PriceSource; amount: string | null;
  recent: Printing[]; automatic: number; corrected: number };

export default function CollectionOverview({ waiting, open }: { waiting: number; open: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [data, setData] = useState<Overview>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    setError("");
    void request<Overview>("/api/v1/collection/overview", { signal: controller.signal })
      .then(setData).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [expanded]);
  return <details className="home-overview" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>Collection snapshot{waiting > 0 && <span> · {waiting} {waiting === 1 ? "batch" : "batches"} to review</span>}</summary>
    {waiting > 0 && <button className="text-button" onClick={open}>Review unfinished scans →</button>}
    {error ? <p role="alert">{error}</p> : !data ? <p>Checking your collection…</p> : <>
      <div className="snapshot-totals">
        <div><strong>{money(data.amount)}</strong>{providers[data.provider]} · {data.priced} of {data.copies} copies priced</div>
        <div><strong>{data.automatic ? `${Math.round(1000 * data.corrected / data.automatic)} per 1,000` : "—"}</strong>
          {data.corrected} of {data.automatic} retained auto-imports now use a different printing</div>
      </div>
      {data.recent.length > 0 && <><h3>Recent pulls</h3><ul>{data.recent.map((card, index) => <li key={index}>
        {card.image_url && <img loading="lazy" src={card.image_url} alt="" />}
        <span>{card.name}<small>{card.set_code.toUpperCase()} · #{card.collector_number}</small></span>
      </li>)}</ul></>}
    </>}
  </details>;
}
