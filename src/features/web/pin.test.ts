import { beforeEach, describe, expect, it, vi } from "vitest";
import { getToasts, resetToasts } from "../../contexts/toasts";
import { getPrompts, resetPrompts, submitPrompt } from "../../contexts/prompts";
import { resetUndo, undoLast } from "../../contexts/undo";
import { getNote, resetNote } from "../../contexts/note";
import type { NasWebTab } from "../../types/nas";
import { fixtureTab } from "../../dev/fixtures/web";
import { homeOf, isAway, pinAddressFrom, pinnedAddress, pinUpdateCase, pinWords, placeOf, updatePinnedHome, updatePinnedTab } from "./pin";
import { tabName } from "./tree";

const pinned = (extra: Partial<NasWebTab>): NasWebTab => ({ ...fixtureTab("t1", "w", 0, true, "Docs page", "https://docs.example/start"), pinned_url: "https://docs.example/start", state: "live", ...extra });

describe("pinned tab as a bookmark", () => {
  beforeEach(() => {
    resetToasts();
    resetUndo();
    resetNote();
    resetPrompts();
  });

  it("stands the current address in for a missing bookmark, only on screen", () => {
    expect(pinnedAddress(pinned({ pinned_url: undefined }))).toBe("https://docs.example/start");
    expect(isAway(pinned({ pinned_url: undefined, url: "https://other.example/" }))).toBe(false);
  });

  it("names a page by its domain, at its bookmark and away from it", () => {
    expect(tabName(pinned({}))).toBe("docs.example");
    expect(tabName(pinned({ url: "https://docs.example/deep", title: "Deep page" }))).toBe("docs.example");
    expect(tabName(pinned({ url: "https://www.other.example/x", title: "Other" }))).toBe("other.example");
    expect(isAway(pinned({ url: "https://docs.example/deep" }))).toBe(true);
  });

  it("tells the three cases of Update pinned tab", () => {
    expect(pinUpdateCase(pinned({ url: "https://docs.example/deep" }))).toBe("update");
    expect(pinUpdateCase(pinned({}))).toBe("current");
    expect(pinUpdateCase(pinned({ state: "frozen" }))).toBe("edit");
    expect(pinUpdateCase({ ...pinned({}), pinned: false })).toBe("none");
  });

  it("updates to the page it is on and can undo", async () => {
    const putPinnedUrl = vi.fn().mockResolvedValue(undefined);
    const setPinnedUrl = vi.fn();
    await updatePinnedTab(pinned({ url: "https://www.docs.example/deep/" }), { putPinnedUrl, setPinnedUrl, failure: String });
    expect(putPinnedUrl).toHaveBeenCalledWith("t1", "https://www.docs.example/deep/");
    expect(getToasts()).toEqual([]);
    expect(getNote()?.text).toBe("Pinned tab updated to docs.example/deep");
    await undoLast();
    expect(putPinnedUrl).toHaveBeenLastCalledWith("t1", "https://docs.example/start");
    expect(setPinnedUrl).not.toHaveBeenCalled();
  });

  it("asks for the address when the page is not running, and sends only the bookmark on Confirm", async () => {
    const setPinnedUrl = vi.fn().mockResolvedValue(undefined);
    await updatePinnedTab(pinned({ state: "frozen" }), { putPinnedUrl: vi.fn(), setPinnedUrl, failure: String });
    const [prompt] = getPrompts();
    expect(prompt!.edit).toMatchObject({ value: "https://docs.example/start", confirmLabel: "Confirm" });
    await submitPrompt(prompt!.id, "wiki.example");
    expect(setPinnedUrl).toHaveBeenCalledWith("t1", "https://wiki.example");
    expect(getPrompts()).toEqual([]);
  });

  it("shows why an address was refused and keeps asking", async () => {
    const setPinnedUrl = vi.fn().mockRejectedValue(new Error("invalid_url"));
    await updatePinnedTab(pinned({ state: "frozen" }), { putPinnedUrl: vi.fn(), setPinnedUrl, failure: (e) => (e as Error).message });
    const [prompt] = getPrompts();
    await submitPrompt(prompt!.id, "how do I cook rice");
    expect(getPrompts()[0]!.error).toBe("That is not a web address");
    expect(setPinnedUrl).not.toHaveBeenCalled();
    await submitPrompt(prompt!.id, "wiki.example");
    expect(getPrompts()[0]!.error).toBe("invalid_url");
    expect(getToasts()).toEqual([]);
  });

  it("reads host and path as words", () => {
    expect(pinWords("https://www.a.example/")).toBe("a.example");
    expect(pinAddressFrom("a.example")).toEqual({ url: "https://a.example" });
  });
});

describe("pinned file and terminal tabs as bookmarks", () => {
  const file = (extra: Partial<NasWebTab> = {}): NasWebTab => ({ ...fixtureTab("f1", "w", 0, true, "src", "", { state: "frozen", where: "box" }), kind: "file", path: "file:///var/home/ankur/projects/thaali/", pinned_path: "file:///var/home/ankur/projects/thaali/", ...extra });
  const shell = (extra: Partial<NasWebTab> = {}): NasWebTab => ({ ...fixtureTab("s1", "w", 0, true, "build", "", { state: "frozen", where: "box" }), kind: "terminal", pinned_cwd: "/var/home/ankur/projects", terminal: { alive: true, busy: false, cwd: "/var/home/ankur/projects" }, ...extra });

  beforeEach(() => {
    resetToasts();
    resetUndo();
    resetNote();
  });

  it("reads the home from the field of the tab's kind, and none from an unpinned tab", () => {
    expect(homeOf(file())).toBe("file:///var/home/ankur/projects/thaali/");
    expect(homeOf(shell())).toBe("/var/home/ankur/projects");
    expect(homeOf(file({ pinned: false }))).toBe("");
  });

  it("is away when the IDE shows another place, or the shell is in another directory", () => {
    expect(isAway(file())).toBe(false);
    expect(isAway(file(), { file: "file:///var/home/ankur/projects/thaali/src/main.tsx" })).toBe(true);
    expect(isAway(file({ pinned_path: "file:///a/b.md#L40-L52" }), { file: "file:///a/b.md" })).toBe(false);
    expect(placeOf(file(), {})).toBe("file:///var/home/ankur/projects/thaali/");
    expect(isAway(shell())).toBe(false);
    expect(isAway(shell({ terminal: { alive: true, busy: false, cwd: "/var/home/ankur/Inbox" } }))).toBe(true);
  });

  it("names a pinned tab by its home at home and by the file, folder or directory it is at when away", () => {
    expect(tabName(file())).toBe("thaali");
    expect(tabName(file(), { file: "file:///var/home/ankur/projects/thaali/src/My%20file.ts" })).toBe("My file.ts");
    expect(tabName(shell())).toBe("projects");
    expect(tabName(shell({ terminal: { alive: true, busy: false, cwd: "/var/home/ankur/Inbox" } }))).toBe("Inbox");
  });

  it("names a terminal by the command that is running, then by its directory again, whatever title it holds", () => {
    const at = (terminal: Partial<NonNullable<NasWebTab["terminal"]>>) => tabName(shell({ title: "typed name", terminal: { alive: true, busy: false, cwd: "/var/home/ankur/projects/thaali", ...terminal } }));
    expect(at({ busy: true, command: "npm run dev" })).toBe("npm run dev");
    expect(at({})).toBe("thaali");
    expect(at({ busy: true })).toBe("thaali");
    expect(at({ cwd: "/var/home/ankur" })).toBe("~");
    expect(at({ cwd: "/" })).toBe("/");
  });

  it("makes the place the home with Cmd-Z to put the old one back, and does nothing at home", async () => {
    const setHome = vi.fn(async () => undefined);
    const deps = { putHome: setHome };
    await updatePinnedHome(file(), {}, deps);
    expect(setHome).not.toHaveBeenCalled();
    await updatePinnedHome(file(), { file: "file:///var/home/ankur/projects/thaali/src/" }, deps);
    expect(setHome).toHaveBeenCalledWith(expect.objectContaining({ id: "f1" }), "file:///var/home/ankur/projects/thaali/src/");
    await undoLast();
    expect(setHome).toHaveBeenLastCalledWith(expect.objectContaining({ id: "f1" }), "file:///var/home/ankur/projects/thaali/");
  });

  it("counts the view a home keeps as part of where it is: at home but turned over is away", () => {
    const notes = (over: Partial<NasWebTab> = {}) => file({ path: "file:///var/home/ankur/notes.md", pinned_path: "file:///var/home/ankur/notes.md", pinned_view: "view", view_state: { mode: "view" }, ...over });
    expect(isAway(notes())).toBe(false);
    expect(isAway(notes({ view_state: { mode: "edit" } }))).toBe(true);
    expect(isAway(notes({ view_state: undefined }))).toBe(true);
    expect(isAway(notes({ pinned_view: "edit", view_state: undefined }))).toBe(false);
    // A box that keeps no view: the home is a place alone, whatever view the file is in.
    expect(isAway(notes({ pinned_view: undefined, view_state: { mode: "view" } }))).toBe(false);
  });

  it("makes the view the tab is in part of the new home, and Cmd-Z puts the old home back with the view it kept", async () => {
    const setHome = vi.fn(async () => undefined);
    const notes = file({ path: "file:///var/home/ankur/notes.md", pinned_path: "file:///var/home/ankur/notes.md", pinned_view: "view", view_state: { mode: "edit" } });
    await updatePinnedHome(notes, {}, { putHome: setHome });
    expect(setHome).toHaveBeenLastCalledWith(expect.objectContaining({ id: "f1" }), "file:///var/home/ankur/notes.md", "edit");
    await undoLast();
    expect(setHome).toHaveBeenLastCalledWith(expect.objectContaining({ id: "f1" }), "file:///var/home/ankur/notes.md", "view");
  });
});
