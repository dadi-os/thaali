import { logLine } from "./log";

/** How long launch waits for the mark's face before drawing without it, in ms. */
export const MARK_FONT_WAIT_MS = 2_000;

/** The faces the mark and wordmark are drawn in (the bundled Noto Sans Gujarati, weights 500 and 600). */
const MARK_FACES = ['500 1em "Noto Sans Gujarati"', '600 1em "Noto Sans Gujarati"'] as const;

/**
 * Loads the mark's bundled face before the first paint so the mark never shows in a system fallback (Windows and macOS pick
 * different Gujarati faces), and logs `mark_font_unavailable` when it cannot load, so a platform that falls back is findable in
 * the log. Never throws: the mark still draws, in the fallback.
 */
export async function loadMarkFont(fonts: Pick<FontFaceSet, "load"> | undefined = typeof document === "undefined" ? undefined : document.fonts): Promise<boolean> {
  if (fonts === undefined) {
    return false;
  }
  try {
    const loads = Promise.all(MARK_FACES.map((face) => fonts.load(face, "દાદી")));
    const wait = new Promise<null>((resolve) => setTimeout(() => resolve(null), MARK_FONT_WAIT_MS));
    const result = await Promise.race([loads, wait]);
    if (result === null || result.some((faces) => faces.length === 0)) {
      logLine("warn", "the mark's bundled font did not load in time; the system fallback is drawing it", "mark_font_unavailable");
      return false;
    }
    return true;
  } catch (err) {
    logLine("warn", `the mark's bundled font failed to load (${err instanceof Error ? err.message : String(err)}); the system fallback is drawing it`, "mark_font_unavailable");
    return false;
  }
}
