/**
 * The page's side of the native menu. `menu.json` is the one table of names, nesting and accelerators; Rust builds the menu from it
 * (`src-tauri/src/menu.rs`) and this file reads the same table for the chords. A feature registers what an item does with
 * {@link useMenuAction}; the item is enabled in the menu exactly while a handler is registered and enabled, and its chord runs the
 * same handler, so the menu and the keyboard cannot disagree. Native items (update, disconnect, reload, logs, quit) are not here: they run in Rust.
 */

import { createContext, useContext, useEffect, useRef } from "react";
import table from "./menu.json";
import { isTauriRuntime } from "./runtime";
import { logLine } from "../lib/log";

type MenuDef = { id?: string; accel?: string | { macos: string; other: string }; native?: boolean; items?: MenuDef[]; rows?: { source: string; action: string; empty: string }; predefined?: string; os?: string[] };

/** Every item of the table, flattened, with the menus' own entries (submenus) last in their level. */
function flatten(defs: MenuDef[]): MenuDef[] {
  return defs.flatMap((def) => [def, ...flatten(def.items ?? [])]);
}

/** Every entry of `menu.json`. */
export const MENU_ITEMS: readonly MenuDef[] = flatten(table.menus as MenuDef[]);

/** The ids of the items the page runs (not native, not predefined, not a bare submenu), and the row actions of list submenus. */
export const UI_ACTION_IDS: readonly string[] = [
  ...MENU_ITEMS.filter((def) => def.id !== undefined && def.native !== true && def.items === undefined && def.rows === undefined && def.predefined === undefined).map((def) => def.id!),
  ...MENU_ITEMS.flatMap((def) => (def.rows === undefined ? [] : [def.rows.action])),
];

/** An accelerator as the page's key matcher spells it: `CmdOrCtrl+Shift+T` is `mod+shift+t`, `Ctrl+Tab` is `ctrl+tab`. */
export function chordOf(accel: string): string {
  return accel
    .split("+")
    .map((part) => (part === "CmdOrCtrl" ? "mod" : part.toLowerCase()))
    .join("+");
}

/** Chord of each UI action that has one. */
export const CHORDS: ReadonlyMap<string, string> = new Map(
  MENU_ITEMS.flatMap((def) => (def.id !== undefined && def.native !== true && typeof def.accel === "string" ? [[def.id, chordOf(def.accel)] as const] : [])),
);

/** The chord of Edit ▸ Undo. A page decides for itself whether to hand it back, so it is not among `PAGE_CHORDS`. */
export const UNDO_CHORD = "mod+z";

/**
 * Whether the app takes the key chord `combo` while the keyboard is in a terminal (`inTerminal`) or anywhere else. A shell lives on Up/Down, Tab and the Ctrl keys (Ctrl-R, Ctrl-C, Ctrl-W, Ctrl-F, Ctrl-L),
 * so in a terminal the app keeps only the chords that cannot be a shell key: on a Mac every Command chord and Control-Tab, Control-backtick; elsewhere, where `mod` is Ctrl itself, only the chords that add Shift or Alt.
 */
export function appOwnsChord(combo: string, inTerminal: boolean, mac: boolean): boolean {
  if (!inTerminal) {
    return true;
  }
  const parts = combo.split("+");
  const key = parts[parts.length - 1]!;
  if (key === "tab" || key === "`") {
    return true;
  }
  return mac ? parts.includes("mod") : parts.includes("shift") || parts.includes("alt");
}

type Handler = { run: (arg?: string) => void; enabled: boolean };

const handlers = new Map<string, Handler[]>();
let rows: Record<string, Array<{ arg: string; text: string }>> = {};
let labels: Record<string, string> = {};
let ready = false;
let scheduled = false;
const lastRun = new Map<string, { at: number; from: MenuSource }>();

/**
 * The items a held key never repeats: Hide Tab, Unload Tab and Delete Tab act on the tab on show, and each press of them is one tab's, so a key held down is one press however long it is held.
 * It is also why a second press that confirms something (cancelling what a shell runs, ending a shell) is always a press made after a release, whatever the key-repeat delay.
 */
const ONCE_A_PRESS: ReadonlySet<string> = new Set(["tab.hide", "tab.close", "tab.delete"]);

/** How a press came about, for the {@link ONCE_A_PRESS} items. */
export interface MenuPress {
  /** A key event's `repeat`: the key is being held down. */
  held?: boolean;
  /** From the Mac's menu (`menu.rs`): a number that changes with every key pressed afresh and every menu opened, and stays while a key is held. */
  press?: number;
}

/**
 * A key that ran one of the {@link ONCE_A_PRESS} items is still down, as far as the app has seen. Off a Mac the native menu repeats an accelerator while its key is held and says nothing of it,
 * so what it sends while this is set is that key and is dropped; a click in the menu comes with no key down.
 */
let keyDown = false;
let lastPress: number | undefined;

/** A key came up, in the app's window or in a page that sent a chord: the press is over. */
export function noteKeyReleased(): void {
  keyDown = false;
}

/** The same action pressed twice within this long is one press: a chord reaches both the native menu and the page's key listener. */
const REPEAT_MS = 200;

/** Where a press was heard: the native menu's event, or the app's own page (a key listener, a button). */
export type MenuSource = "menu" | "page";

function report(): void {
  if (scheduled || !isTauriRuntime()) {
    return;
  }
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    const enabled = [...handlers.entries()].filter(([, stack]) => stack.some((h) => h.enabled)).map(([id]) => id);
    void import("@tauri-apps/api/core")
      .then(({ invoke }) => invoke("menu_state", { state: { ui: ready, enabled, labels, rows } }))
      .catch((error: unknown) => logLine("error", `menu state was not delivered: ${error instanceof Error ? error.message : String(error)}`, "menu_state_failed"));
  });
}

/**
 * Which menu items what is drawn inside answers: nothing while `active` is false, and never the ones in `yields`. A view that shows several surfaces at once (a composed tab's panes) wraps each in one, so
 * the items go to the surface with the focus and the items that are the whole view's stay the view's.
 */
export type MenuScope = { active: boolean; yields: ReadonlySet<string> };

/** The scope the menu items of a subtree are bound in (see {@link MenuScope}); without a provider everything answers. */
export const MenuScopeContext = createContext<MenuScope | null>(null);

const inScope = (scope: MenuScope | null, id: string) => scope === null || (scope.active && !scope.yields.has(id));

/**
 * Registers what the menu item `id` does while the calling component is mounted. The newest enabled registration wins, so a nested
 * view (a thread inside the page) answers Find before the one behind it. `asked` false leaves the item dark in the menu.
 */
export function useMenuAction(id: string, run: (arg?: string) => void, asked = true): void {
  const enabled = inScope(useContext(MenuScopeContext), id) && asked;
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const handler: Handler = { run: (arg) => latest.current(arg), enabled };
    handlers.set(id, [...(handlers.get(id) ?? []), handler]);
    report();
    return () => {
      const rest = (handlers.get(id) ?? []).filter((h) => h !== handler);
      if (rest.length === 0) {
        handlers.delete(id);
      } else {
        handlers.set(id, rest);
      }
      report();
    };
  }, [id, enabled]);
}

/** {@link useMenuAction} for a fixed list of ids that share one handler (Select Tab 1 to 8 and Last); `run` hears which one. The list must not change between renders. */
export function useMenuActions(ids: readonly string[], run: (id: string) => void, asked = true): void {
  const scope = useContext(MenuScopeContext);
  const enabled = asked && (scope === null || scope.active);
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const added = ids.map((id) => ({ id, handler: { run: () => latest.current(id), enabled } satisfies Handler }));
    for (const { id, handler } of added) {
      handlers.set(id, [...(handlers.get(id) ?? []), handler]);
    }
    report();
    return () => {
      for (const { id, handler } of added) {
        const rest = (handlers.get(id) ?? []).filter((h) => h !== handler);
        if (rest.length === 0) {
          handlers.delete(id);
        } else {
          handlers.set(id, rest);
        }
      }
      report();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(" "), enabled]);
}

/**
 * Runs the newest enabled handler of `id`. Returns whether there is one. A repeat within {@link REPEAT_MS} is dropped, except that
 * Undo drops only the other source's copy of a press: every further Cmd+Z from the same source takes back one more step.
 * `how` tells a held key from a press: the {@link ONCE_A_PRESS} items never run for a key that is held, whichever way it arrives.
 */
export function runMenuAction(id: string, arg?: string, now = Date.now(), from: MenuSource = "page", how: MenuPress = {}): boolean {
  const handler = [...(handlers.get(id) ?? [])].reverse().find((h) => h.enabled);
  if (handler === undefined) {
    return false;
  }
  if (ONCE_A_PRESS.has(id)) {
    if (from === "menu") {
      if (how.press === undefined ? keyDown : how.press === lastPress) {
        return true;
      }
      lastPress = how.press;
    } else if (how.held === true) {
      return true;
    } else {
      keyDown = true;
    }
  }
  const key = `${id}\u0000${arg ?? ""}`;
  const last = lastRun.get(key);
  if (last !== undefined && now - last.at < REPEAT_MS && !(id === "edit.undo" && last.from === from)) {
    return true;
  }
  lastRun.set(key, { at: now, from });
  handler.run(arg);
  return true;
}

/** Runs the handler for a pressed chord. Returns whether a handler ran. `held` is the key event's `repeat`: the key is being held down. */
export function runChord(combo: string, held = false): boolean {
  const ids = [...CHORDS].filter(([, chord]) => chord === combo).map(([id]) => id);
  return ids.some((id) => runMenuAction(id, undefined, Date.now(), "page", { held }));
}

/** Sets the rows of a list submenu (`agents`). */
export function setMenuRows(source: string, next: Array<{ arg: string; text: string }>): void {
  if (JSON.stringify(rows[source]) === JSON.stringify(next)) {
    return;
  }
  rows = { ...rows, [source]: next };
  report();
}

/** Overrides the label of an item (Pin Tab / Unpin Tab); `null` returns it to the table's. */
export function setMenuLabel(id: string, text: string | null): void {
  if (labels[id] === text || (text === null && !(id in labels))) {
    return;
  }
  labels = { ...labels };
  if (text === null) {
    delete labels[id];
  } else {
    labels[id] = text;
  }
  report();
}

/** Tells Rust the page is up (or gone), which enables the UI items that have handlers. */
export function setMenuReady(up: boolean): void {
  ready = up;
  report();
}

/** Listens for the native menu's `menu-action` events. Returns the stop function. */
export async function listenMenu(): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => undefined;
  }
  const { listen } = await import("@tauri-apps/api/event");
  return listen<{ id: string; arg: string | null; press: number | null }>("menu-action", (event) => {
    if (!runMenuAction(event.payload.id, event.payload.arg ?? undefined, Date.now(), "menu", { press: event.payload.press ?? undefined })) {
      logLine("warn", `menu item ${event.payload.id} had no handler`, "menu_action_unhandled");
    }
  });
}
