import { beforeEach, describe, expect, it } from "vitest";
import type { NasWebTab } from "../../../types/nas";
import { applyBrowserEvent, askOf, clearAsk, litPage, markLit, resetLocal, withLocalState, withLocalTree } from "./store";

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
    const tree = { rev: 1, workspaces: [], folders: [], tabs: [pointer, other] };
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

  it("asks what a page waits on one at a time, oldest first, and stops asking what the page moved on from", () => {
    const ask = (id: number, permissions: string[]) => applyBrowserEvent({ kind: "permission", id, tab: "t1", workspace: "w", origin: "https://a.test", permissions });
    ask(1, ["camera", "microphone"]);
    ask(2, ["notifications"]);
    expect(askOf("t1")).toMatchObject({ id: 1, permissions: ["camera", "microphone"] });
    clearAsk("t1", 1);
    expect(askOf("t1")?.id).toBe(2);
    applyBrowserEvent({ kind: "permission_ended", id: 2, tab: "t1" });
    expect(askOf("t1")).toBeUndefined();
  });
});
