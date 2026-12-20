import { snapshotCache } from "../../../shared/desktop/browser";
import { logLine } from "../../../shared/lib/log";

/** The last picture of each tab's page, kept so the slot can show the page on the frame the tab is chosen and a layer can stand in for the native view without asking the engine first. */
const pictures = new Map<string, string>();
/** Most pictures held at once: a picture is a full-size image, and this Mac has 8 GB. */
const MAX_PICTURES = 8;

/** The newest picture of `tab`'s page, or undefined for a tab not seen yet. */
export function snapshotOf(tab: string): string | undefined {
  return pictures.get(tab);
}

/** Keeps `picture` as the newest of `tab`; the picture least recently kept goes when too many are held. */
export function rememberSnapshot(tab: string, picture: string): void {
  pictures.delete(tab);
  pictures.set(tab, picture);
  while (pictures.size > MAX_PICTURES) {
    const oldest = pictures.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    pictures.delete(oldest);
  }
}

/** Forgets a tab's picture, in memory and on disk, for a tab that is gone. */
export function forgetSnapshot(tab: string): void {
  pictures.delete(tab);
  void snapshotCache.clear([tab]).catch(() => undefined);
}

/** Forgets the pictures of several tabs at once: a workspace that was removed. */
export function forgetSnapshots(tabs: string[]): void {
  tabs.forEach((tab) => pictures.delete(tab));
  if (tabs.length > 0) {
    void snapshotCache.clear(tabs).catch(() => undefined);
  }
}

/** Script that says whether the page holds a password field: such a page's picture is never kept on disk. */
export const SENSITIVE_SCRIPT = "document.querySelector('input[type=password]') !== null";

/** Keeps the picture on disk for the next cold start, unless the page is a sign-in page, whose picture (and any earlier one) is dropped instead. */
export function persistSnapshot(tab: string, picture: string, sensitive: boolean): void {
  const done = sensitive ? snapshotCache.clear([tab]) : snapshotCache.put(tab, picture);
  void done.catch((error) => logLine("warn", `snapshot cache ${tab}: ${String(error)}`));
}

const listeners = new Set<() => void>();
let version = 0;

/** Listens for a picture arriving from disk; returns the unsubscribe function. */
export function subscribeSnapshots(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Changes when a picture is read back from disk. */
export function snapshotVersion(): number {
  return version;
}

/** Reads `tab`'s picture back from disk when none is held, so the slot shows it before the page is up. */
export async function restoreSnapshot(tab: string): Promise<void> {
  if (pictures.has(tab)) {
    return;
  }
  const kept = await snapshotCache.get(tab).catch(() => null);
  if (kept !== null && !pictures.has(tab)) {
    rememberSnapshot(tab, kept);
    version += 1;
    listeners.forEach((listener) => listener());
  }
}

/** How long a picture may be before the page is pictured again while it shows. */
export const REFRESH_MS = 2_000;
