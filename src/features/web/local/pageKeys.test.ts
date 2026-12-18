// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { matchesShortcut } from "../../../shared/interaction/shortcuts";
import { replayPageKey } from "./pageKeys";

afterEach(() => vi.restoreAllMocks());

it.each(["l", "t", "w", "r", "f", "[", "]"])("replays mod+%s as the shortcut the UI binds", (key) => {
  const seen: boolean[] = [];
  const listen = (event: KeyboardEvent) => seen.push(matchesShortcut(event, `mod+${key}`));
  window.addEventListener("keydown", listen);
  replayPageKey(key);
  window.removeEventListener("keydown", listen);
  expect(seen).toEqual([true]);
});

it("uses Command on a Mac", () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  let event: KeyboardEvent | undefined;
  const listen = (e: KeyboardEvent) => (event = e);
  window.addEventListener("keydown", listen);
  replayPageKey("l");
  window.removeEventListener("keydown", listen);
  expect([event?.metaKey, event?.ctrlKey]).toEqual([true, false]);
});
