// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { matchesShortcut } from "../../../shared/interaction/shortcuts";
import { PAGE_CHORDS, replayPageKey } from "./pageKeys";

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
