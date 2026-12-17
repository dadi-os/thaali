import { describe, expect, it } from "vitest";
import { webTree } from "../../../dev/fixtures/web";
import { menuActions, pageActions, type ViewerActionDeps } from "./viewerActions";

const noop = () => undefined;
const deps: ViewerActionDeps = { blocked: null, navigate: noop, copyAddress: noop };
const ids = (list: ReturnType<typeof menuActions>) => list.map((entry) => (entry === "separator" ? "-" : entry.id));

describe("viewer menus", () => {
  const tab = webTree("normal").tabs.find((t) => t.id === "t3")!;
  it("offers only what can run: no dead zoom or history rows, and no Back to Dadi (the X in the toolbar does that)", () => {
    const list = ids(menuActions({ ...tab, can_back: false, can_forward: false }, deps));
    expect(list).toEqual(["reload", "-", "copy-address"]);
  });
  it("keeps history rows that can run, and leaves a stranded separator out when a helper blocks everything", () => {
    expect(ids(pageActions({ ...tab, can_back: true }, deps))).toContain("back");
    const blocked = ids(menuActions(tab, { ...deps, blocked: "A helper is working in this tab", zoomIn: noop }));
    expect(blocked).toEqual(["copy-address", "-", "zoom-in"]);
  });
});
