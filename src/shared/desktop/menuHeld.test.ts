// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { CHORDS, noteKeyReleased, runChord, runMenuAction, useMenuAction } from "./menu";

describe("a held key over Hide Tab, Unload Tab and Delete Tab", () => {
  /** Registers a handler for `id` and answers how many times it has run. The clock is the test's own and moves well past the double-source window at every step, so only the hold decides. */
  const bound = (id: string) => {
    const ran = vi.fn();
    const Bound = () => (useMenuAction(id, ran), null);
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Bound)));
    noteKeyReleased();
    return { ran, done: () => act(() => root.unmount()) };
  };
  let at = 1_000_000;
  const later = () => (at += 5000);

  it.each(["tab.hide", "tab.close", "tab.delete"])("runs %s once for a key event that repeats, however many repeats and however far apart", (id) => {
    const { ran, done } = bound(id);
    runMenuAction(id, undefined, later(), "page");
    for (let i = 0; i < 50; i += 1) {
      expect(runMenuAction(id, undefined, later(), "page", { held: true })).toBe(true);
    }
    expect(ran).toHaveBeenCalledTimes(1);
    runMenuAction(id, undefined, later(), "page");
    expect(ran).toHaveBeenCalledTimes(2);
    done();
  });

  it.each(["tab.close", "tab.delete"])("runs %s once for the Mac menu's accelerator while its press number stays, and again when a new press or an opened menu moves it", (id) => {
    const { ran, done } = bound(id);
    runMenuAction(id, undefined, later(), "menu", { press: 7 });
    for (let i = 0; i < 50; i += 1) {
      runMenuAction(id, undefined, later(), "menu", { press: 7 });
    }
    expect(ran).toHaveBeenCalledTimes(1);
    runMenuAction(id, undefined, later(), "menu", { press: 8 });
    expect(ran).toHaveBeenCalledTimes(2);
    done();
  });

  it("drops what a menu that cannot tell a hold sends while the key that ran the item is down, and runs its item again once the key has come up", () => {
    const { ran, done } = bound("tab.delete");
    runMenuAction("tab.delete", undefined, later(), "page");
    for (let i = 0; i < 50; i += 1) {
      runMenuAction("tab.delete", undefined, later(), "menu");
    }
    expect(ran).toHaveBeenCalledTimes(1);
    noteKeyReleased();
    runMenuAction("tab.delete", undefined, later(), "menu");
    runMenuAction("tab.delete", undefined, later(), "menu");
    expect(ran).toHaveBeenCalledTimes(3);
    done();
  });

  it("hands the key event's hold from a chord to the item, and leaves every other item repeating as it did", () => {
    const { ran, done } = bound("tab.close");
    const next = bound("tab.next");
    vi.useFakeTimers({ now: later() });
    runChord("mod+shift+w", true);
    expect(ran).not.toHaveBeenCalled();
    runChord("mod+shift+w");
    expect(ran).toHaveBeenCalledTimes(1);
    vi.setSystemTime(later());
    runChord(CHORDS.get("tab.next")!, true);
    expect(next.ran).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    next.done();
    done();
  });
});
