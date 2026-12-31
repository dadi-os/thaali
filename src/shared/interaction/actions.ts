import type { IconName } from "../ui/Icon";

/** One thing a person can do to an object, declared once and drawn as a context menu row, a `...` menu row or a shortcut. */
export type Action = {
  /** Stable id, so a shortcut or a test can name the action. */
  id: string;
  /** What the row says, as a verb: "Mark done", "Open thread". */
  label: string;
  /** One line that explains the row, shown as its tooltip. */
  detail?: string;
  /** The action's glyph: what it is drawn as in a menu's strip when it is {@link Action.quick}, and on a button that offers it outside a menu. */
  icon: IconName;
  /**
   * The action is one of the menu's common ones and is drawn as a glyph in the strip along its top, not as a row of words. Only for a verb in
   * {@link STRIP_ORDER} carrying that glyph, never a destructive one, and one per glyph in a menu; see {@link splitStrip}.
   */
  quick?: boolean;
  /** The key combination that runs it, such as "mod+k"; said in its tooltip. */
  shortcut?: string;
  /** Drawn in the error tone and kept apart from the safe actions. */
  destructive?: boolean;
  /** When set, the row is shown but cannot run, and this says why. */
  disabledReason?: string;
  /** The row shows a check: the current choice of a few. */
  selected?: boolean;
  /** A count at the row's end, in tabular figures, for a choice that narrows to that many. */
  count?: number;
  /**
   * Something that cannot be taken back asks once, in its own row: the first press arms it (the row tints and says this),
   * the second runs it. "Press again to delete", with `detail` under it saying what is lost.
   */
  confirm?: string;
  /** The menu stays open after the row is chosen, for a menu of toggles. */
  keepOpen?: boolean;
  /** Runs the action. A rejected promise reaches the person as a toast. */
  run: () => void | Promise<void>;
};

/** A menu's contents: actions in order, with `"separator"` between groups. */
export type ActionList = ReadonlyArray<Action | "separator">;

/** Drop separators that open the list, close it or repeat, so a group that came out empty leaves no stray line. */
export function tidyActions(list: ActionList): ActionList {
  const out: Array<Action | "separator"> = [];
  for (const entry of list) {
    if (entry === "separator" && (out.length === 0 || out[out.length - 1] === "separator")) {
      continue;
    }
    out.push(entry);
  }
  if (out[out.length - 1] === "separator") {
    out.pop();
  }
  return out;
}

/**
 * The glyphs a menu's strip may hold, in the order they stand in every menu: going back and forth, reloading, the clipboard, a link, a download, renaming,
 * adding, revealing, finding, replying, closing. The same action is the same glyph in the same place wherever it appears.
 */
export const STRIP_ORDER: readonly IconName[] = ["back", "chevron", "retry", "scissors", "copy", "clipboard", "link", "download", "pencil", "plus", "eye", "search", "reply", "close"];

/**
 * Divide a menu into its strip of glyphs and its rows of words. The strip takes the {@link Action.quick} actions in {@link STRIP_ORDER}; a destructive
 * action, a second one with a glyph already taken, or a glyph outside the order stays a row, and a menu with fewer than two quick actions has no strip.
 * Two groups of one row each that the strip left next to each other join, unless one of them is destructive.
 */
export function splitStrip(list: ActionList): { strip: Action[]; rows: ActionList } {
  const strip: Action[] = [];
  for (const entry of list) {
    if (entry !== "separator" && entry.quick === true && entry.destructive !== true && STRIP_ORDER.includes(entry.icon) && !strip.some((taken) => taken.icon === entry.icon)) {
      strip.push(entry);
    }
  }
  if (strip.length < 2) {
    return { strip: [], rows: tidyActions(list) };
  }
  strip.sort((a, b) => STRIP_ORDER.indexOf(a.icon) - STRIP_ORDER.indexOf(b.icon));
  const groups: Action[][] = [[]];
  for (const entry of list) {
    if (entry === "separator") {
      groups.push([]);
    } else if (!strip.includes(entry)) {
      groups[groups.length - 1]!.push(entry);
    }
  }
  const rows: Array<Action | "separator"> = [];
  let last: Action[] = [];
  for (const group of groups) {
    if (group.length === 0) {
      continue;
    }
    const joins: boolean = last.length === 1 && group.length === 1 && last[0]!.destructive !== true && group[0]!.destructive !== true;
    if (last.length > 0 && !joins) {
      rows.push("separator");
    }
    rows.push(...group);
    last = joins ? [...last, ...group] : group;
  }
  return { strip, rows };
}
