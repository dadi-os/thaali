/** How the vault shows when and by whom an item was last used. */

import { formatAgeSpan, formatClock, formatDay, formatRelativeAge } from "../../shared/lib/ux/time";
import type { ChaaviItem, ChaaviLastUsed, ChaaviUsedHow } from "../../types/chaavi";

/** An item unused this long (or never) counts as stale, for cleanup. */
export const STALE_MS = 90 * 24 * 60 * 60 * 1000;

/** How the list is ordered: by name, by most recent use, or by longest unused first. */
export type ListOrder = "name" | "recent" | "idle";

const ACTORS: Record<string, string> = { "browser-helper": "Browser helper", "terminal-helper": "Terminal helper", thaali: "Thaali", khisso: "Khisso", "khisso-autofill": "Khisso AutoFill", "khisso-sync": "Khisso sync" };

const HOW: Record<ChaaviUsedHow, string> = {
  reveal: "revealed",
  totp: "one-time code",
  login: "signed in",
  card: "card filled",
  passkey: "passkey",
  secret: "secret read",
  autofill: "filled",
  copy: "copied",
};

/** Who used it, in words: a helper's agent id and the actor prefix are dropped; Khisso's own fill is "Khisso AutoFill". */
export function actorLabel(used: ChaaviLastUsed): string {
  if (used.by === null) {
    return "Unknown";
  }
  if (used.by === "khisso" && used.how === "autofill") {
    return "Khisso AutoFill";
  }
  return ACTORS[used.by.split(":")[0]!] ?? used.by;
}

/** What the use did, in a word or two ("signed in", "copied"). */
export function howLabel(how: ChaaviUsedHow): string {
  return HOW[how];
}

/** Whether an item has gone unused for {@link STALE_MS} or has never been used. */
export function isStale(item: ChaaviItem, now: number): boolean {
  return item.lastUsed === null || now - Date.parse(item.lastUsed.at) > STALE_MS;
}

/** The compact age a list row ends with ("3h", "2mo"), or "Never". */
export function usedShort(item: ChaaviItem, now: number): string {
  return item.lastUsed === null ? "Never" : formatAgeSpan(now - Date.parse(item.lastUsed.at));
}

/** The detail's line: "3h ago · Browser helper · signed in", or "Never used". */
export function usedLine(used: ChaaviLastUsed | null, now: number): string {
  return used === null ? "Never used" : `${formatRelativeAge(used.at, now)} · ${actorLabel(used)} · ${howLabel(used.how)}`;
}

/** The exact moment of the last use, for a tooltip. */
export function usedExact(used: ChaaviLastUsed): string {
  return `${formatDay(used.at)}, ${formatClock(used.at)}`;
}

/** The items in `order`; never-used items come last when recent, first when idle (the likeliest to clear out). */
export function orderItems(items: ChaaviItem[], order: ListOrder): ChaaviItem[] {
  const byName = (a: ChaaviItem, b: ChaaviItem) => a.name.localeCompare(b.name);
  if (order === "name") {
    return [...items].sort(byName);
  }
  const at = (item: ChaaviItem) => (item.lastUsed === null ? null : Date.parse(item.lastUsed.at));
  return [...items].sort((a, b) => {
    const x = at(a);
    const y = at(b);
    if (x === y) {
      return byName(a, b);
    }
    if (x === null) {
      return order === "recent" ? 1 : -1;
    }
    if (y === null) {
      return order === "recent" ? -1 : 1;
    }
    return order === "recent" ? y - x : x - y;
  });
}
