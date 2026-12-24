import { useEffect } from "react";
import { logLine } from "../lib/log";

/** Events inside {@link WINDOW_MS} that make a burst: a screen that redraws this often is what Ankur sees as a flash. */
const BURST = 8;
const WINDOW_MS = 500;
const KEY = "thaali.diagnostics";

const counts = new Map<string, number>();
let recent: { at: number; cause: string }[] = [];
let outline = typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1";

/**
 * Records one thing that can make the screen flash (a region mounting, a tree replaced, an event that changed state) and writes it to the log as `ui_flash`.
 * More than {@link BURST} within {@link WINDOW_MS} also writes one `flash_burst` line naming the causes. It is on in every build: idle, nothing calls it.
 */
export function flash(cause: string, detail = ""): void {
  counts.set(cause, (counts.get(cause) ?? 0) + 1);
  const now = performance.now();
  recent = recent.filter((entry) => now - entry.at < WINDOW_MS);
  recent.push({ at: now, cause });
  logLine("info", detail === "" ? cause : `${cause} ${detail}`, "ui_flash");
  if (recent.length === BURST) {
    const tally = new Map<string, number>();
    recent.forEach((entry) => tally.set(entry.cause, (tally.get(entry.cause) ?? 0) + 1));
    logLine("warn", `${BURST} events in ${WINDOW_MS} ms: ${[...tally].map(([name, n]) => `${name} x${n}`).join(", ")}`, "flash_burst");
  }
}

/** How many times each cause was recorded since launch (or the last reset). */
export function flashCounts(): Record<string, number> {
  return Object.fromEntries(counts);
}

/** Starts the counts again, for a measurement. */
export function resetFlashCounts(): void {
  counts.clear();
  recent = [];
}

/** Whether Help > Diagnostics is on: regions that remount are outlined for a moment. */
export function diagnosticsOn(): boolean {
  return outline;
}

/** Turns the outline on or off, and keeps the choice between launches. Returns the new state. */
export function toggleDiagnostics(): boolean {
  outline = !outline;
  localStorage.setItem(KEY, outline ? "1" : "0");
  return outline;
}

/** Records a region of the app mounting and unmounting as `mount:<name>` and `unmount:<name>`; with diagnostics on, an element marked `data-region="<name>"` is outlined as it appears. */
export function useMountFlash(name: string): void {
  useEffect(() => {
    flash(`mount:${name}`);
    if (outline) {
      const found = document.querySelectorAll<HTMLElement>(`[data-region="${name}"]`);
      const marked = found[found.length - 1];
      marked?.setAttribute("data-flash", "");
      window.setTimeout(() => marked?.removeAttribute("data-flash"), 700);
    }
    return () => flash(`unmount:${name}`);
  }, [name]);
}

/** Runs `work` and logs how long it took as `tab_timing`, so opening, closing and switching can be measured from the log. */
export async function timed<T>(op: string, work: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await work();
  } finally {
    logLine("info", `${op} ${Math.round(performance.now() - start)} ms`, "tab_timing");
  }
}

const switching = new Map<string, number>();

/** A tab is about to be shown; {@link endSwitch} logs how long until its page was up. */
export function startSwitch(tab: string): void {
  switching.set(tab, performance.now());
  drawn.delete(tab);
}

const drawn = new Set<string>();

/**
 * The slot has drawn something of the tab chosen (`picture`: its kept picture, `waiting`: its mark and progress): logs `tab_content <ms> <kind>` once per
 * {@link startSwitch}, the time from the click to the first of the new tab on screen. The page itself follows as `tab_switch`.
 */
export function markContent(tab: string, kind: "picture" | "waiting"): void {
  const start = switching.get(tab);
  if (start !== undefined && !drawn.has(tab)) {
    drawn.add(tab);
    logLine("info", `tab_content ${Math.round(performance.now() - start)} ms ${kind}`, "tab_timing");
  }
}

/** The tab's page is on screen: logs `tab_switch <ms> <kind>` once per {@link startSwitch}; `kind` says whether the page was running (`warm`) or had to load (`cold`). */
export function endSwitch(tab: string, kind = ""): void {
  const start = switching.get(tab);
  if (start !== undefined) {
    switching.delete(tab);
    logLine("info", `tab_switch ${Math.round(performance.now() - start)} ms${kind === "" ? "" : ` ${kind}`}`, "tab_timing");
  }
}
