import type { NasWebTab } from "../../../types/nas";
import { plainOf } from "../kinds";
import type { IconName } from "../../../shared/ui/Icon";
import { familyOf, type FileFamily } from "./fileGlyphs";

/** What a tab mark draws: a primary picture (the icon of its own kind when nothing more specific is known), a kind badge when the primary does not tell the type by itself, and whether it is muted. */
export type MarkPlan = {
  primary: { kind: "favicon"; url: string } | { kind: "file"; family: FileFamily } | { kind: "play" } | { kind: "type"; icon: IconName };
  badge: IconName | null;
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
  const type = { kind: "type", icon: plainOf(tab).icon } as const;
  switch (tab.kind) {
    case "web": {
      const frozen = tab.state === "frozen";
      const url = tab.favicon_url;
      return !frozen && url !== undefined && url !== failedIcon
        ? { primary: { kind: "favicon", url }, badge: null, muted: false }
        : { primary: type, badge: null, muted: frozen };
    }
    case "file": {
      const path = tab.path ?? "";
      const name = path.slice(path.lastIndexOf("/") + 1);
      return path === "" || path.endsWith("/") || name === "" || parked
        ? { primary: type, badge: null, muted: parked }
        : { primary: { kind: "file", family: familyOf(decodeURIComponent(name)) }, badge: null, muted: false };
    }
    case "terminal": {
      const gone = tab.terminal?.alive === false;
      return !parked && !gone && tab.terminal?.busy === true
        ? { primary: { kind: "play" }, badge: "terminal", muted: false }
        : { primary: type, badge: null, muted: parked || gone };
    }
    default:
      return { primary: type, badge: null, muted: false };
  }
}
