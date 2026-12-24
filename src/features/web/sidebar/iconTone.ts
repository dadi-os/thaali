import { useEffect, useState } from "react";

/** Mean luminance (0..1) of an icon's opaque pixels below which a glyph is too dark to read on the dark sidebar. */
export const DARK_BELOW = 0.32;
/** Share of an icon's pixels that are opaque above which it brings its own background (a filled square), so it needs none from us. */
export const FILLED_ABOVE = 0.85;
/** A pixel counts as opaque from this alpha (0..255). */
const OPAQUE_FROM = 128;

/**
 * Whether an icon is a dark glyph on a transparent ground (GitHub's mark, a black wordmark): the mean luminance of its opaque pixels is low and it does not fill its square. Full-colour icons,
 * light glyphs and icons with their own filled background are not dark. `rgba` is the canvas's pixel data.
 */
export function isDarkGlyph(rgba: ArrayLike<number>): boolean {
  let opaque = 0;
  let sum = 0;
  const total = Math.floor(rgba.length / 4);
  for (let at = 0; at < total; at++) {
    if (rgba[at * 4 + 3]! >= OPAQUE_FROM) {
      opaque++;
      sum += (0.2126 * rgba[at * 4]! + 0.7152 * rgba[at * 4 + 1]! + 0.0722 * rgba[at * 4 + 2]!) / 255;
    }
  }
  return opaque > 0 && opaque / total <= FILLED_ABOVE && sum / opaque < DARK_BELOW;
}

const tones = new Map<string, boolean>();
const pending = new Map<string, Promise<boolean>>();

/** Reads the icon at `url` once and says whether it is a dark glyph; the answer is kept per address. An icon that cannot be read (no bytes, no decoder) is not dark: it is drawn as it is. */
export function readIconTone(url: string): Promise<boolean> {
  const known = tones.get(url);
  if (known !== undefined) {
    return Promise.resolve(known);
  }
  let reading = pending.get(url);
  if (reading === undefined) {
    reading = sample(url)
      .catch(() => false)
      .then((dark) => {
        tones.set(url, dark);
        pending.delete(url);
        return dark;
      });
    pending.set(url, reading);
  }
  return reading;
}

async function sample(url: string): Promise<boolean> {
  if (url === "" || typeof Image !== "function" || typeof fetch !== "function") {
    return false;
  }
  const response = await fetch(url);
  const source = URL.createObjectURL(await response.blob());
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) {
      return false;
    }
    context.drawImage(image, 0, 0, size, size);
    return isDarkGlyph(context.getImageData(0, 0, size, size).data);
  } finally {
    URL.revokeObjectURL(source);
  }
}

/** Whether the icon at `url` (when it has shown) is a dark glyph; false until it has been read. */
export function useDarkGlyph(url: string | null, shown: boolean): boolean {
  const [dark, setDark] = useState<{ url: string; dark: boolean } | null>(() => (url !== null && tones.has(url) ? { url, dark: tones.get(url)! } : null));
  useEffect(() => {
    if (url === null || !shown) {
      return undefined;
    }
    let current = true;
    void readIconTone(url).then((value) => current && setDark({ url, dark: value }));
    return () => {
      current = false;
    };
  }, [url, shown]);
  return url !== null && dark?.url === url && dark.dark;
}
