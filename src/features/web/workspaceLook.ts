import { ICON_NAMES, AGENT_GLYPH_NAMES, type IconName } from "../../shared/ui/Icon";

/** The CSS colour each palette name Nas may give a workspace draws in; the hues are Thaali's own, so a tint never leaves the palette. */
const TINTS: Record<string, string> = {
  blue: "var(--tide)",
  teal: "var(--web-teal)",
  gray: "var(--ink-faint)",
  green: "var(--sage)",
  red: "var(--late)",
  orange: "var(--clay)",
  yellow: "var(--clay)",
  purple: "var(--web-purple)",
  pink: "var(--web-pink)",
};

/** The colour a workspace's `color` draws in, or null when it has none or names a hue Thaali does not draw (the workspace is then untinted). */
export function tintOf(color: string | undefined): string | null {
  return color === undefined ? null : (TINTS[color] ?? null);
}

/** What marks a workspace: an emoji it chose, an icon of Thaali's set, or the first letter of its name. */
export type WorkspaceGlyph = { kind: "emoji"; text: string } | { kind: "icon"; name: IconName } | { kind: "letter"; text: string };

const KNOWN = new Set<string>([...ICON_NAMES, ...AGENT_GLYPH_NAMES]);

/** The glyph for a workspace's `icon` field: a name in Thaali's icon set draws as that icon, any other non-ASCII text as an emoji, and anything else as the name's first letter. */
export function glyphOf(icon: string | undefined, name: string): WorkspaceGlyph {
  if (icon === "bot") {
    return { kind: "icon", name: "sparkles" };
  }
  if (icon !== undefined && KNOWN.has(icon)) {
    return { kind: "icon", name: icon as IconName };
  }
  if (icon !== undefined && icon !== "" && !/^[\x00-\x7f]+$/.test(icon)) {
    return { kind: "emoji", text: [...icon][0]! };
  }
  return { kind: "letter", text: [...name.trim()][0]?.toUpperCase() ?? "?" };
}
