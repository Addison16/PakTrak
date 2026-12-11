import { useState } from "react";
import { createPortal } from "react-dom";

export default function LocationLabel({ id, name }: { id: string; name: string }) {
  const [code, setCode] = useState<{ size: number; path: string }>();
  const [error, setError] = useState(false);
  const url = new URL("/", window.location.origin);
  url.hash = "/collection?" + new URLSearchParams({ filters: new URLSearchParams({ binder: id }).toString() });
  async function generate() {
    setError(false);
    try {
      const { create } = await import("qrcode");
      const { modules } = create(url.href, { errorCorrectionLevel: "M" });
      let path = "";
      for (let row = 0; row < modules.size; row++) {
        for (let col = 0; col < modules.size; col++) {
          if (modules.get(row, col)) path += `M${col + 4} ${row + 4}h1v1h-1z`;
        }
      }
      setCode({ size: modules.size + 8, path });
    } catch { setError(true); }
  }
  const label = code && <div className="location-label">
    <svg role="img" aria-label={`QR code for ${name}`} viewBox={`0 0 ${code.size} ${code.size}`} shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="white" /><path d={code.path} fill="black" />
    </svg><strong>{name}</strong><small>PakTrak · {url.host}</small>
  </div>;
  const [printing, setPrinting] = useState(false);
  return <div className="label-tools">
    <button className="text-button" onClick={() => code ? setCode(undefined) : void generate()}>{code ? "Hide label" : "Make QR label"}</button>
    {error && <span role="alert">Couldn’t generate this label. Please retry.</span>}
    {code && <>{label}<p className="fine">Opens this location after sign-in. Use an address your phone can reach.</p>
      <a className="text-button" href={url.href}>Open location</a>
      <button type="button" className="button secondary" onClick={() => {
        setPrinting(true);
        window.addEventListener("afterprint", () => setPrinting(false), { once: true });
        requestAnimationFrame(() => window.print());
      }}>Print label</button>
      {printing && createPortal(<div className="print-location">{label}</div>, document.body)}
    </>}
  </div>;
}
