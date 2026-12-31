// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { matchesShortcut } from "../../../shared/interaction/shortcuts";
import { KEY_UP, PAGE_CHORDS, replayPageKey } from "./pageKeys";

afterEach(() => vi.restoreAllMocks());

function replayed(combo: string): KeyboardEvent {
  let event: KeyboardEvent | undefined;
  const listen = (e: KeyboardEvent) => (event = e);
  window.addEventListener("keydown", listen);
  replayPageKey(combo);
  window.removeEventListener("keydown", listen);
  return event!;
}

it.each(PAGE_CHORDS)("replays %s as the shortcut the UI binds", (combo) => {
  expect(matchesShortcut(replayed(combo), combo)).toBe(true);
});

it.each(PAGE_CHORDS)("replays %s on a Mac too", (combo) => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  expect(matchesShortcut(replayed(combo), combo)).toBe(true);
});

it("uses Command for mod and Control for ctrl on a Mac", () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  expect([replayed("mod+l").metaKey, replayed("mod+l").ctrlKey]).toEqual([true, false]);
  expect([replayed("ctrl+tab").metaKey, replayed("ctrl+tab").ctrlKey]).toEqual([false, true]);
});

it("keeps one press to one combination", () => {
  for (const a of PAGE_CHORDS) {
    expect(PAGE_CHORDS.filter((b) => matchesShortcut(replayed(a), b))).toEqual([a]);
  }
});

it("reads a letter pressed with Option from the key's place, since Option+W types ∑ on a Mac", () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  expect(matchesShortcut(new KeyboardEvent("keydown", { key: "∑", code: "KeyW", metaKey: true, altKey: true }), "mod+alt+w")).toBe(true);
  expect(matchesShortcut(new KeyboardEvent("keydown", { key: "∑", code: "KeyW", metaKey: true, altKey: true }), "mod+w")).toBe(false);
});

it("takes AltGr, which reads as Control with Alt on Windows, for typing and never for a combination", () => {
  const typed = Object.assign(new KeyboardEvent("keydown", { key: "|", code: "KeyW", ctrlKey: true, altKey: true }), { modifierAltGraph: true });
  expect(matchesShortcut(typed, "mod+alt+w")).toBe(false);
  expect(matchesShortcut(new KeyboardEvent("keydown", { key: "w", code: "KeyW", ctrlKey: true, altKey: true }), "mod+alt+w")).toBe(true);
});

it("sends a held chord from a page once, and says when its key comes up, which is what lets the next press count", () => {
  const sent: string[] = [];
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const page = { addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, [...(listeners.get(type) ?? []), listener]) } as Record<string, unknown>;
  page.top = page;
  const script = readFileSync("src-tauri/src/page_keys.js", "utf8").replace("__CHORDS__", JSON.stringify(PAGE_CHORDS)).replace("__NONCE__", '"n"').replace("__UNDO__", '"u"').split("__BINDING__").join('"send"');
  new Function("window", "document", "navigator", "globalThis", script)(page, { addEventListener: () => undefined, activeElement: null }, { platform: "MacIntel" }, { send: (payload: string) => sent.push(JSON.parse(payload).key) });
  const key = (type: string, repeat = false) =>
    (listeners.get(type) ?? []).forEach((listener) => listener({ isTrusted: true, key: "‰", code: "KeyW", metaKey: true, ctrlKey: false, shiftKey: false, altKey: true, repeat, getModifierState: () => false, preventDefault: () => undefined, stopImmediatePropagation: () => undefined }));
  key("keyup");
  key("keydown");
  for (let i = 0; i < 30; i += 1) {
    key("keydown", true);
  }
  expect(sent).toEqual(["mod+alt+w"]);
  key("keyup");
  key("keyup");
  key("keydown");
  expect(sent).toEqual(["mod+alt+w", KEY_UP, "mod+alt+w"]);
});

it("takes a key coming up in a page for the end of the press, and presses nothing for it", () => {
  const down = vi.fn();
  window.addEventListener("keydown", down);
  replayPageKey(KEY_UP);
  window.removeEventListener("keydown", down);
  expect(down).not.toHaveBeenCalled();
});
