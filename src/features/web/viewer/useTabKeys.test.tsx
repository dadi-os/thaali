// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const deleted = vi.hoisted(() => [] as string[]);
vi.mock("../data/useWebActions", () => ({ failureWords: () => "", useWebActions: () => ({ deleteTab: (tab: { id: string }) => (deleted.push(tab.id), Promise.resolve()) }) }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn() }));

import { fixtureAgentWorkspace, fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { getNote, NOTE_MS } from "../../../contexts/note";
import { getBlankPage, getOpenTab, resetOpenTab, setOpenTab } from "../../../contexts/webTab";
import { runMenuAction, useMenuAction } from "../../../shared/desktop/menu";
import { places } from "../file/places";
import { useTabKeys } from "./useTabKeys";

const page = fixtureTab("t-page", "w", 0, false, "Page", "https://page.fernway.example/", { where: "local" });
const other = fixtureTab("t-other", "w", 1, false, "Other", "https://other.fernway.example/", { where: "local" });
const unloaded = fixtureTab("t-unloaded", "w", 5, false, "Unloaded", "https://unloaded.fernway.example/", { where: "local", state: "frozen" });
const file = fixtureTab("t-file", "w", 6, false, "notes.md", "", { kind: "file", path: "file:///var/home/ankur/notes.md" });
const idle = fixtureTab("t-idle", "w", 2, false, "zsh", "", { kind: "terminal", terminal: { alive: true, busy: false, cwd: "/var/home/ankur" } });
const busy = fixtureTab("t-busy", "w", 3, false, "npm", "", { kind: "terminal", terminal: { alive: true, busy: true, cwd: "/var/home/ankur", command: "npm run dev" } });
const session = fixtureTab("t-session", "w", 4, false, "Helper", "", { kind: "session" });
const theirs = fixtureTab("t-theirs", "agents", 0, false, "Theirs", "https://their.fernway.example/");
const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0), fixtureAgentWorkspace("agents", "scout", 1, true)], folders: [], tabs: [page, other, idle, busy, session, theirs, unloaded, file] };

/** What the tab's own surface does for Unload Tab, when it has something of its own to close. It is drawn after the keys, as in the page region, so its answer is the newer one. */
const closed = vi.fn();
function Keys({ tab }: { tab: NasWebTab }) {
  useTabKeys(tab, tree);
  return null;
}
function Surface() {
  useMenuAction("tab.close", closed);
  return null;
}

let root: Root;
/** The app's clock for menu presses: each test starts well after the last, so no press reads as a repeat of an earlier test's. */
let now = 0;
const show = async (tab: NasWebTab, closes = false) => {
  await act(async () => setOpenTab(tab.id));
  await act(async () => root.render(
      <>
        <Keys tab={tab} />
        {closes ? <Surface /> : null}
      </>,
    ));
};
const press = async (id: string, after = 1000) => {
  now += after;
  vi.setSystemTime(now);
  let answered = false;
  await act(async () => void (answered = runMenuAction(id, undefined, now)));
  return answered;
};

beforeEach(() => {
  vi.useFakeTimers();
  now += 60_000;
  vi.setSystemTime(now);
  deleted.length = 0;
  closed.mockClear();
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  act(() => root.unmount());
  await act(async () => resetOpenTab());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Hide Tab over a tab", () => {
  it("shows the tab that was on show before it, and closes and deletes nothing", async () => {
    await show(other);
    await show(page);
    expect(await press("tab.hide")).toBe(true);
    expect(getOpenTab()).toBe("t-other");
    expect(closed).not.toHaveBeenCalled();
    expect(deleted).toEqual([]);
  });

  it("goes to the blank page when no tab was on show before it, and that page has nowhere to go back to", async () => {
    await show(page);
    expect(await press("tab.hide")).toBe(true);
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).toMatchObject({ workspace: "w", after: "t-page" });
  });

  it("never goes back to a tab closed since it was on show: an unloaded page is not loaded and a parked file is not brought back", async () => {
    await show(unloaded);
    await show(file);
    places.hide("t-file");
    await show(page);
    expect(await press("tab.hide")).toBe(true);
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).toMatchObject({ workspace: "w" });
    places.show("t-file");
  });

  it("goes to the blank page of the user's own workspace over an agent's tab with no tab before it", async () => {
    await show(theirs);
    expect(await press("tab.hide")).toBe(true);
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).toMatchObject({ workspace: "w" });
  });

  it("is the shell's own key in a terminal off a Mac, where it is Ctrl+W, and the app's on a Mac", async () => {
    await show(idle);
    expect(await press("tab.hide")).toBe(false);
    expect(getOpenTab()).toBe("t-idle");
  });
});

describe("Unload Tab over a tab", () => {
  it("is the surface's own where it has something to close", async () => {
    await show(page, true);
    expect(await press("tab.close")).toBe(true);
    expect(closed).toHaveBeenCalledOnce();
    expect(getOpenTab()).toBe("t-page");
  });

  it.each([["a helper's session", session], ["an agent's tab", theirs]])("only hides %s: nothing of its work is stopped", async (_what, tab) => {
    await show(other);
    await show(tab);
    expect(await press("tab.close")).toBe(true);
    expect(getOpenTab()).toBe("t-other");
    expect(deleted).toEqual([]);
  });
});

describe("Delete Tab over a tab", () => {
  it.each([["a page", page], ["a terminal at its prompt", idle], ["a file tab", file], ["a helper's session", session]])("deletes %s at one press and lands where Hide Tab does: on the tab shown before it", async (_what, tab) => {
    await show(other);
    await show(tab);
    expect(await press("tab.delete")).toBe(true);
    expect(deleted).toEqual([tab.id]);
    expect(getOpenTab()).toBe("t-other");
  });

  it("lands on the blank page when no tab was on show before the deleted one, never on an empty region", async () => {
    await show(page);
    expect(await press("tab.delete")).toBe(true);
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).toEqual({ id: expect.stringMatching(/^t-[0-9a-f]{8}$/), workspace: "w" });
  });

  it("never takes a held key for the second press: every repeat is dropped however long the key is held, and a press after a release ends the shell", async () => {
    await show(busy);
    expect(await press("tab.delete")).toBe(true);
    for (let i = 0; i < 40; i += 1) {
      now += 30;
      vi.setSystemTime(now);
      await act(async () => void runMenuAction("tab.delete", undefined, now, "page", { held: true }));
    }
    expect(deleted).toEqual([]);
    expect(getOpenTab()).toBe("t-busy");
    expect(await press("tab.delete", 300)).toBe(true);
    expect(deleted).toEqual(["t-busy"]);
  });

  it("asks before ending a terminal that is running something, and ends it at the second press while it asks", async () => {
    await show(busy);
    expect(await press("tab.delete")).toBe(true);
    expect(deleted).toEqual([]);
    expect(getOpenTab()).toBe("t-busy");
    expect(getNote()?.text).toMatch(/again to end npm run dev$/);
    expect(await press("tab.delete", NOTE_MS / 2)).toBe(true);
    expect(deleted).toEqual(["t-busy"]);
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).not.toBeNull();
  });

  it("asks again when the second press comes after the ask has gone", async () => {
    await show(busy);
    await press("tab.delete");
    expect(await press("tab.delete", NOTE_MS + 1)).toBe(true);
    expect(deleted).toEqual([]);
    expect(getOpenTab()).toBe("t-busy");
  });

  it("leaves an agent's tab alone", async () => {
    await show(theirs);
    expect(await press("tab.delete")).toBe(false);
    expect(deleted).toEqual([]);
  });
});
