import { beforeEach, describe, expect, it, vi } from "vitest";
import { getToasts, pressToast, resetToasts, submitToast } from "../../contexts/toasts";
import type { NasWebTab } from "../../types/nas";
import { fixtureTab } from "../../dev/fixtures/web";
import { isAway, pinAddressFrom, pinnedAddress, pinUpdateCase, pinWords, updatePinnedTab } from "./pin";
import { tabName } from "./tree";

const pinned = (extra: Partial<NasWebTab>): NasWebTab => ({ ...fixtureTab("t1", "w", 0, true, "Docs page", "https://docs.example/start"), pinned_url: "https://docs.example/start", state: "live", ...extra });

describe("pinned tab as a bookmark", () => {
  beforeEach(resetToasts);

  it("stands the current address in for a missing bookmark, only on screen", () => {
    expect(pinnedAddress(pinned({ pinned_url: undefined }))).toBe("https://docs.example/start");
    expect(isAway(pinned({ pinned_url: undefined, url: "https://other.example/" }))).toBe(false);
  });

  it("names the tab by the bookmark's site at home and by the page away", () => {
    expect(tabName(pinned({}))).toBe("docs.example");
    expect(tabName(pinned({ url: "https://docs.example/deep", title: "Deep page" }))).toBe("Deep page");
    expect(isAway(pinned({ url: "https://docs.example/deep" }))).toBe(true);
  });

  it("tells the three cases of Update pinned tab", () => {
    expect(pinUpdateCase(pinned({ url: "https://docs.example/deep" }))).toBe("update");
    expect(pinUpdateCase(pinned({}))).toBe("current");
    expect(pinUpdateCase(pinned({ state: "frozen" }))).toBe("edit");
    expect(pinUpdateCase({ ...pinned({}), pinned: false })).toBe("none");
  });

  it("updates to the page it is on and can undo", async () => {
    const setPinnedUrl = vi.fn().mockResolvedValue(undefined);
    await updatePinnedTab(pinned({ url: "https://www.docs.example/deep/" }), { setPinnedUrl, failure: String });
    expect(setPinnedUrl).toHaveBeenCalledWith("t1", "https://www.docs.example/deep/");
    const [toast] = getToasts();
    expect(toast!.title).toBe("Pinned tab updated to docs.example/deep");
    pressToast(toast!.id, 0);
    expect(setPinnedUrl).toHaveBeenLastCalledWith("t1", "https://docs.example/start");
  });

  it("asks for the address when the page is not running, and sends only the bookmark on Confirm", async () => {
    const setPinnedUrl = vi.fn().mockResolvedValue(undefined);
    await updatePinnedTab(pinned({ state: "frozen" }), { setPinnedUrl, failure: String });
    const [toast] = getToasts();
    expect(toast!.edit).toMatchObject({ value: "https://docs.example/start", confirmLabel: "Confirm" });
    await submitToast(toast!.id, "wiki.example");
    expect(setPinnedUrl).toHaveBeenCalledWith("t1", "https://wiki.example");
    expect(getToasts()[0]!.leaving).toBe(true);
  });

  it("shows why an address was refused and keeps the toast", async () => {
    const setPinnedUrl = vi.fn().mockRejectedValue(new Error("invalid_url"));
    await updatePinnedTab(pinned({ state: "frozen" }), { setPinnedUrl, failure: (e) => (e as Error).message });
    const [toast] = getToasts();
    await submitToast(toast!.id, "how do I cook rice");
    expect(getToasts()[0]!.edit!.error).toBe("That is not a web address");
    expect(setPinnedUrl).not.toHaveBeenCalled();
    await submitToast(toast!.id, "wiki.example");
    expect(getToasts()[0]!.edit!.error).toBe("invalid_url");
    expect(getToasts()[0]!.leaving).toBe(false);
  });

  it("reads host and path as words", () => {
    expect(pinWords("https://www.a.example/")).toBe("a.example");
    expect(pinAddressFrom("a.example")).toEqual({ url: "https://a.example" });
  });
});
