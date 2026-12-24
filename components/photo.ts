"use client";

import { MAX_PHOTO_CHARS } from "@/lib/data/ops";

const SIDE = 600;

async function decode(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if ("createImageBitmap" in window) return createImageBitmap(file);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Turns a picked picture into a small square JPEG data URL (centre-cropped to
 * 600 × 600, white behind transparent areas), small enough to keep on the device.
 */
export async function toProductPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose a picture file (JPEG or PNG).");
  let img: Awaited<ReturnType<typeof decode>>;
  try {
    img = await decode(file);
  } catch {
    throw new Error("That picture could not be opened. Try a JPEG or PNG.");
  }
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement("canvas");
  canvas.width = SIDE;
  canvas.height = SIDE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot resize pictures.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, SIDE, SIDE);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  for (let q = 0.85; q >= 0.4; q -= 0.15) {
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length <= MAX_PHOTO_CHARS) return url;
  }
  throw new Error("That picture is too detailed to store. Try a simpler photo.");
}
