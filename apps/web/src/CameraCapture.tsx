import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { cameraError, capturePhoto, stillCamera, type CameraAdjustments, type CameraCapabilities, type CameraSettings } from "./camera";
import "./camera.css";
import type { Session } from "./api";
import { randomId } from "./randomId";
import { checkpointSheet, forgetSheet, type PendingSheet, type ScanDefaults } from "./pendingPhoto";
import { sendSheet, DuplicateSheet, PreviousBatch, temporaryFailure } from "./SheetRecovery";
import { useNavigationGuard } from "./navigation";
import { reducedMotion } from "./motion";
import { CAPTURE_GAPS, captureArea, cardOutline, DEFAULT_CAPTURE_GAP, SHEET_CARDS, Sheet, Watcher, type Look } from "./continuousScan";

type Photo = { file: File; url: string; source: "still" | "frame" };
type CameraChoice = { id: string; label: string };
const cameraPreference = "paktrak.camera-device";
function preferredCamera() {
  try { return localStorage.getItem(cameraPreference) || ""; } catch { return ""; }
}
function rememberCamera(id: string) {
  try { if (id) localStorage.setItem(cameraPreference, id); else localStorage.removeItem(cameraPreference); } catch { /* Private browsing may disable storage. */ }
}
type Mode = "photo" | "continuous";
const modePreference = "paktrak.camera-mode";
function preferredMode(): Mode {
  try { return localStorage.getItem(modePreference) === "continuous" ? "continuous" : "photo"; } catch { return "photo"; }
}
function rememberMode(mode: Mode) {
  try { localStorage.setItem(modePreference, mode); } catch { /* Private browsing may disable storage. */ }
}
const gapPreference = "paktrak.continuous-wait";
function preferredGap() {
  try { const saved = Number(localStorage.getItem(gapPreference)); return CAPTURE_GAPS.includes(saved) ? saved : DEFAULT_CAPTURE_GAP; } catch { return DEFAULT_CAPTURE_GAP; }
}
function rememberGap(gap: number) {
  try { localStorage.setItem(gapPreference, String(gap)); } catch { /* Private browsing may disable storage. */ }
}
const secondsLabel = (gap: number) => `${Number((gap / 1000).toFixed(1))} s`;
const cardsLabel = (count: number) => `${count} ${count === 1 ? "card" : "cards"}`;
const batchesLabel = (count: number) => `${count} ${count === 1 ? "batch" : "batches"}`;
function roundedCard(area: { x: number; y: number; width: number; height: number }) {
  const r = area.width * .045, { x, y, width: w, height: h } = area;
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}
type Props = {
  progress: number | null; uploadError: string;
  onClose: () => void; onNativeCamera: () => void; onChoosePhoto: () => void;
  session: Session; initialContinuous: boolean; priceOnly?: boolean;
  destination: ScanDefaults & { targetDeck?: string; collect?: boolean };
  onUpload: (file: File, next?: boolean) => Promise<boolean>;
  onCapture?: (file: File) => Promise<void>; onDiscard?: () => Promise<void>;
  // Continuous scanning ends here once every captured card has been sent.
  onFinish?: (cards: number) => void;
};

export default function CameraCapture({ session, destination, initialContinuous, priceOnly = false, progress, uploadError, onClose, onNativeCamera, onChoosePhoto, onUpload, onCapture, onDiscard, onFinish }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const cameraSelect = useRef<HTMLSelectElement>(null);
  const focusCameraChoice = useRef(false);
  const stream = useRef<MediaStream | null>(null);
  const stop = useRef<() => void>(() => {});
  const generation = useRef(0);
  const capturing = useRef(false);
  const captureSequence = useRef(0);
  const submitting = useRef(false);
  // Set while this component closes its own dialog, so the close event is not treated as a browser-initiated close.
  const closing = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<"opening" | "live" | "paused" | "error">("opening");
  const [error, setError] = useState("");
  const [controlsError, setControlsError] = useState("");
  const [capabilities, setCapabilities] = useState<CameraCapabilities>({});
  const [settings, setSettings] = useState<CameraSettings>({});
  const [deviceId, setDeviceId] = useState(preferredCamera);
  const [cameras, setCameras] = useState<CameraChoice[]>([]);
  const [cameraList, setCameraList] = useState<"loading" | "ready" | "unavailable">("loading");
  const [cameraNotice, setCameraNotice] = useState("");
  const [activeCameraLabel, setActiveCameraLabel] = useState("");
  const [adjusting, setAdjusting] = useState(false);
  const [hasStillCamera, setHasStillCamera] = useState(false);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [guides, setGuides] = useState(false);
  const [taking, setTaking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [attemptedUpload, setAttemptedUpload] = useState(false);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [photoSize, setPhotoSize] = useState({ width: 0, height: 0 });
  const [enlarged, setEnlarged] = useState(false);
  const [uploaded, setUploaded] = useState(0);
  // After "take another", the saved photo shrinks away toward the bottom while the camera reopens.
  const [dropping, setDropping] = useState<string | null>(null);
  // Continuous scanning: captured cards wait on a sheet, full sheets wait in
  // the outbox. Checkpoint both so recovery can resume with the same request keys.
  const [mode, setMode] = useState<Mode>(() => initialContinuous ? "continuous" : preferredMode());
  const sheet = useRef<Sheet | null>(null);
  const watcher = useRef<Watcher | null>(null);
  const outbox = useRef<PendingSheet[]>([]);
  const sheetKey = useRef("");
  const [storageWarning, setStorageWarning] = useState(false);
  function pauseForStorage() {
    setStorageWarning(true);
    setWatching(false);
  }
  const [retryDelay, setRetryDelay] = useState(0);
  const [failure, setFailure] = useState<Error | null>(null);
  const account = useRef(session); account.current = session;
  const sending = useRef(false);
  const finishing = useRef(false);
  const preview = useRef<HTMLCanvasElement>(null);
  const finish_ = useRef(onFinish); finish_.current = onFinish;
  const close_ = useRef(onClose); close_.current = onClose;
  const [captured, setCaptured] = useState(0);
  const [onSheet, setOnSheet] = useState(0);
  const [queuedCards, setQueuedCards] = useState(0);
  const [sentCards, setSentCards] = useState(0);
  const [sentSheets, setSentSheets] = useState(0);
  const [sendingNow, setSendingNow] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const [finishingNow, setFinishingNow] = useState(false);
  const [watching, setWatching] = useState(true);
  const [look, setLook] = useState<Look | null>(null);
  // The shortest wait between automatic captures, remembered on this device.
  const [gap, setGap] = useState(preferredGap);
  useEffect(() => { if (watcher.current) watcher.current.gap = gap; }, [gap]);
  const [flash, setFlash] = useState(0);
  const sentTotal = useRef(0);
  const unsentCards = () => (sheet.current?.count || 0) + outbox.current.reduce((total, item) => total + item.cards, 0);
  const unsent = onSheet + queuedCards;
  const continuous = !priceOnly && mode === "continuous";
  const discardPrompt = priceOnly ? "Discard this photo before checking its price?" : "Discard this photo? It hasn't finished uploading to your batches.";
  useEffect(() => () => { sheet.current?.release(); watcher.current?.release(); }, []);
  // Captured cards live only in this page until they're uploaded.
  useEffect(() => {
    if (!unsent && !sendingNow) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsent > 0 || sendingNow]);
  useEffect(() => { if (!dropping) return; const timer = window.setTimeout(() => setDropping(null), 700); return () => { clearTimeout(timer); URL.revokeObjectURL(dropping); }; }, [dropping]);

  useNavigationGuard((from, to) => {
    if (from.overlay !== "camera" || to.overlay === "camera") return true;
    if (submitting.current || capturing.current || sending.current) return false;
    const waiting = unsentCards();
    if (waiting) {
      if (!window.confirm(discardCardsMessage(waiting))) return false;
      dropUnsent(); return true;
    }
    if (!photo) return true;
    if (!window.confirm(discardPrompt)) return false;
    void onDiscard?.();
    return true;
  });

  useEffect(() => {
    const element = dialog.current!;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const bodyOverflow = document.body.style.overflow, rootOverflow = document.documentElement.style.overflow, rootGutter = document.documentElement.style.scrollbarGutter;
    element.showModal(); heading.current?.focus();
    document.body.style.overflow = "hidden"; document.documentElement.style.overflow = "hidden";
    // The camera fills the screen, so give it the scrollbar space too.
    document.documentElement.style.scrollbarGutter = "auto";
    return () => {
      closing.current = true; element.close(); stop.current();
      document.body.style.overflow = bodyOverflow; document.documentElement.style.overflow = rootOverflow; document.documentElement.style.scrollbarGutter = rootGutter;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (!photo) return;
    heading.current?.focus();
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => { URL.revokeObjectURL(photo.url); window.removeEventListener("beforeunload", warn); };
  }, [photo]);

  useEffect(() => {
    if (phase === "live" && focusCameraChoice.current) {
      cameraSelect.current?.focus({ preventScroll: true }); focusCameraChoice.current = false;
    }
  }, [phase]);

  useEffect(() => {
    if (photo) return;
    let cancelled = false;
    let owned: MediaStream | null = null;
    let timer: number | undefined;
    let listRequest = 0;
    const element = video.current!;
    const devices = navigator.mediaDevices;
    const teardown = () => {
      cancelled = true; generation.current += 1;
      window.clearTimeout(timer);
      element.pause();
      owned?.getTracks().forEach((track) => { track.onended = null; track.onmute = null; track.onunmute = null; track.stop(); });
      if (stream.current === owned) stream.current = null;
      element.srcObject = null;
    };
    stop.current = teardown;
    const pause = () => {
      teardown(); captureSequence.current += 1; setPhase("paused"); setTaking(false); capturing.current = false; setAdjusting(false);
    };
    const visibility = () => { if (document.hidden) pause(); };
    async function refreshCameras() {
      if (cancelled || !owned) return;
      const request = ++listRequest;
      try {
        const available = await devices.enumerateDevices();
        if (cancelled || request !== listRequest) return;
        const unique = [...new Map(available.filter((device) => device.kind === "videoinput" && device.deviceId).map((device) => [device.deviceId, device])).values()];
        const labels = unique.map((device, index) => device.label.trim() || `Camera ${index + 1}`);
        setCameras(unique.map((device, index) => ({ id: device.deviceId, label: labels.filter((label) => label === labels[index]).length > 1 ? `${labels[index]} (${index + 1})` : labels[index] })));
        setCameraList("ready");
      } catch { if (!cancelled && request === listRequest) setCameraList("unavailable"); }
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", pause);
    devices?.addEventListener("devicechange", refreshCameras);
    setPhase("opening"); setError(""); setControlsError(""); setCapabilities({}); setSettings({}); setHasStillCamera(false); setAdjusting(false); setDimensions({ width: 0, height: 0 }); setCameraList("loading");
    if (!focusCameraChoice.current) heading.current?.focus({ preventScroll: true });
    async function open() {
      if (document.hidden) { pause(); return; }
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError("The in-app camera needs a supported browser and an HTTPS connection. You can still use Phone camera or choose a saved photo.");
        setPhase("error"); return;
      }
      try {
        owned = await devices.getUserMedia({ audio: false, video: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } }),
          width: { ideal: 4096 }, height: { ideal: 3072 }, frameRate: { ideal: 24, max: 30 },
        } });
        if (cancelled) { owned.getTracks().forEach((track) => track.stop()); return; }
        stream.current = owned;
        const track = owned.getVideoTracks()[0];
        if (!track) throw new Error("No video track.");
        const actual = track.getSettings();
        if (deviceId && actual.deviceId && actual.deviceId !== deviceId) throw new DOMException("Selected camera was not opened.", "OverconstrainedError");
        setCapabilities(track.getCapabilities?.() || {}); setSettings(actual); setActiveCameraLabel(track.label);
        setHasStillCamera(!!stillCamera(track));
        void refreshCameras();
        track.onended = pause;
        track.onmute = () => { if (!capturing.current) pause(); };
        element.muted = true; element.playsInline = true;
        // Let a newly opened/unhidden video establish its rendering surface
        // before starting playback, including after a photo review on WebKit.
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        if (cancelled) return;
        element.srcObject = owned;
        timer = window.setTimeout(() => {
          if (!cancelled && element.readyState < 2) {
            teardown(); setPhase("error"); setError("The camera opened without a picture. Try again, or use Phone camera.");
          }
        }, 12000);
        await element.play();
        if (!cancelled && element.readyState >= 2) { setPhase("live"); rememberCamera(deviceId); }
      } catch (reason) {
        if (cancelled) return;
        teardown();
        if (deviceId && (reason instanceof DOMException || reason instanceof Error) && ["NotFoundError", "OverconstrainedError", "NotReadableError", "AbortError"].includes(reason.name)) {
          rememberCamera(""); setDeviceId(""); setCameraNotice("That camera isn't available right now. Switched to Automatic; check the preview before taking your photo.");
        } else { setError(cameraError(reason)); setPhase("error"); }
      }
    }
    // Defer one microtask so React's development StrictMode does not request two cameras.
    void Promise.resolve().then(() => { if (!cancelled) return open(); });
    return () => { teardown(); document.removeEventListener("visibilitychange", visibility); window.removeEventListener("pagehide", pause); devices?.removeEventListener("devicechange", refreshCameras); };
  }, [attempt, photo, deviceId]);

  function chooseCamera(id: string) {
    if (photo || capturing.current || submitting.current || adjusting || phase === "opening" || id === deviceId) return;
    stop.current(); setPhase("opening"); setCameraNotice(""); focusCameraChoice.current = true; setDeviceId(id);
  }

  async function close(action = onClose) {
    if (submitting.current || capturing.current || sending.current) return;
    const waiting = unsentCards();
    if (waiting) {
      if (!window.confirm(discardCardsMessage(waiting))) return;
      dropUnsent();
    }
    if (photo && !window.confirm(discardPrompt)) return;
    if (photo) {
      capturing.current = true; setTaking(true);
      try { await onDiscard?.(); }
      catch { setError("This photo could not be discarded yet. Please try again."); return; }
      finally { capturing.current = false; setTaking(false); }
    }
    stop.current(); action();
  }

  async function retake() {
    if (submitting.current || capturing.current) return;
    capturing.current = true; setTaking(true);
    try { await onDiscard?.(); setPhoto(null); setError(""); setAttemptedUpload(false); }
    catch { setError("This photo could not be discarded yet. Please try again."); }
    finally { capturing.current = false; setTaking(false); }
  }

  function resize() {
    const element = video.current;
    if (element?.videoWidth && element.videoHeight) setDimensions({ width: element.videoWidth, height: element.videoHeight });
  }

  async function take() {
    const track = stream.current?.getVideoTracks()[0], element = video.current;
    if (phase !== "live" || !track || !element || capturing.current || adjusting) return;
    capturing.current = true; setTaking(true); setError("");
    const sequence = ++captureSequence.current;
    const token = generation.current;
    try {
      const result = await capturePhoto(element, track);
      if (token !== generation.current) return;
      stop.current(); setPhotoSize({ width: 0, height: 0 }); setEnlarged(false);
      setPhoto({ ...result, url: URL.createObjectURL(result.file) });
      await onCapture?.(result.file);
    } catch (reason) {
      if (token === generation.current) setError((reason as Error).message);
    } finally { if (sequence === captureSequence.current) { capturing.current = false; setTaking(false); } }
  }

  async function adjust(value: CameraAdjustments) {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || adjusting || taking) return;
    setAdjusting(true); setControlsError("");
    const token = generation.current;
    try {
      await track.applyConstraints({ advanced: [value] });
      if (token !== generation.current) return;
      const actual = track.getSettings() as CameraSettings;
      setSettings(actual);
      if ((value.torch !== undefined && actual.torch !== value.torch) || (value.zoom !== undefined && (actual.zoom === undefined || Math.abs(actual.zoom - value.zoom) > .15))) {
        setControlsError("This camera didn't apply that setting. Try Phone camera for more controls.");
      }
    } catch {
      if (token === generation.current) setControlsError("That setting isn't available right now. Try Phone camera for more controls.");
    } finally { if (token === generation.current) setAdjusting(false); }
  }

  async function upload(next = false) {
    if (!photo || submitting.current) return;
    submitting.current = true; setUploading(true); setAttemptedUpload(true);
    try {
      if (!await onUpload(photo.file, next)) return;
      if (!next) { onClose(); return; }
      if (!reducedMotion()) setDropping(URL.createObjectURL(photo.file));
      setUploaded((count) => count + 1); setPhoto(null); setAttemptedUpload(false); setError("");
    }
    finally { submitting.current = false; setUploading(false); }
  }

  function discardCardsMessage(count: number) {
    return `Discard ${cardsLabel(count)}? ${count === 1 ? "It hasn't" : "They haven't"} been sent to your batches yet.`;
  }
  function dropUnsent() {
    for (const item of outbox.current) void forgetSheet(item.owner, item.key);
    if (sheetKey.current) void forgetSheet(session.owner_id, sheetKey.current);
    sheetKey.current = "";
    sheet.current?.clear(); outbox.current = []; finishing.current = false;
    setOnSheet(0); setQueuedCards(0); setFinishingNow(false); setSendFailed(false);
  }
  function chooseMode(next: Mode) {
    if (next === mode || photo || capturing.current || sending.current || unsentCards()) return;
    setMode(next); rememberMode(next); setError(""); setLook(null);
  }

  // Watch the outline a few times a second while continuous scanning is on.
  useEffect(() => {
    if (!continuous || phase !== "live" || !watching || photo || finishingNow) { setLook(null); return; }
    const element = video.current!;
    let stopped = false, timer = 0;
    try { watcher.current ||= new Watcher(gap); } catch { return; }
    const tick = () => {
      if (stopped) return;
      if (!capturing.current && !document.hidden) {
        const result = watcher.current!.look(element);
        if (result) {
          setLook((current) => current && current.present === result.look.present && current.still === result.look.still && current.waiting === result.look.waiting ? current : result.look);
          if (result.capture) void captureCard();
        }
      }
      timer = window.setTimeout(tick, 110);
    };
    timer = window.setTimeout(tick, 300);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [continuous, phase, watching, photo, finishingNow]);

  async function captureCard() {
    const element = video.current, track = stream.current?.getVideoTracks()[0];
    if (!element || !track || capturing.current || finishing.current) return;
    if (track.readyState !== "live" || track.muted || element.readyState < 2 || !element.videoWidth) return;
    capturing.current = true; setTaking(true); setError("");
    try {
      const target = sheet.current ||= new Sheet();
      // A full sheet whose photo couldn't be made yet goes first, so no card lands outside it.
      if (target.full) await sealSheet();
      const tile = await target.add(element);
      watcher.current?.remember(element);
      if (!target.full) {
        try { await saveSheet(target, false); }
        catch { pauseForStorage(); await forgetSheet(session.owner_id, sheetKey.current); }
      }
      if (preview.current) target.preview(tile, preview.current);
      setCaptured((count) => count + 1); setOnSheet(target.count); setFlash((count) => count + 1);
      try { navigator.vibrate?.(12); } catch { /* Not every browser allows a short buzz. */ }
      if (target.full) await sealSheet();
    } catch (reason) { setError((reason as Error).message); }
    finally { capturing.current = false; setTaking(false); }
  }

  async function saveSheet(target: Sheet, sealed: boolean) {
    const file = await target.photo();
    sheetKey.current ||= randomId();
    const item: PendingSheet = { ...destination, owner: session.owner_id, key: sheetKey.current,
      savedAt: Date.now(), file, sealed, cards: target.count, guide: true };
    if (!await checkpointSheet(item)) {
      pauseForStorage();
      // Never offer an outdated partial sheet if the newer bytes couldn't be saved.
      await forgetSheet(item.owner, item.key);
    }
    return item;
  }

  async function undo() {
    const target = sheet.current;
    if (!target?.count || capturing.current || finishing.current) return;
    capturing.current = true; setTaking(true);
    try {
      target.undo(preview.current);
      setCaptured(count => count - 1); setOnSheet(target.count);
      if (target.count) await saveSheet(target, false);
      else if (sheetKey.current) await forgetSheet(session.owner_id, sheetKey.current);
    } catch { pauseForStorage(); await forgetSheet(session.owner_id, sheetKey.current); }
    finally { capturing.current = false; setTaking(false); }
  }

  useEffect(() => {
    if (!sendFailed || !retryDelay) return;
    const retry = () => void send();
    const timer = window.setTimeout(retry, retryDelay);
    window.addEventListener("online", retry);
    return () => { clearTimeout(timer); window.removeEventListener("online", retry); };
  }, [sendFailed, retryDelay]);

  // Turns the cards on the sheet into one photo and queues it for upload.
  async function sealSheet() {
    const target = sheet.current;
    if (!target?.count) return;
    const item = await saveSheet(target, true);
    sheetKey.current = "";
    target.clear(); setOnSheet(0);
    outbox.current.push(item); setQueuedCards((count) => count + item.cards);
    if (!sendFailed) void send();
  }

  async function send(confirmDuplicate = false) {
    if (sending.current) return;
    sending.current = true; setSendingNow(true); setSendFailed(false);
    try {
      while (outbox.current.length) {
        const next = outbox.current[0];
        try { await sendSheet(account.current, next, confirmDuplicate); }
        catch (reason) {
          setFailure(reason as Error);
          setRetryDelay(delay => temporaryFailure(reason) ? Math.min((delay || 2500) * 2, 60000) : 0);
          setSendFailed(true);
          return;
        }
        confirmDuplicate = false;
        setFailure(null); setRetryDelay(0);
        outbox.current.shift(); sentTotal.current += next.cards;
        setQueuedCards((count) => Math.max(0, count - next.cards)); setSentCards((count) => count + next.cards); setSentSheets((count) => count + 1);
      }
    } finally { sending.current = false; setSendingNow(false); }
    if (finishing.current && !outbox.current.length && !sheet.current?.count) done();
  }

  function done() {
    finishing.current = false; stop.current();
    const finish = finish_.current;
    if (finish) finish(sentTotal.current); else close_.current();
  }

  async function finish() {
    if (finishing.current || capturing.current) return;
    finishing.current = true; setFinishingNow(true); setError("");
    try { await sealSheet(); }
    catch (reason) { finishing.current = false; setFinishingNow(false); setError((reason as Error).message); return; }
    if (!outbox.current.length && !sending.current) done();
  }

  function keepScanning() {
    if (sending.current) return;
    finishing.current = false; setFinishingNow(false);
  }

  const ready = phase === "live" && dimensions.width > 0;
  const zoom = capabilities.zoom;
  const zoomStops = zoom && zoom.min > 0 && zoom.max > zoom.min ? [...new Set([zoom.min, 1, 2, 3].filter((value) => value >= zoom.min && value <= zoom.max).map((value) => Math.min(zoom.max, zoom.min + Math.round((value - zoom.min) / (zoom.step || .1)) * (zoom.step || .1))))] : [];
  const w = dimensions.width || 4, h = dimensions.height || 3;

  // Chromium's close watcher may close the dialog outright on a repeated Escape without a cancelable cancel event.
  // Keep the dialog open while a photo is pending or work is in progress; otherwise tear down like close().
  function closedByBrowser() {
    if (closing.current) return;
    const element = dialog.current;
    if (photo || capturing.current || submitting.current || sending.current || unsentCards()) { if (element && !element.open) element.showModal(); return; }
    stop.current(); onClose();
  }

  return <dialog ref={dialog} className="camera-dialog" aria-labelledby="camera-title" onCancel={(event) => { event.preventDefault(); void close(); }} onClose={closedByBrowser}>
    <header className="camera-heading">
      <div><span className="eyebrow">{priceOnly ? "PRICE CHECK" : "PAKTRAK CAMERA"} · {destination.game === "pokemon" ? "Pokémon" : destination.game === "yugioh" ? "Yu-Gi-Oh!" : "Magic"}</span><h2 ref={heading} tabIndex={-1} id="camera-title">{photo ? "Check your photo" : priceOnly ? "Center one card in the outline." : continuous ? "Scan cards one at a time." : "Make every card clear."}</h2></div>
      <button type="button" className="menu-close" aria-label="Close camera" disabled={uploading || taking} onClick={() => void close()}><Icon name="close" /></button>
    </header>
    <div className="camera-stage">
      {dropping && <img className="camera-drop" src={dropping} alt="" aria-hidden="true" />}
      <video ref={video} hidden={!!photo} autoPlay muted playsInline aria-label="Live camera preview" onResize={resize} onLoadedData={resize} onPlaying={() => {
        if (stream.current?.active) { resize(); setPhase("live"); }
      }} />
      {photo ? <div className="camera-photo-scroll" data-enlarged={enlarged || undefined} tabIndex={0} role="region" aria-label="Captured photo. Enlarge to check card text.">
        <img src={photo.url} alt="Your captured cards" onLoad={(event) => setPhotoSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} onError={() => setError("This photo couldn't be previewed. Retake it or use Phone camera.")} />
      </div> : <>
        {ready && guides && <svg className="camera-guides" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <path className="camera-guide-thirds" d={`M${w / 3} 0V${h}M${2 * w / 3} 0V${h}M0 ${h / 3}H${w}M0 ${2 * h / 3}H${w}`} />
          <path d={`M${.12 * w} ${.035 * h}H${.035 * w}V${.12 * h}M${.88 * w} ${.035 * h}H${.965 * w}V${.12 * h}M${.035 * w} ${.88 * h}V${.965 * h}H${.12 * w}M${.88 * w} ${.965 * h}H${.965 * w}V${.88 * h}`} />
        </svg>}
        {ready && (continuous || priceOnly) && (() => {
          const outline = cardOutline(captureArea(w, h)), card = roundedCard(outline);
          return <svg className="camera-outline" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" data-state={!watching || finishingNow ? "paused" : look?.present ? look.waiting ? "captured" : "found" : "empty"}>
            <path className="camera-outline-shade" fillRule="evenodd" d={`M0 0H${w}V${h}H0Z${card}`} />
            <path className="camera-outline-card" d={card} />
            {flash > 0 && <path key={flash} className="camera-outline-flash" d={card} />}
          </svg>;
        })()}
        {!photo && !priceOnly && <div className="camera-mode" role="group" aria-label="Capture mode">
          <button type="button" aria-pressed={!continuous} disabled={taking || sendingNow || unsent > 0} onClick={() => chooseMode("photo")}>Photo</button>
          <button type="button" aria-pressed={continuous} disabled={taking || adjusting} onClick={() => chooseMode("continuous")}>Continuous</button>
        </div>}
        {continuous && <canvas ref={preview} className="camera-last-card" width={126} height={176} hidden={!onSheet || phase !== "live"} aria-hidden="true" />}
        {phase !== "live" && <div className="camera-placeholder" role="status"><Icon name="camera" /><h3>{phase === "opening" ? "Opening your camera…" : phase === "paused" ? "Camera paused" : "Use another capture option"}</h3><p>{phase === "opening" ? "Allow camera access when your browser asks. Your microphone stays off." : phase === "paused" ? "Resume when you're ready to take a photo." : error}</p>
          {phase !== "opening" && <button className="button secondary" onClick={() => setAttempt((value) => value + 1)}>{phase === "paused" ? "Resume camera" : "Try again"}</button>}
        </div>}
      </>}
    </div>
    <div className="camera-controls">
      {continuous && !photo ? <div className="camera-copy camera-copy-continuous">
        <div className="capture-meter">
          <div className="capture-steps" aria-label={`${onSheet} of ${SHEET_CARDS} slots filled`} role="img">
            {Array.from({ length: SHEET_CARDS }, (_, index) => <i key={index} data-filled={index < onSheet || undefined} />)}
          </div>
          <span>{unsent} {storageWarning ? "waiting" : "local"} · {sentCards} accepted</span>
          {onSheet > 0 && <button type="button" className="text-button" disabled={taking || finishingNow} onClick={() => void undo()}>Undo last</button>}
        </div>
        {storageWarning && <span role="alert">Recovery storage full or unavailable. Finish sending before taking more cards.</span>}
        <strong role="status">{captured ? `${cardsLabel(captured)} captured` : "Cards are captured when they settle in the outline."}</strong>
        <p>{finishingNow ? (sendingNow ? `Sending ${cardsLabel(unsent)} to Batches${progress === null ? "" : ` · ${progress}%`}…` : sendFailed ? "Waiting to send" : "Getting your cards ready…")
          : phase !== "live" ? `Every ${SHEET_CARDS} cards are sent together as one batch.`
          : !watching ? "Paused. Resume when the next card is ready."
          : taking ? "Capturing…"
          : !look ? "Watching the outline…"
          : !look.present ? "Line up the card edges with the outline."
          : look.waiting ? "Captured. Swap in the next card."
          : look.still ? "Hold still…" : "Hold the card still."}</p>
        {(sentSheets > 0 || sendingNow) && !finishingNow && <p>{sendingNow ? `Sending ${batchesLabel(Math.max(1, Math.ceil(queuedCards / SHEET_CARDS)))}${progress === null ? "" : ` · ${progress}%`}…` : `${cardsLabel(sentCards)} sent as ${batchesLabel(sentSheets)}.`}{onSheet ? ` ${onSheet} of ${SHEET_CARDS} on the next batch.` : ""}</p>}
      </div> : <div className="camera-copy">
        <strong>{photo ? "Check the edges, text and reflections." : priceOnly ? "Price only · Nothing will be added to your collection." : uploaded ? `${uploaded} ${uploaded === 1 ? "photo" : "photos"} saved as batches. Ready for the next one.` : "Keep every edge in view. Leave space between cards."}</strong>
        <p>{photo ? `${photoSize.width ? `${photoSize.width} × ${photoSize.height} · ` : ""}${uploading ? "Uploading" : "Awaiting upload"}` : ready ? `${dimensions.width} × ${dimensions.height} live view · Hold steady` : "Your photo is uploaded only after you confirm it."}</p>
      </div>}
      {error && phase !== "error" && <p className="camera-feedback" role="alert">{error}</p>}
      {controlsError && <p className="camera-feedback" role="status">{controlsError}</p>}
      {photo ? <>
        <button className="text-button camera-inspect" aria-pressed={enlarged} onClick={() => setEnlarged(!enlarged)}>{enlarged ? "Show whole photo" : "Enlarge to check details"}</button>
        {uploadError && attemptedUpload && !uploading && <p className="camera-feedback" role="alert">{uploadError} Your captured photo is kept here so you can retry.</p>}
        {photoSize.width * photoSize.height > 60_000_000 && <p className="camera-feedback" role="alert">This photo is larger than the 60-megapixel limit. Use Phone camera and select a smaller photo size.</p>}
        {uploading && <div className="camera-upload" role="status"><p>{progress === null ? "Waiting for server acceptance…" : `Uploading ${progress}%…`} Keep this page open.</p>{progress !== null && <progress value={progress} max={100} aria-label="Camera photo upload progress" />}</div>}
        <div className="camera-review-actions"><button className="button secondary" disabled={uploading || taking} onClick={() => void retake()}>Retake</button><button className="button primary" disabled={uploading || taking || !photoSize.width || photoSize.width * photoSize.height > 60_000_000} onClick={() => void upload()}>{uploading ? "Uploading…" : priceOnly ? "Check price" : "Upload & scan"}<Icon name="arrow" /></button></div>
        {!priceOnly && <button className="text-button camera-next" disabled={uploading || taking || !photoSize.width || photoSize.width * photoSize.height > 60_000_000} onClick={() => void upload(true)}>Upload & take another photo</button>}
      </> : <>
        {(cameras.length > 0 || deviceId) && <div className="camera-device">
          <label htmlFor="camera-device">Camera</label>
          <select ref={cameraSelect} id="camera-device" aria-describedby="camera-device-help" value={deviceId} disabled={phase === "opening" || taking || adjusting} onChange={(event) => chooseCamera(event.target.value)}>
            <option value="">Automatic · rear camera</option>
            {deviceId && !cameras.some((camera) => camera.id === deviceId) && <option value={deviceId}>{activeCameraLabel || "Saved camera"}</option>}
            {cameras.map((camera) => <option key={camera.id} value={camera.id}>{camera.label}</option>)}
          </select>
          <p id="camera-device-help">{cameraList !== "ready" ? "Your choice is remembered on this device." : cameras.length > 1 ? "Compare lenses for clearer card text. Your choice is remembered on this device." : "Only one camera is available here. Phone camera may offer more lenses."}</p>
          {ready && !deviceId && activeCameraLabel && <span className="camera-current">Using {activeCameraLabel}</span>}
        </div>}
        {cameraList === "unavailable" && <p className="camera-feedback" role="status">Camera choices couldn't be loaded. You can keep taking photos, or use Phone camera for more lens options.</p>}
        {cameraNotice && <p className="camera-feedback" role="status">{cameraNotice}</p>}
        {ready && (capabilities.torch || zoomStops.length > 1 || continuous) && <div className="camera-adjustments">
          {continuous && <button className="camera-option" title="Wait between automatic captures" aria-label={`Wait ${secondsLabel(gap)} between captures. Tap to change.`} disabled={finishingNow} onClick={() => {
            const next = CAPTURE_GAPS[(CAPTURE_GAPS.indexOf(gap) + 1) % CAPTURE_GAPS.length];
            setGap(next); rememberGap(next);
          }}><Icon name="timer" />Wait {secondsLabel(gap)}</button>}
          {capabilities.torch && <button className="camera-option" aria-pressed={settings.torch === true} disabled={taking || adjusting} onClick={() => void adjust({ torch: !settings.torch })}><Icon name="light" />Light {settings.torch ? "on" : "off"}</button>}
          {zoomStops.length > 1 && <div className="camera-zoom" role="group" aria-label="Camera zoom">{zoomStops.map((value) => <button key={value} className="camera-option" aria-label={`Zoom ${Number(value.toFixed(1))}×`} aria-pressed={Math.abs((settings.zoom ?? zoom!.min) - value) < .05} disabled={taking || adjusting} onClick={() => void adjust({ zoom: value })}>{Number(value.toFixed(1))}×</button>)}</div>}
        </div>}
        {continuous ? <>
          {sendFailed && <div className="camera-feedback" role="alert"><p>{failure?.message || "Your cards couldn't be sent."} Your captured cards are kept here.{retryDelay > 0 && " Retrying automatically."}</p>
            {failure instanceof DuplicateSheet && <PreviousBatch id={failure.previous} />}
            <div className="camera-retry"><button className="button secondary" disabled={sendingNow} onClick={() => void send(failure instanceof DuplicateSheet)}>{failure instanceof DuplicateSheet ? "Send duplicate anyway" : "Try again"}</button>{finishingNow && <button className="text-button" disabled={sendingNow} onClick={keepScanning}>Keep scanning</button>}</div>
          </div>}
          <div className="camera-shutter-row">
            <button className="camera-side-control" aria-pressed={!watching} disabled={finishingNow || storageWarning} onClick={() => setWatching(!watching)}><Icon name={watching ? "pause" : "play"} />{watching ? "Pause" : "Resume"}</button>
            <button className="camera-shutter" aria-label="Capture card now" disabled={!ready || taking || adjusting || finishingNow || storageWarning} onClick={() => void captureCard()}><span>{taking ? "…" : <Icon name="camera" />}</span></button>
            <button className="camera-side-control" disabled={taking || sendingNow} onClick={() => void close(onChoosePhoto)}><Icon name="image" />Library</button>
          </div>
          {(captured > 0 || unsent > 0) && <button className="button primary camera-finish" disabled={taking || finishingNow || (unsent === 0 && sentSheets === 0)} onClick={() => void finish()}>{finishingNow ? "Sending your cards…" : unsent ? `Finish and send ${cardsLabel(unsent)}` : "Finish and open Batches"}<Icon name="arrow" /></button>}
        </> : <div className="camera-shutter-row">
          <button className="camera-side-control" aria-pressed={guides} onClick={() => setGuides(!guides)}><Icon name="frame" />Guides</button>
          <button className="camera-shutter" aria-label="Capture photo" disabled={!ready || taking || adjusting} onClick={() => void take()}><span>{taking ? "…" : <Icon name="camera" />}</span></button>
          <button className="camera-side-control" disabled={taking} onClick={() => void close(onChoosePhoto)}><Icon name="image" />Library</button>
        </div>}
      </>}
      {!(continuous && !photo) && <div className="camera-native"><button className="text-button" disabled={uploading || taking} onClick={() => void close(onNativeCamera)}><Icon name="camera" />Phone camera <Icon name="arrow" /></button><p>{photo?.source === "frame" ? "This is a live-view photo. Use Phone camera for more detail." : !priceOnly && !photo && !hasStillCamera ? "For full-resolution photos and large batches." : "More camera options and full-resolution photos."}</p></div>}
    </div>
  </dialog>;
}
