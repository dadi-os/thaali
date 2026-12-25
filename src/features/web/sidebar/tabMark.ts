import type { NasWebTab } from "../../../types/nas";
import { familyOf, type FileFamily } from "./fileGlyphs";

/** The glyph of a tab's own type, drawn alone when nothing more specific is known, and as the corner badge of a picture that does not tell the type. */
export type TypeGlyph = "browser" | "terminal" | "file" | "session" | "unsupported";

/** What a tab mark draws: a primary picture, a type badge when the primary does not tell the type by itself, and whether it is muted. */
export type MarkPlan = {
  primary: { kind: "favicon"; url: string } | { kind: "file"; family: FileFamily } | { kind: "play" } | { kind: "type"; glyph: TypeGlyph };
  badge: TypeGlyph | null;
  muted: boolean;
};

/**
 * Decides a tab's mark. The primary is the specific picture when there is one: a loaded page's icon, a file's type glyph, a play sign for a shell running something. A site's icon
 * already says web and a file's glyph says file, so only the play sign carries the type (terminal) as a badge at the bottom right. With nothing specific (an unloaded page, a folder, an idle shell, a page without an icon yet) the type glyph is the whole mark at full size, muted when
 * the tab is only a pointer here or its shell is gone.
 * @param parked the tab is closed on this device (a file or terminal tab), so it is only a pointer
 * @param failedIcon an icon address that did not load, which is then treated as absent
 */
export function markPlan(tab: NasWebTab, parked = false, failedIcon: string | null = null): MarkPlan {
  switch (tab.kind) {
    case "web": {
      const frozen = tab.state === "frozen";
      const url = tab.favicon_url;
      return !frozen && url !== undefined && url !== failedIcon
        ? { primary: { kind: "favicon", url }, badge: null, muted: false }
        : { primary: { kind: "type", glyph: "browser" }, badge: null, muted: frozen };
    }
    case "file": {
      const path = tab.path ?? "";
      const name = path.slice(path.lastIndexOf("/") + 1);
      return path === "" || path.endsWith("/") || name === "" || parked
        ? { primary: { kind: "type", glyph: "file" }, badge: null, muted: parked }
        : { primary: { kind: "file", family: familyOf(decodeURIComponent(name)) }, badge: null, muted: false };
    }
    case "terminal": {
      const gone = tab.terminal?.alive === false;
      return !parked && !gone && tab.terminal?.busy === true
        ? { primary: { kind: "play" }, badge: "terminal", muted: false }
        : { primary: { kind: "type", glyph: "terminal" }, badge: null, muted: parked || gone };
    }
    default:
      return { primary: { kind: "type", glyph: tab.kind }, badge: null, muted: false };
  }
}
