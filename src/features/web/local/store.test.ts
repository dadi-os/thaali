import { beforeEach, describe, expect, it } from "vitest";
import type { NasWebTab } from "../../../types/nas";
import { applyBrowserEvent, litPage, markLit, resetLocal, withLocalState } from "./store";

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
});
