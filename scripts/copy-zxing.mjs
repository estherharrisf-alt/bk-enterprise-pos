// Copies the barcode decoder's WebAssembly file into public/ so the app serves it
// itself (the library would otherwise fetch it from a public CDN at runtime).
// Fails the build if the file does not match the checksum the decoder expects.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const detector = join(root, "node_modules/barcode-detector");
const src = [
  join(detector, "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm"),
  join(root, "node_modules/zxing-wasm/dist/reader/zxing_reader.wasm"),
].find((f) => existsSync(f));
if (!src) {
  console.error("zxing_reader.wasm not found: run npm install.");
  process.exit(1);
}
const glue = readFileSync(join(detector, "dist/es/zxing-exported.js"), "utf8");
const expected = glue.match(/\b([0-9a-f]{64})\b/g) ?? [];
const actual = createHash("sha256").update(readFileSync(src)).digest("hex");
if (!expected.includes(actual)) {
  console.error(
    `zxing_reader.wasm checksum ${actual} does not match barcode-detector's expected value.`,
  );
  process.exit(1);
}
mkdirSync(join(root, "public/zxing"), { recursive: true });
copyFileSync(src, join(root, "public/zxing/zxing_reader.wasm"));
console.log("Copied zxing_reader.wasm to public/zxing (checksum verified).");
