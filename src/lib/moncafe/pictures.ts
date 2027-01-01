// Pictures the owner adds to a menu item: shrunk in the browser to a small square, so they save with the menu itself.
import { asset } from "@/lib/asset";
import { PICTURE_MAX } from "./menuBook";

export const pictureSrc = (p: string) => (p.startsWith("data:") ? p : asset(`/menu/${p}.webp`));

const SIDE = 160;
export async function shrink(file: File): Promise<string> {
  const bad = new Error("That file couldn’t be opened as a picture. Try a JPG or PNG.");
  const img = await createImageBitmap(file).catch(() => Promise.reject(bad));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw bad;
  // The middle square of the photo, on white where it's see-through.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, SIDE, SIDE);
  const s = Math.min(img.width, img.height);
  ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, SIDE, SIDE);
  img.close();
  // Browsers that can't write webp answer with a much bigger PNG, so those get a JPEG.
  for (const [type, quality] of [["image/webp", 0.85], ["image/jpeg", 0.8], ["image/jpeg", 0.5]] as const) {
    const url = canvas.toDataURL(type, quality);
    if (url.startsWith(`data:${type}`) && url.length <= PICTURE_MAX) return url;
  }
  throw new Error("That picture is too detailed to save. Try another one.");
}
