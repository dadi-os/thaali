import { beforeEach, describe, expect, it } from "vitest";
import type { NasWebTab } from "../../../types/nas";
import { afterFirstPaint, applyBrowserEvent, litPage, markLit, resetLocal, withLocalState, withLocalTree } from "./store";

const pointer = { id: "t1", workspace_id: "w", where: "local", state: "frozen", url: "https://a.test/", title: "A", loading: false, can_back: false, can_forward: false } as NasWebTab;
const state = (patch: object) => ({ kind: "state", tab: "t1", url: null, title: null, loading: null, can_back: null, can_forward: null, favicon: null, ...patch }) as never;

describe("local tab store", () => {
  beforeEach(resetLocal);

  it("shows a tab that is not lit as a dim pointer and a lit one as live with the page's own state", () => {
    expect(withLocalState(pointer).state).toBe("frozen");
    markLit("t1", "https://a.test/");
    applyBrowserEvent(state({ url: "https://a.test/next", title: "Next", loading: false, can_back: true }));
    const seen = withLocalState(pointer);
    expect(seen).toMatchObject({ state: "live", url: "https://a.test/next", title: "Next", loading: false, can_back: true });
  });

  it("goes dim when the engine discards the page, and ignores late events for a tab that is gone", () => {
    markLit("t1", "https://a.test/");
    applyBrowserEvent({ kind: "discarded", tab: "t1", reason: "memory" });
    expect(litPage("t1")).toBeUndefined();
    applyBrowserEvent(state({ title: "late" }));
    expect(litPage("t1")).toBeUndefined();
  });

  it("leaves box tabs alone", () => {
    const box = { ...pointer, where: "box", state: "live" } as NasWebTab;
    expect(withLocalState(box)).toBe(box);
  });

  it("gives back the same objects while nothing about a tab changed, so one page's title does not redraw every row", () => {
    const other = { ...pointer, id: "t2" } as NasWebTab;
    const tree = { rev: 1, workspaces: [], tabs: [pointer, other] };
    markLit("t1", "https://a.test/");
    markLit("t2", "https://b.test/");
    const first = withLocalTree(tree);
    expect(withLocalTree(tree)).toBe(first);
    applyBrowserEvent(state({ title: "Changed" }));
    const second = withLocalTree(tree);
    expect(second).not.toBe(first);
    expect(second.tabs[1]).toBe(first.tabs[1]);
    expect(second.tabs[0]).not.toBe(first.tabs[0]);
  });

  it("waits for the first load to finish before the page view is shown, and never longer than the limit", async () => {
    markLit("t1", "https://a.test/");
    let shown = false;
    const first = afterFirstPaint("t1", 5000).then(() => (shown = true));
    await Promise.resolve();
    expect(shown).toBe(false);
    applyBrowserEvent(state({ loading: false }));
    await first;
    expect(shown).toBe(true);
    markLit("t2", "https://b.test/");
    await expect(afterFirstPaint("t2", 20)).resolves.toBeUndefined();
  });
});
