import { describe, expect, it } from "vitest";
import { webTree } from "../../../dev/fixtures/web";
import type { Action } from "../../../shared/interaction/actions";
import { getTabFullscreen, resetFullscreen } from "../local/fullscreen";
import { menuActions, pageActions, type ViewerActionDeps } from "./viewerActions";

const noop = () => undefined;
const deps: ViewerActionDeps = { blocked: null, navigate: noop, copyAddress: noop };
const ids = (list: ReturnType<typeof menuActions>) => list.map((entry) => (entry === "separator" ? "-" : entry.id));

describe("viewer menus", () => {
  const tab = webTree("normal").tabs.find((t) => t.id === "t3")!;
  it("offers only what can run, with the strip's glyphs kept in their places dimmed: no dead zoom rows, and no Back to Dadi (the X in the toolbar does that)", () => {
    const menu = menuActions({ ...tab, can_back: false, can_forward: false }, deps);
    expect(ids(menu)).toEqual(["back", "forward", "reload", "-", "copy-address", "-", "full-screen"]);
    expect(menu.flatMap((entry) => (entry === "separator" || entry.disabledReason === undefined ? [] : [`${entry.id}: ${entry.disabledReason}`]))).toEqual(["back: No earlier page", "forward: No later page"]);
    expect(menu.every((entry) => entry === "separator" || entry.disabledReason === undefined || entry.quick === true)).toBe(true);
  });
  it("offers Full screen, with its chord, to every page alike, and Exit full screen while it is on", () => {
    resetFullscreen();
    const row = () => menuActions(tab, deps).find((entry) => entry !== "separator" && entry.id === "full-screen");
    expect(row()).toMatchObject({ label: "Full screen", shortcut: "mod+shift+f" });
    (row() as Action).run();
    expect(getTabFullscreen()).toBe(true);
    expect(row()).toMatchObject({ label: "Exit full screen" });
    resetFullscreen();
  });
  it("dims the history glyphs and drops the rows that cannot run when a helper blocks the tab, leaving no stranded separator", () => {
    expect(ids(pageActions({ ...tab, can_back: true }, deps))).toContain("back");
    const blocked = menuActions(tab, { ...deps, blocked: "A helper is working in this tab", zoomIn: noop });
    expect(ids(blocked)).toEqual(["back", "forward", "reload", "-", "copy-address", "-", "zoom-in", "full-screen"]);
    expect(blocked.slice(0, 3).every((entry) => entry !== "separator" && entry.disabledReason === "A helper is working in this tab")).toBe(true);
  });
});
