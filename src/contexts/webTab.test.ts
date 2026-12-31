import { afterEach, describe, expect, it, vi } from "vitest";
import { getBlankPage, getOpenTab, openBlankPage, setOpenTab, subscribeOpenTab } from "./webTab";

afterEach(() => setOpenTab(null));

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
