import { useEffect, useState, type RefObject } from "react";
import { onMotionChange, reducedMotion } from "./motion";

type Orientation = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };

export default function FoilTilt({ grid }: { grid: RefObject<HTMLUListElement | null> }) {
  const [enabled, setEnabled] = useState(false);
  const [reduced, setReduced] = useState(reducedMotion);
  const [message, setMessage] = useState("");
  useEffect(() => onMotionChange(() => setReduced(reducedMotion())), []);
  useEffect(() => {
    if (reduced) setEnabled(false);
    const target = grid.current;
    if (!enabled || reduced || !target) return;
    let frame = 0, x = 50, y = 50;
    let baseline: { beta: number; gamma: number } | undefined;
    const clamp = (n: number) => Math.max(0, Math.min(100, n));
    const change = (e: DeviceOrientationEvent) => {
      if (document.hidden || e.beta == null || e.gamma == null) return;
      baseline ||= { beta: e.beta, gamma: e.gamma };
      x = clamp(50 + (e.gamma - baseline.gamma) * 2);
      y = clamp(50 + (e.beta - baseline.beta) * 2);
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        target.style.setProperty("--foil-x", x + "%");
        target.style.setProperty("--foil-y", y + "%");
        target.dataset.tilt = "on";
      });
    };
    const timeout = window.setTimeout(() => {
      if (!baseline) { setEnabled(false); setMessage("No motion detected. Tap a foil for its reflection."); }
    }, 5000);
    window.addEventListener("deviceorientation", change, { passive: true });
    return () => {
      window.removeEventListener("deviceorientation", change);
      cancelAnimationFrame(frame); clearTimeout(timeout);
      delete target.dataset.tilt;
      target.style.removeProperty("--foil-x"); target.style.removeProperty("--foil-y");
    };
  }, [grid, enabled, reduced]);
  if (reduced || !window.isSecureContext || typeof DeviceOrientationEvent === "undefined") return null;
  async function toggle() {
    setMessage("");
    if (enabled) { setEnabled(false); return; }
    try {
      const sensor = DeviceOrientationEvent as Orientation;
      if (!sensor.requestPermission || await sensor.requestPermission() === "granted") {
        setEnabled(true); return;
      }
    } catch { /* The tap reflection remains available without the sensor. */ }
    setMessage("Motion access unavailable. Tap a foil for its reflection.");
  }
  return <><button type="button" className="filter-chip" aria-pressed={enabled} onClick={() => void toggle()}>Tilt foils</button>
    {message && <span role="status" className="fine">{message}</span>}</>;
}
