import { describe, expect, it } from "vitest";
import type { NasWebTree } from "../../types/nas";
import { fixtureTab } from "../../dev/fixtures/web";
import { findOpenTab, pageAddress } from "./resolveOpen";

const tree = (urls: Array<[string, string]>): NasWebTree => ({ rev: 1, groups: [], workspaces: [], favorites: [], tabs: urls.map(([workspace, url], at) => fixtureTab(`t${at}`, workspace, at, false, "t", url)) });

describe("the open-or-switch rule", () => {
  it("ignores the fragment and tracking parameters, and keeps what makes a page its own", () => {
    expect(pageAddress("https://a.example/p?utm_source=x&id=7#frag")).toBe("https://a.example/p?id=7");
    expect(pageAddress("https://a.example/p?fbclid=1")).toBe("https://a.example/p");
    expect(pageAddress("https://a.example/p?id=7")).not.toBe(pageAddress("https://a.example/p?id=8"));
    expect(pageAddress("not an address")).toBe("not an address");
  });

  it("finds the tab on the same page in the same workspace only", () => {
    const held = tree([["w1", "https://a.example/p?utm_medium=mail"], ["w2", "https://a.example/q"], ["w1", "about:blank"]]);
    expect(findOpenTab(held, "w1", "https://a.example/p#top")?.id).toBe("t0");
    expect(findOpenTab(held, "w1", "https://a.example/q")).toBeNull();
    expect(findOpenTab(held, "w2", "https://a.example/q")?.id).toBe("t1");
  });

  it("sees a fragment-only difference as one page and other pages of the same site as other pages", () => {
    expect(findOpenTab(tree([["w1", "https://mail.example/u/0/#inbox/abc"]]), "w1", "https://mail.example/u/0/#inbox/def")?.id).toBe("t0");
    expect(findOpenTab(tree([["w1", "https://mail.example/thread/1"]]), "w1", "https://mail.example/thread/2")).toBeNull();
  });
});
