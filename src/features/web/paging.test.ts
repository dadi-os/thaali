import { describe, expect, it } from "vitest";
import { fixtureTab, fixtureWorkspace } from "../../dev/fixtures/web";
import { neighbourAfterClose, placeAfterOpener, tabAtStep, tabOrder } from "./paging";

const tabs = [fixtureTab("t1", "w", 0, false, "One", "https://1.example"), fixtureTab("p1", "w", 0, true, "Pin", "https://p.example"), fixtureTab("t2", "w", 1, false, "Two", "https://2.example"), fixtureTab("x", "other", 0, false, "Other", "https://x.example")];

describe("paging rules", () => {
  it("orders pinned tabs before temporary ones, within one workspace", () => {
    expect(tabOrder({ rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs }, "w").map((t) => t.id)).toEqual(["p1", "t1", "t2"]);
  });

  it("hands over to a loaded neighbour after a close, right first, and never to an unloaded one", () => {
    const row = (id: string, state: "live" | "frozen") => ({ ...fixtureTab(id, "w", 0, false, id, "https://a.example"), state });
    expect(neighbourAfterClose([row("a", "live"), row("b", "live"), row("c", "live")], "b")).toBe("c");
    expect(neighbourAfterClose([row("a", "live"), row("b", "live"), row("c", "frozen")], "b")).toBe("a");
    expect(neighbourAfterClose([row("a", "frozen"), row("b", "live"), row("c", "frozen")], "b")).toBeNull();
    expect(neighbourAfterClose([row("a", "live")], "a")).toBeNull();
    expect(neighbourAfterClose([row("a", "live")], "gone")).toBeNull();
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
