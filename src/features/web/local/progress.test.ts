import { beforeEach, describe, expect, it } from "vitest";
import { applyBrowserEvent, litPage, markLit, resetLocal } from "./store";

const state = (loading: boolean) => ({ kind: "state", tab: "t-a", url: null, title: null, loading, can_back: null, can_forward: null, favicon: null }) as const;

describe("a lit page's load progress", () => {
  beforeEach(() => {
    resetLocal();
    markLit("t-a", "https://docs.fernway.example/guide");
  });

  it("is what the engine last counted, and nothing once the load has ended", () => {
    expect(litPage("t-a")?.progress).toBeNull();
    applyBrowserEvent({ kind: "progress", tab: "t-a", value: 0.1 });
    applyBrowserEvent(state(true));
    expect(litPage("t-a")?.progress).toBe(0.1);
    applyBrowserEvent({ kind: "progress", tab: "t-a", value: 0.74 });
    expect(litPage("t-a")?.progress).toBe(0.74);
    applyBrowserEvent({ kind: "progress", tab: "t-a", value: 1 });
    expect(litPage("t-a")?.progress).toBe(1);
    applyBrowserEvent(state(false));
    expect(litPage("t-a")?.progress).toBeNull();
    applyBrowserEvent({ kind: "progress", tab: "t-a", value: 1 });
    expect(litPage("t-a")?.progress).toBeNull();
  });

  it("is dropped for a tab that is not lit", () => {
    applyBrowserEvent({ kind: "progress", tab: "t-gone", value: 0.5 });
    expect(litPage("t-gone")).toBeUndefined();
  });
});
