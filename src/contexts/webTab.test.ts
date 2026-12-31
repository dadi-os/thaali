import { afterEach, describe, expect, it, vi } from "vitest";
import { getBlankPage, getOpenTab, openBlankPage, resetOpenTab, setOpenTab, showPrevious, subscribeOpenTab } from "./webTab";

afterEach(() => resetOpenTab());

describe("the blank page", () => {
  it("takes the place of the open tab, which it is not one of", () => {
    setOpenTab("a");
    const heard = vi.fn();
    const stop = subscribeOpenTab(heard);
    openBlankPage("t-1", "w", "a");
    stop();
    expect(getBlankPage()).toEqual({ id: "t-1", workspace: "w", after: "a" });
    expect(getOpenTab()).toBeNull();
    expect(heard).toHaveBeenCalledOnce();
  });

  it("asked for again in its workspace stays as it is", () => {
    openBlankPage("t-1", "w", "a");
    const first = getBlankPage();
    const heard = vi.fn();
    const stop = subscribeOpenTab(heard);
    openBlankPage("t-2", "w");
    stop();
    expect(getBlankPage()).toBe(first);
    expect(heard).not.toHaveBeenCalled();
  });

  it("follows to another workspace under the id it holds, with no tab to sit after there", () => {
    openBlankPage("t-1", "w", "a");
    openBlankPage("t-2", "v", "b");
    expect(getBlankPage()).toEqual({ id: "t-1", workspace: "v" });
  });

  it.each([["a tab", "a"], ["nothing", null]])("is left by going to %s", (_what, to) => {
    openBlankPage("t-1", "w");
    const heard = vi.fn();
    const stop = subscribeOpenTab(heard);
    setOpenTab(to);
    stop();
    expect(getBlankPage()).toBeNull();
    expect(getOpenTab()).toBe(to);
    expect(heard).toHaveBeenCalledOnce();
  });
});

describe("going back from a tab that is hidden", () => {
  const all = () => true;

  it("shows the tabs that were on show before it, newest first, each once", () => {
    for (const tab of ["p-a", "p-b", "p-c", "p-b"]) setOpenTab(tab);
    expect(showPrevious("p-b", all)).toBe(true);
    expect(getOpenTab()).toBe("p-c");
    expect(showPrevious("p-c", all)).toBe(true);
    expect(getOpenTab()).toBe("p-a");
    expect(showPrevious("p-a", all)).toBe(false);
    expect(getOpenTab()).toBe("p-a");
  });

  it("passes over a tab that is gone, and never comes back to the one hidden", () => {
    for (const tab of ["q-a", "q-b", "q-c"]) setOpenTab(tab);
    expect(showPrevious("q-c", (id) => id !== "q-b")).toBe(true);
    expect(getOpenTab()).toBe("q-a");
    expect(showPrevious("q-a", (id) => id.startsWith("q-"))).toBe(false);
  });

  it("leaves the blank page for the tab it came up over", () => {
    setOpenTab("r-a");
    openBlankPage("t-1", "w");
    expect(showPrevious(null, (id) => id === "r-a")).toBe(true);
    expect(getOpenTab()).toBe("r-a");
    expect(getBlankPage()).toBeNull();
  });
});
