import { describe, expect, it } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { Layout } from "./layout";
import { canBePane, composedProblem, layoutAway, panesAway, panesOf, shownIdOf, withComposed, withoutComposed, withPaneAdded, withPaneRemoved, withPanesFollowing } from "./model";

const tab = (id: string, order: number, pinned = false, extra: Partial<NasWebTab> = {}) => fixtureTab(id, "w", order, pinned, id, `https://${id}.example/`, { ...(pinned ? { pinned_url: `https://${id}.example/` } : {}), ...extra });
const tree = (...tabs: NasWebTab[]): NasWebTree => ({ rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs });
const row = (...ids: string[]): Layout => ({ split: "row", sizes: ids.map(() => 1 / ids.length), children: ids.map((pane) => ({ pane })) });
const find = (held: NasWebTree, id: string) => held.tabs.find((one) => one.id === id);
const listed = (held: NasWebTree) => held.tabs.filter((one) => one.composed_in === undefined).sort((a, b) => a.order - b.order).map((one) => one.id);
const compose = (held: NasWebTree, id: string, host: string, ids: string[]) => withComposed(held, { id, workspace_id: "w", host, tabs: ids.map((one) => ({ id: one, url: "https://x.example/" })), layout: row(...ids) }, []);

describe("withComposed", () => {
  it("gives the composed tab the host's seat and numbers the panes in reading order", () => {
    const after = compose(tree(tab("a", 0), tab("b", 1), tab("c", 2)), "x", "b", ["c", "b"]);
    expect(listed(after)).toEqual(["a", "x"]);
    expect(find(after, "x")).toMatchObject({ kind: "composed", name: "Composed Tab", pinned: false, order: 1, layout: row("c", "b") });
    expect(find(after, "x")?.pinned_layout).toBeUndefined();
    expect([find(after, "c")?.order, find(after, "b")?.order]).toEqual([0, 1]);
    expect(find(after, "c")).toMatchObject({ composed_in: "x", pinned: false });
  });

  it("lets a pinned joiner win over a temporary host, pinning every pane with a home where it is", () => {
    const after = compose(tree(tab("host", 0), tab("pin", 3, true)), "x", "host", ["host", "pin"]);
    expect(find(after, "x")).toMatchObject({ pinned: true, order: 3, pinned_layout: row("host", "pin") });
    expect(find(after, "x")?.expires_at).toBeUndefined();
    expect(find(after, "host")).toMatchObject({ pinned: true, pinned_url: "https://host.example/" });
    expect(find(after, "host")?.expires_at).toBeUndefined();
    expect(find(after, "pin")).toMatchObject({ pinned: true, pinned_url: "https://pin.example/" });
  });

  it("gives a file its path and view and a terminal its directory as homes", () => {
    const file = tab("f", 1, false, { kind: "file", path: "file:///n.md", view_state: { mode: "view" } });
    const shell = tab("s", 2, false, { kind: "terminal", terminal: { alive: true, busy: false, cwd: "/var/home/u" } });
    const after = compose(tree(tab("pin", 0, true), file, shell), "x", "pin", ["pin", "f", "s"]);
    expect(find(after, "f")).toMatchObject({ pinned_path: "file:///n.md", pinned_view: "view" });
    expect(find(after, "s")).toMatchObject({ pinned_cwd: "/var/home/u" });
  });

  it("changes nothing when the same id comes again", () => {
    const once = compose(tree(tab("a", 0), tab("b", 1)), "x", "a", ["a", "b"]);
    expect(compose(once, "x", "a", ["a", "b"])).toBe(once);
  });

  it("takes a tab out of the composed tab it was a pane of, which ends with one pane left", () => {
    const first = compose(tree(tab("a", 0), tab("b", 1), tab("c", 2)), "x", "a", ["a", "b"]);
    const after = compose(first, "y", "c", ["c", "b"]);
    expect(find(after, "x")).toBeUndefined();
    expect(find(after, "a")?.composed_in).toBeUndefined();
    expect(find(after, "b")?.composed_in).toBe("y");
    expect(listed(after)).toEqual(["a", "y"]);
  });
});

describe("withPaneAdded", () => {
  const pinnedView = () => compose(tree(tab("a", 0, true), tab("b", 1, true), tab("c", 2)), "x", "a", ["a", "b"]);

  it("sets the layout and its pinned one and pins the joining tab where it is", () => {
    const after = withPaneAdded(pinnedView(), "x", { id: "c", url: "" }, row("a", "b", "c"), row("a", "b", "c"), undefined);
    expect(find(after, "x")).toMatchObject({ layout: row("a", "b", "c"), pinned_layout: row("a", "b", "c") });
    expect(find(after, "c")).toMatchObject({ composed_in: "x", pinned: true, pinned_url: "https://c.example/", order: 2 });
  });

  it("raises a temporary composed tab to pinned in the seat of the pinned tab that joins", () => {
    const held = compose(tree(tab("a", 0), tab("b", 1), tab("p", 5, true)), "x", "a", ["a", "b"]);
    const after = withPaneAdded(held, "x", { id: "p", url: "" }, row("a", "b", "p"), undefined, undefined);
    expect(find(after, "x")).toMatchObject({ pinned: true, order: 5, pinned_layout: row("a", "b", "p") });
    expect(find(after, "x")?.expires_at).toBeUndefined();
    expect(find(after, "a")).toMatchObject({ pinned: true, pinned_url: "https://a.example/" });
  });

  it("changes nothing when the tab is already a pane of it", () => {
    const held = pinnedView();
    expect(withPaneAdded(held, "x", { id: "b", url: "" }, row("b", "a"), undefined, undefined)).toBe(held);
  });

  it("keeps the pinned layout over the same panes when the request gives none", () => {
    const after = withPaneAdded(pinnedView(), "x", { id: "c", url: "" }, row("a", "b", "c"), undefined, undefined);
    expect(find(after, "x")?.pinned_layout).toEqual(row("a", "b", "c"));
  });
});

describe("withPaneRemoved", () => {
  const three = () => compose(tree(tab("a", 0), tab("b", 1), tab("c", 2), tab("z", 3)), "x", "a", ["a", "b", "c"]);

  it("makes the pane an ordinary tab just after the composed row and closes the layout over it", () => {
    const after = withPaneRemoved(three(), "x", "a", {});
    expect(listed(after)).toEqual(["x", "a", "z"]);
    expect(find(after, "a")?.composed_in).toBeUndefined();
    expect(find(after, "x")?.layout).toEqual(row("b", "c"));
    expect([find(after, "b")?.order, find(after, "c")?.order]).toEqual([0, 1]);
  });

  it("honours the seat it is sent to", () => {
    const after = withPaneRemoved(three(), "x", "b", { to: { after: "z" } });
    expect(listed(after)).toEqual(["x", "z", "b"]);
  });

  it("drops the pins of a pane sent to the temporary tier and takes the pinned layout's leaf too", () => {
    const held = compose(tree(tab("a", 0, true), tab("b", 1, true), tab("c", 2, true)), "x", "a", ["a", "b", "c"]);
    const after = withPaneRemoved(held, "x", "c", { to: { pinned: false, folder_id: "", after: "" } });
    expect(find(after, "c")).toMatchObject({ pinned: false });
    expect(find(after, "c")?.pinned_url).toBeUndefined();
    expect(find(after, "x")?.pinned_layout).toEqual(row("a", "b"));
  });

  it("ends the composed tab at one pane, the survivor taking its seat and keeping its pins", () => {
    const held = compose(tree(tab("p", 0, true), tab("a", 1, true), tab("b", 2, true), tab("q", 3, true)), "x", "a", ["a", "b"]);
    const after = withPaneRemoved(held, "x", "a", {});
    expect(find(after, "x")).toBeUndefined();
    expect(listed(after)).toEqual(["p", "b", "a", "q"]);
    expect(find(after, "b")).toMatchObject({ pinned: true, pinned_url: "https://b.example/" });
    expect(find(after, "b")?.composed_in).toBeUndefined();
  });

  it("changes nothing for a tab that is not one of its panes", () => {
    const held = three();
    expect(withPaneRemoved(held, "x", "z", {})).toBe(held);
  });
});

describe("panes of a composed tab", () => {
  const held = () => compose(tree(tab("a", 0, true), tab("b", 1, true), tab("z", 2)), "x", "a", ["b", "a"]);
  const composed = (of: NasWebTree) => find(of, "x")!;

  it("follow its tier, which gives or drops the pinned layout and the pins", () => {
    const pinned = held();
    const unpinned = withPanesFollowing({ ...pinned, tabs: pinned.tabs.map((one) => (one.id === "x" ? { ...one, pinned: false } : one)) }, "x");
    expect(composed(unpinned).pinned_layout).toBeUndefined();
    expect(find(unpinned, "a")).toMatchObject({ pinned: false });
    expect(find(unpinned, "a")?.pinned_url).toBeUndefined();
    const again = withPanesFollowing({ ...unpinned, tabs: unpinned.tabs.map((one) => (one.id === "x" ? { ...one, pinned: true } : one)) }, "x");
    expect(composed(again).pinned_layout).toEqual(row("b", "a"));
    expect(find(again, "a")).toMatchObject({ pinned: true, pinned_url: "https://a.example/" });
  });

  it("leaves the tree alone when they already follow", () => {
    const pinned = held();
    expect(withPanesFollowing(pinned, "x")).toBe(pinned);
  });

  it("all go with it when it is deleted", () => {
    expect(withoutComposed(held(), "x").tabs.map((one) => one.id)).toEqual(["z"]);
  });

  it("are listed in reading order and shown under the composed tab's id", () => {
    const now = held();
    expect(panesOf(now, composed(now)).map((one) => one.id)).toEqual(["b", "a"]);
    expect([shownIdOf(now, "a"), shownIdOf(now, "z"), shownIdOf(now, "gone")]).toEqual(["x", "z", "gone"]);
  });

  it("are away from their pins, and the layout from its pinned one, only once they move", () => {
    const now = held();
    expect(layoutAway(composed(now))).toBe(false);
    expect(panesAway(now, composed(now))).toEqual([]);
    const moved = { ...now, tabs: now.tabs.map((one) => (one.id === "a" ? { ...one, url: "https://a.example/deep" } : one.id === "x" ? { ...one, layout: row("a", "b") } : one)) };
    expect(layoutAway(composed(moved))).toBe(true);
    expect(panesAway(moved, composed(moved)).map((one) => one.id)).toEqual(["a"]);
  });

  it("make the composed tab undrawable when its layout is missing or does not match them", () => {
    const now = held();
    expect(composedProblem(now, composed(now))).toBeNull();
    const { layout: _layout, ...bare } = composed(now);
    expect(composedProblem(now, bare)).toBe("no layout");
    expect(composedProblem(now, { ...composed(now), layout: row("a", "z") })).toBe("the layout's panes are not the tabs in it");
    expect(composedProblem(now, { ...composed(now), layout: row("a", "a") })).toBe("a layout of two to four different panes is needed");
  });

  it("can only be pages, files and terminals this app can show", () => {
    expect([canBePane(tab("a", 0)), canBePane(tab("f", 0, false, { kind: "file" })), canBePane(tab("s", 0, false, { kind: "terminal" }))]).toEqual([true, true, true]);
    expect([canBePane(tab("c", 0, false, { kind: "composed" })), canBePane(tab("n", 0, false, { kind: "session" })), canBePane(tab("u", 0, false, { state: "unsupported" })), canBePane(tab("w", 0, false, { where: "unsupported" }))]).toEqual([false, false, false, false]);
  });
});
