import { afterEach, describe, expect, it } from "vitest";
import { getBlankPage, getOpenTab, openBlankPage, resetOpenTab, setOpenTab } from "../../contexts/webTab";
import { fixtureAgentWorkspace, fixtureTab, fixtureWorkspace } from "../../dev/fixtures/web";
import type { NasWebTab, NasWebTree } from "../../types/nas";
import { places } from "./file/places";
import { leaveBlank, leaveTab, placeAfterOpener, tabAtStep, tabOrder } from "./paging";

const tabs = [fixtureTab("t1", "w", 0, false, "One", "https://1.example"), fixtureTab("p1", "w", 0, true, "Pin", "https://p.example"), fixtureTab("t2", "w", 1, false, "Two", "https://2.example"), fixtureTab("x", "other", 0, false, "Other", "https://x.example")];

describe("paging rules", () => {
  it("orders pinned tabs before temporary ones, within one workspace", () => {
    expect(tabOrder({ rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs }, "w").map((t) => t.id)).toEqual(["p1", "t1", "t2"]);
  });

  it("places a new tab right after its opener, or first among the temporary tabs when the opener is pinned", () => {
    expect(placeAfterOpener(tabs[0]!)).toBe("t1");
    expect(placeAfterOpener(tabs[1]!)).toBe("");
  });

  it("steps through the order and wraps", () => {
    expect(tabAtStep(["a", "b", "c"], "c", 1)).toBe("a");
    expect(tabAtStep(["a", "b", "c"], "a", -1)).toBe("c");
    expect(tabAtStep(["a"], "a", 1)).toBeNull();
  });
});

describe("leaving the tab on show, hidden, closed or deleted alike", () => {
  const page = (id: string, state: "live" | "frozen" = "live") => ({ ...fixtureTab(id, "w", 0, false, id, `https://${id}.example`), state });
  const file = fixtureTab("f", "w", 3, false, "notes.md", "", { kind: "file", path: "file:///var/home/ankur/notes.md" });
  const shell = fixtureTab("s", "w", 4, false, "zsh", "", { kind: "terminal" });
  const session = fixtureTab("h", "w", 5, false, "Helper", "", { kind: "session" });
  const theirs = fixtureTab("x", "agents", 0, false, "Theirs", "https://their.example");
  const tree = (list: NasWebTab[]): NasWebTree => ({ rev: 1, workspaces: [fixtureWorkspace("w", "W", 0), fixtureAgentWorkspace("agents", "scout", 1, true)], folders: [], tabs: list });
  afterEach(() => {
    resetOpenTab();
    places.show("f");
  });

  it.each([["a page", page("a")], ["a file tab", file], ["a terminal", shell], ["a helper's session", session], ["an agent's tab", theirs]])("goes back from %s to the tab that was on show before it", (_what, tab) => {
    setOpenTab("b");
    setOpenTab(tab.id);
    leaveTab(tab, tree([page("b"), tab]));
    expect(getOpenTab()).toBe("b");
    expect(getBlankPage()).toBeNull();
  });

  it.each([["a page", page("a")], ["a file tab", file], ["a terminal", shell], ["a helper's session", session]])("shows the blank page after %s when no tab was on show before it, never an empty region", (_what, tab) => {
    setOpenTab(tab.id);
    leaveTab(tab, tree([tab]));
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).toEqual({ id: expect.stringMatching(/^t-[0-9a-f]{8}$/), workspace: "w" });
  });

  it("shows the blank page of the user's own workspace after an agent's tab", () => {
    setOpenTab("x");
    leaveTab(theirs, tree([theirs]));
    expect(getBlankPage()).toMatchObject({ workspace: "w" });
  });

  it("places the tab the blank page would make after a tab that stays, and nowhere after one that is deleted", () => {
    setOpenTab("a");
    leaveTab(page("a"), tree([page("a")]), true);
    expect(getBlankPage()).toMatchObject({ workspace: "w", after: "a" });
  });

  it("never goes back to a tab closed since it was on show: an unloaded page is not loaded and a parked file is not brought back", () => {
    setOpenTab("b");
    setOpenTab("f");
    setOpenTab("a");
    places.hide("f");
    leaveTab(page("a"), tree([page("a"), page("b", "frozen"), file]));
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).not.toBeNull();
  });

  it("closes the blank page for the tab that was on show before it, even one closed since: the page is shown to load again and a parked file is brought back", () => {
    setOpenTab("b");
    setOpenTab("f");
    setOpenTab("a");
    places.hide("f");
    const held = tree([page("a"), page("b", "frozen"), file]);
    leaveTab(page("a"), held);
    expect(getBlankPage()).not.toBeNull();
    leaveBlank(held, "w");
    expect(getOpenTab()).toBe("f");
    expect(places.isHidden("f")).toBe(false);
    openBlankPage("t-1", "w");
    places.hide("f");
    leaveBlank(tree([page("a"), page("b", "frozen")]), "w");
    expect(getOpenTab()).toBe("b");
  });

  it("closes the blank page for the workspace's most recently used tab when none was on show before it (a restart), and stays only in a workspace with no tab", () => {
    const used = (id: string, at: string) => ({ ...page(id, "frozen"), last_used_at: at });
    const held = tree([used("old", "2026-12-30T10:00:00Z"), used("new", "2026-12-31T10:00:00Z"), { ...used("lit", "2026-12-29T10:00:00Z"), last_opened_at: "2027-01-01T08:00:00Z" }, theirs]);
    openBlankPage("t-1", "w");
    leaveBlank(held, "w");
    expect(getOpenTab()).toBe("lit");
    resetOpenTab();
    openBlankPage("t-2", "w");
    leaveBlank(tree([theirs]), "w");
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).toMatchObject({ id: "t-2" });
  });

  it("leaves the region empty only when there is no workspace to make a tab in", () => {
    setOpenTab("x");
    leaveTab(theirs, { rev: 1, workspaces: [fixtureAgentWorkspace("agents", "scout", 1, true)], folders: [], tabs: [theirs] });
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).toBeNull();
  });
});
