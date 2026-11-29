/** The agent icon catalogue version this build draws (Hath's `AGENT_ICON_CATALOGUE_VERSION`). */
export const AGENT_ICON_VERSION = 1;

/**
 * Every icon key an agent may choose, in the order Hath's `GET /icons` serves them: a checked-in copy of
 * Hath's `AGENT_ICONS`. Keys are only added, never renamed or removed; a new key ships here (with its glyph in
 * `agentGlyphs.ts`) before it ships there, so the app never receives a key it cannot draw.
 */
export const AGENT_ICON_KEYS = [
  "briefcase",
  "building",
  "handshake",
  "chart",
  "target",
  "trophy",
  "megaphone",
  "graduation-cap",
  "book",
  "notebook",
  "flask",
  "calculator",
  "globe",
  "music",
  "palette",
  "leaf",
  "dollar",
  "wallet",
  "credit-card",
  "bank",
  "heart",
  "heart-pulse",
  "pill",
  "dumbbell",
  "stethoscope",
  "brain",
  "bed",
  "fork-knife",
  "house",
  "lightbulb",
  "key",
  "lock",
  "shield",
  "wrench",
  "gear",
  "cart",
  "gift",
  "calendar",
  "clock",
  "envelope",
  "chat",
  "phone",
  "camera",
  "film",
  "gamepad",
  "plane",
  "car",
  "map",
  "suitcase",
  "compass",
  "code",
  "terminal",
  "server",
  "database",
  "rocket",
  "bug",
  "puzzle",
  "cloud",
  "sparkles",
  "person",
  "people",
  "star",
  "flag",
  "folder",
  "document",
  "magnifier",
  "checklist",
  "inbox",
  "paw",
  "sun",
  "flame",
  "bolt",
  "scale",
] as const;

/** One catalogue key. */
export type AgentIconKey = (typeof AGENT_ICON_KEYS)[number];

/** Whether `icon` is a key of the catalogue this build draws. */
export function isAgentIconKey(icon: string): icon is AgentIconKey {
  return (AGENT_ICON_KEYS as readonly string[]).includes(icon);
}

/** What Hath's served catalogue holds that this build cannot draw: its keys this build lacks, and whether its version is newer than the copy checked in. Both empty and false when this build covers it. */
export function catalogueGap(served: { version: number; icons: string[] }): { missing: string[]; newer: boolean } {
  return { missing: served.icons.filter((key) => !isAgentIconKey(key)), newer: served.version > AGENT_ICON_VERSION };
}
