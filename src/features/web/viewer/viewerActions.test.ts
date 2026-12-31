import { describe, expect, it } from "vitest";
import { webTree } from "../../../dev/fixtures/web";
import { menuActions, pageActions, type ViewerActionDeps } from "./viewerActions";

const noop = () => undefined;
const deps: ViewerActionDeps = { blocked: null, navigate: noop, copyAddress: noop };
const ids = (list: ReturnType<typeof menuActions>) => list.map((entry) => (entry === "separator" ? "-" : entry.id));

describe("viewer menus", () => {
  const tab = webTree("normal").tabs.find((t) => t.id === "t3")!;
  it("offers only what can run, with the strip's glyphs kept in their places dimmed: no dead zoom rows, and no Back to Dadi (the X in the toolbar does that)", () => {
    const menu = menuActions({ ...tab, can_back: false, can_forward: false }, deps);
    expect(ids(menu)).toEqual(["back", "forward", "reload", "-", "copy-address"]);
    expect(menu.flatMap((entry) => (entry === "separator" || entry.disabledReason === undefined ? [] : [`${entry.id}: ${entry.disabledReason}`]))).toEqual(["back: No earlier page", "forward: No later page"]);
    expect(menu.every((entry) => entry === "separator" || entry.disabledReason === undefined || entry.quick === true)).toBe(true);
  });
  it("offers Full screen, with its chord, only to a tab that can have it (a page on the box has none), and Exit full screen while it is on", () => {
    expect(ids(menuActions(tab, deps))).not.toContain("full-screen");
    const off = menuActions(tab, { ...deps, fullScreen: { on: false, toggle: noop } }).find((entry) => entry !== "separator" && entry.id === "full-screen");
    expect(off).toMatchObject({ label: "Full screen", shortcut: "mod+shift+f" });
    const on = menuActions(tab, { ...deps, fullScreen: { on: true, toggle: noop } }).find((entry) => entry !== "separator" && entry.id === "full-screen");
    expect(on).toMatchObject({ label: "Exit full screen" });
  });
  it("dims the history glyphs and drops the rows that cannot run when a helper blocks the tab, leaving no stranded separator", () => {
    expect(ids(pageActions({ ...tab, can_back: true }, deps))).toContain("back");
    const blocked = menuActions(tab, { ...deps, blocked: "A helper is working in this tab", zoomIn: noop });
    expect(ids(blocked)).toEqual(["back", "forward", "reload", "-", "copy-address", "-", "zoom-in"]);
    expect(blocked.slice(0, 3).every((entry) => entry !== "separator" && entry.disabledReason === "A helper is working in this tab")).toBe(true);
  });
});
