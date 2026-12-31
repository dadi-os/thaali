import type { PageMenuAnswer } from "../../../shared/desktop/browser";
import type { Action, ActionList } from "../../../shared/interaction/actions";
import { tidyActions } from "../../../shared/interaction/actions";

/** A right click in a page that the page did not take itself, as the engine reports it (`page_menu.rs`). */
export type PageMenuRequest = {
  id: number;
  tab: string;
  /** The pointer, in the page view's own px. */
  x: number;
  y: number;
  /** The link under the pointer, or "". */
  link: string;
  /** What kind of media is under the pointer: `image`, `video`, `audio`, or something with no rows of its own. */
  media: string;
  /** That media's address, or "". */
  source: string;
  /** Whether the image can be copied. */
  hasImage: boolean;
  selection: string;
  editable: boolean;
  /** What the field can do now, as the engine's edit flags (`EDIT`). */
  edit: number;
  misspelled: string;
  suggestions: string[];
  pageUrl: string;
  /** Whether this build can inspect a page. */
  inspect: boolean;
};

/** The engine's edit flags. */
export const EDIT = { undo: 1, redo: 2, cut: 4, copy: 8, paste: 16, selectAll: 64, rich: 256 } as const;

/** What the menu asks of the viewer it opens in. */
export type PageMenuDeps = {
  /** What a click on nothing in particular offers: history, reload, the address, find, print. A row that cannot run now is passed in disabled, not left out. */
  page: ActionList;
  /** The name of the engine searches go to. */
  searchName: string;
  /** Opens an address in a tab beside this one. */
  open: (url: string) => void;
  /** Copies text and says `said`. */
  copy: (text: string, said: string) => void;
  /** Searches the web for text, in a tab beside this one. */
  search: (text: string) => void;
  /** Has the engine do something to what was clicked. */
  engine: (answer: PageMenuAnswer) => void;
  /** Opens the Chaavi fill list; absent while the page cannot be filled. */
  fill?: () => void;
};

/** How many spelling suggestions are offered, and how much of a selection a row quotes. */
const SUGGESTIONS = 4;
const QUOTE = 24;

const webAddress = (url: string) => /^https?:/i.test(url);

/**
 * The menu of a right click in a page, for what was clicked and nothing else: a link, a picture or a video, selected text, a field, or (none of those) the page.
 * What the target could never do is left out (opening a link that is no web address, plain paste in a plain field); what it only cannot do now (Back with no
 * earlier page, Cut with nothing selected) stays in its place, dimmed, so the menu keeps its shape. The rows are the app's; what only the engine can do (copy a picture, edit a field, fix a word, inspect) is asked of it.
 */
export function pageMenuActions(request: PageMenuRequest, deps: PageMenuDeps): ActionList {
  const can = (flag: number) => (request.edit & flag) !== 0;
  const command = (id: string, label: string, icon: Action["icon"], name: Extract<PageMenuAnswer, { op: "command" }>["command"], enabled = true, shortcut?: string, nothingTo = "Not now", quick = false): Action => ({
    id,
    label,
    icon,
    quick,
    shortcut,
    disabledReason: enabled ? undefined : nothingTo,
    run: () => deps.engine({ op: "command", command: name }),
  });
  const rows: Array<Action | "separator"> = [];

  if (request.link !== "") {
    rows.push(
      ...(webAddress(request.link) ? [{ id: "open-link", label: "Open link beside", icon: "external" as const, run: () => deps.open(request.link) }] : []),
      { id: "copy-link", label: "Copy link address", icon: "link", run: () => deps.copy(request.link, "Link copied") },
      "separator",
    );
  }

  const noun = request.media === "image" ? "image" : request.media === "video" ? "video" : request.media === "audio" ? "audio" : null;
  if (noun !== null) {
    const saved = webAddress(request.source);
    rows.push(
      ...(saved ? [{ id: "open-media", label: `Open ${noun} beside`, icon: "external" as const, run: () => deps.open(request.source) }] : []),
      ...(noun === "image" ? [command("copy-image", "Copy image", "image", "copy_image", request.hasImage, undefined, "The picture has not loaded")] : []),
      ...(request.source === "" ? [] : [{ id: "copy-media-address", label: `Copy ${noun} address`, icon: "link" as const, run: () => deps.copy(request.source, "Address copied") }]),
      ...(saved ? [{ id: "save-media", label: `Save ${noun}`, icon: "download" as const, run: () => deps.engine({ op: "save", url: request.source }) }] : []),
      "separator",
    );
  }

  if (request.editable) {
    rows.push(
      ...request.suggestions.slice(0, SUGGESTIONS).map((word, index): Action => ({ id: `spell-${index}`, label: word, icon: "pencil", detail: `Replace “${request.misspelled}”`, run: () => deps.engine({ op: "replace", word }) })),
      "separator",
      command("undo", "Undo", "back", "undo", can(EDIT.undo), "mod+z", "Nothing to undo"),
      command("redo", "Redo", "retry", "redo", can(EDIT.redo), "mod+shift+z", "Nothing to redo"),
      "separator",
      command("cut", "Cut", "scissors", "cut", can(EDIT.cut), "mod+x", "Nothing is selected", true),
      command("copy", "Copy", "copy", "copy", can(EDIT.copy), "mod+c", "Nothing is selected", true),
      command("paste", "Paste", "clipboard", "paste", can(EDIT.paste), "mod+v", "Nothing to paste", true),
      ...(can(EDIT.rich) ? [command("paste-plain", "Paste as plain text", "doc", "paste_plain", can(EDIT.paste), "mod+shift+v", "Nothing to paste")] : []),
      command("select-all", "Select all", "checklist", "select_all", can(EDIT.selectAll), "mod+a", "Nothing to select"),
      "separator",
      { id: "fill", label: "Fill from Chaavi", icon: "key", shortcut: "mod+\\", disabledReason: deps.fill === undefined ? "The page is not open yet" : undefined, run: () => deps.fill?.() },
      "separator",
    );
  } else if (request.selection.trim() !== "") {
    const text = request.selection.trim().replace(/\s+/g, " ");
    const quoted = text.length > QUOTE ? `${text.slice(0, QUOTE).trimEnd()}…` : text;
    rows.push(
      command("copy", "Copy", "copy", "copy", true, "mod+c"),
      { id: "search", label: `Search ${deps.searchName} for “${quoted}”`, icon: "search", run: () => deps.search(text) },
      "separator",
    );
  }

  if (rows.length === 0) {
    rows.push(...deps.page, ...(webAddress(request.pageUrl) ? [{ id: "save-page", label: "Save page", icon: "download" as const, run: () => deps.engine({ op: "save", url: request.pageUrl }) }] : []), "separator");
  }
  if (request.inspect) {
    rows.push(command("inspect", "Inspect", "code", "inspect"));
  }
  return tidyActions(rows);
}
