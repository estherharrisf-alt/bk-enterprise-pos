"use client";

/**
 * Barcode reading. Uses the browser's own barcode detector where it exists and
 * reads tag barcodes (Chrome on Android, some desktops); everywhere else, notably
 * iPhone and iPad, a ZXing WebAssembly decoder. The decoder's engine is served
 * by this app from /zxing/ (copied in at build time), never from a CDN, and is
 * only downloaded the first time someone opens the scanner.
 */

export interface Detected {
  rawValue: string;
  format: string;
}

export interface Detector {
  kind: "native" | "zxing";
  detect(source: CanvasImageSource): Promise<Detected[]>;
}

/** Tag barcodes (EAN/UPC), Code 128 and 39 (tags, our receipts), QR (labels). */
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"];

interface NativeDetectorCtor {
  new (opts: { formats: string[] }): { detect(s: CanvasImageSource): Promise<Detected[]> };
  getSupportedFormats(): Promise<string[]>;
}

let loading: Promise<Detector> | null = null;

async function load(): Promise<Detector> {
  const Native = (window as unknown as { BarcodeDetector?: NativeDetectorCtor }).BarcodeDetector;
  if (Native) {
    try {
      const supported = await Native.getSupportedFormats();
      const formats = FORMATS.filter((f) => supported.includes(f));
      if (formats.includes("ean_13") && formats.includes("code_128")) {
        const d = new Native({ formats });
        return { kind: "native", detect: (s) => d.detect(s) };
      }
    } catch {
      // Fall through to the WebAssembly decoder.
    }
  }
  const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
  await prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith(".wasm") ? `/zxing/${path}` : prefix + path,
    },
    fireImmediately: true,
  });
  const d = new BarcodeDetector({ formats: FORMATS as never });
  return {
    kind: "zxing",
    detect: async (s) =>
      (await d.detect(s as never)).map((b) => ({ rawValue: b.rawValue, format: b.format })),
  };
}

/** The shared detector, created once. A failed load is retried next time. */
export function loadDetector(): Promise<Detector> {
  loading ??= load().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
