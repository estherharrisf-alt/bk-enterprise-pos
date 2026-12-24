"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Flashlight, FlashlightOff, Keyboard, RefreshCw, X } from "lucide-react";
import { createRepeatGuard, normaliseCode } from "@/lib/domain/scan";
import { Button, TextInput, cx } from "@/components/ui";
import { loadDetector, type Detector } from "./detector";

export interface ScanFeedback {
  tone: "ok" | "warn" | "bad";
  message: string;
  /** Close the scanner after this code (single-scan screens). */
  done?: boolean;
  /** Optional follow-up shown under the message, e.g. "Create this product". */
  action?: { label: string; onClick: () => void };
}

type Status = { kind: "starting" } | { kind: "live" } | { kind: "error"; message: string };

const SCAN_EVERY_MS = 140;

function cameraError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Camera access was refused. Allow the camera for this site in the browser settings, or type the code below.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No camera was found on this device. Type the code below.";
  if (name === "NotReadableError")
    return "The camera is busy in another app. Close it and try again, or type the code below.";
  return "The camera could not be started. Type the code below.";
}

/** A short confirmation beep, made in the browser (no sound file). */
function beep(ctxRef: { current: AudioContext | null }, ok: boolean) {
  try {
    ctxRef.current ??= new AudioContext();
    const ctx = ctxRef.current;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 1320 : 330;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (ok ? 0.09 : 0.2));
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.22);
  } catch {
    // Sound is a nicety; ignore if unavailable.
  }
  navigator.vibrate?.(ok ? 50 : [60, 60, 60]);
}

/**
 * Camera barcode scanner. `onCode` decides what a code means and returns the
 * message to show; with `continuous` the scanner stays open for the next item.
 */
export function ScannerDialog({
  open,
  onClose,
  onCode,
  title = "Scan a barcode",
  hint = "Hold the barcode inside the frame.",
  continuous = false,
}: {
  open: boolean;
  onClose: () => void;
  onCode: (code: string) => ScanFeedback | Promise<ScanFeedback>;
  title?: string;
  hint?: string;
  continuous?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const guardRef = useRef(createRepeatGuard());
  const onCodeRef = useRef(onCode);
  const titleId = useId();
  const manualId = useId();
  const [status, setStatus] = useState<Status>({ kind: "starting" });
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [torch, setTorch] = useState<{ available: boolean; on: boolean }>({
    available: false,
    on: false,
  });
  const [manual, setManual] = useState("");
  const [showManual, setShowManual] = useState(false);

  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  // Open and close the native dialog.
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  /** Close and forget this session's messages, so the next opening starts clean. */
  const close = useCallback(() => {
    setFeedback(null);
    setShowManual(false);
    setManual("");
    guardRef.current = createRepeatGuard();
    onClose();
  }, [onClose]);

  const handle = useCallback(
    async (raw: string, fromCamera: boolean) => {
      const code = normaliseCode(raw);
      if (!code) return;
      if (fromCamera && !guardRef.current(code, performance.now())) return;
      const result = await onCodeRef.current(code);
      beep(audioRef, result.tone === "ok");
      setFeedback(result);
      if (result.done) close();
    },
    [close],
  );

  // Camera and scan loop, while open and the page is visible.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let detector: Detector | null = null;
    let busy = false;

    const stop = () => {
      clearTimeout(timer);
      for (const t of streamRef.current?.getTracks() ?? []) t.stop();
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    const tick = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      if (detector && video && video.readyState >= 2 && !busy && !document.hidden) {
        busy = true;
        try {
          const found = await detector.detect(video);
          if (!cancelled && found[0]?.rawValue) await handle(found[0].rawValue, true);
        } catch {
          // A frame that cannot be read is normal; keep going.
        } finally {
          busy = false;
        }
      }
      timer = setTimeout(tick, SCAN_EVERY_MS);
    };

    const start = async () => {
      setStatus({ kind: "starting" });
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setStatus({
          kind: "error",
          message:
            "The camera needs a secure (https) address and a browser that allows camera access. Type the code below.",
        });
        setShowManual(true);
        return;
      }
      try {
        const [stream, d] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: facing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          }),
          loadDetector(),
        ]);
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        detector = d;
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
        setTorch({ available: !!caps.torch, on: false });
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play().catch(() => undefined);
        setStatus({ kind: "live" });
        tick();
      } catch (e) {
        if (cancelled) return;
        setStatus({ kind: "error", message: cameraError(e) });
        setShowManual(true);
      }
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else if (!streamRef.current) start();
    };

    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [open, facing, handle]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const on = !torch.on;
    try {
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      setTorch({ available: true, on });
    } catch {
      setTorch({ available: false, on: false });
    }
  }

  function submitManual(e: FormEvent) {
    e.preventDefault();
    const code = manual;
    setManual("");
    void handle(code, false);
  }

  const toneClass =
    feedback?.tone === "ok"
      ? "bg-ok-bg text-ok"
      : feedback?.tone === "warn"
        ? "bg-warn-bg text-warn"
        : "bg-bad-bg text-bad";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClose={() => open && close()}
      className="m-0 h-dvh max-h-none w-full max-w-none border-0 bg-canvas p-0 text-fg backdrop:bg-black/70 sm:m-auto sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] sm:max-w-lg sm:rounded-2xl sm:border sm:border-line"
    >
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
            <h2 id={titleId} className="m-0 text-base font-semibold">
              {title}
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close scanner"
              className="grid size-11 place-items-center rounded-lg text-muted hover:bg-raised hover:text-fg"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden bg-black sm:aspect-[4/3] sm:flex-none">
            {/* The live picture; muted + playsInline so phones play it inline without sound. */}
            <video
              ref={videoRef}
              muted
              playsInline
              aria-label="Camera view"
              className="absolute inset-0 size-full object-cover"
            />
            {status.kind === "live" && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 grid place-items-center"
              >
                <div className="relative h-[38%] w-[78%] rounded-2xl shadow-[0_0_0_200vmax_rgb(0_0_0/0.45)] ring-2 ring-gold">
                  <div className="absolute inset-x-4 top-1/2 h-0.5 -translate-y-1/2 bg-gold/80 motion-safe:animate-pulse" />
                </div>
              </div>
            )}
            {status.kind === "starting" && (
              <p className="absolute inset-0 m-0 grid place-items-center p-6 text-center text-sm text-white/80">
                Starting the camera…
              </p>
            )}
            {status.kind === "error" && (
              <p
                role="alert"
                className="absolute inset-0 m-0 grid place-items-center p-6 text-center text-sm text-white"
              >
                {status.message}
              </p>
            )}
            {status.kind === "live" && (
              <div className="absolute right-3 bottom-3 flex gap-2">
                {torch.available && (
                  <button
                    type="button"
                    onClick={toggleTorch}
                    aria-pressed={torch.on}
                    aria-label={torch.on ? "Turn torch off" : "Turn torch on"}
                    className="grid size-11 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
                  >
                    {torch.on ? (
                      <FlashlightOff className="size-5" aria-hidden />
                    ) : (
                      <Flashlight className="size-5" aria-hidden />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
                  aria-label="Switch camera"
                  className="grid size-11 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <RefreshCw className="size-5" aria-hidden />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3 p-4">
            <div aria-live="polite" className="min-h-11">
              {feedback ? (
                <div
                  className={cx("flex flex-col gap-2 rounded-xl px-3 py-2.5 text-sm", toneClass)}
                >
                  <span className="font-semibold">{feedback.message}</span>
                  {feedback.action && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="self-start"
                      onClick={feedback.action.onClick}
                    >
                      {feedback.action.label}
                    </Button>
                  )}
                </div>
              ) : (
                <p className="m-0 text-sm text-muted">
                  {hint}
                  {continuous ? " Each item is added as soon as it is read." : ""}
                </p>
              )}
            </div>

            {showManual ? (
              <form onSubmit={submitManual} className="flex gap-2">
                <label htmlFor={manualId} className="sr-only">
                  Barcode or SKU
                </label>
                <TextInput
                  id={manualId}
                  value={manual}
                  onChange={(e) => setManual(e.target.value)}
                  placeholder="Type the barcode or SKU"
                  autoComplete="off"
                  inputMode="text"
                  className="flex-1"
                />
                <Button type="submit" variant="gold" disabled={!manual.trim()}>
                  Use code
                </Button>
              </form>
            ) : (
              <Button variant="ghost" className="self-start" onClick={() => setShowManual(true)}>
                <Keyboard className="size-4" aria-hidden />
                Type the code instead
              </Button>
            )}

            {continuous && (
              <Button variant="outline" onClick={close}>
                Done scanning
              </Button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

/** Camera button that opens the scanner; hidden where no camera API exists at all. */
export function ScanButton({
  onClick,
  label = "Scan with camera",
  className,
  compact,
}: {
  onClick: () => void;
  label?: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <Button
      variant="outline"
      onClick={onClick}
      aria-label={compact ? label : undefined}
      title={label}
      className={cx(compact && "px-0 w-11", className)}
    >
      <ScanIcon />
      {!compact && label}
    </Button>
  );
}

function ScanIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
      <path d="M7 8v8M10 8v8M13 8v8M16 8v8" />
    </svg>
  );
}
