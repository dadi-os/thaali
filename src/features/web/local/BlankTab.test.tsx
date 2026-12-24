// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
vi.mock("../../../shared/api", () => ({ nas: { web: { faviconUrl: (url: string) => url } } }));

import { BlankTab, offersFor } from "./BlankTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const blank = { ...fixtureTab("blank", "w", 0, false, "", "about:blank"), where: "local" as const, state: "frozen" as const };
const make = (tabs: NasWebTab[]): NasWebTree => ({ rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [blank, ...tabs] });
const shown = (tree: NasWebTree, onOpen = vi.fn()) => {
  const host = document.createElement("div");
  document.body.append(host);
  act(() => createRoot(host).render(<MemoryRouter><BlankTab tree={tree} tab={blank} onOpen={onOpen} /></MemoryRouter>));
  return { host, onOpen };
};

describe("the blank page", () => {
  it("is a calm prompt, never a dead page, in a workspace with nothing pinned", () => {
    const { host } = shown(make([]));
    expect(host.textContent).toContain("A blank page");
    expect(host.textContent).toContain("Pin a tab");
    expect(host.querySelectorAll("[role=listitem]").length).toBe(0);
  });

  it("offers the pinned tabs, caps them, and opens a bookmark in the same tab", () => {
    const pins = Array.from({ length: 20 }, (_, i) => fixtureTab(`p${i}`, "w", i, true, `Pinned ${i}`, `https://p${i}.example/`));
    const { host, onOpen } = shown(make(pins));
    const tiles = host.querySelectorAll<HTMLButtonElement>("[role=listitem]");
    expect(tiles.length).toBe(12);
    act(() => tiles[0]!.click());
    expect(onOpen).toHaveBeenCalledWith("https://p0.example/");
  });

  it("lists recent tabs newest first, leaving out blank ones and itself, and keeps long titles to one line with the full text in a tooltip", () => {
    const long = "A title that goes on and on and on past any width the page could give it ".repeat(3);
    const tabs = [
      { ...fixtureTab("a", "w", 0, false, "Older", "https://a.example/"), last_used_at: "2026-12-01T00:00:00Z" },
      { ...fixtureTab("b", "w", 1, false, long, "https://b.example/"), last_used_at: "2026-12-02T00:00:00Z" },
      { ...fixtureTab("c", "w", 2, false, "", "about:blank"), last_used_at: "2026-12-03T00:00:00Z" },
    ];
    expect(offersFor(make(tabs), blank).recent.map((t) => t.id)).toEqual(["b", "a"]);
    const { host } = shown(make(tabs));
    const row = host.querySelector<HTMLButtonElement>("section[aria-label=Recent] button")!;
    expect(row.querySelector(".truncate")).not.toBeNull();
    expect(row.title).toBe("https://b.example/");
  });

  it("shows an unloaded pinned tab as its kind\'s glyph and a loaded one with its icon", () => {
    const loaded = { ...fixtureTab("l", "w", 0, true, "Loaded", "https://l.example/"), favicon_url: "icons/l.png" };
    const unloaded = { ...fixtureTab("u", "w", 1, true, "Unloaded", "https://u.example/"), where: "local" as const, state: "frozen" as const, favicon_url: "icons/u.png" };
    const { host } = shown(make([loaded, unloaded]));
    const marks = host.querySelectorAll(".web-mark");
    expect(marks[0]!.querySelector("img")).not.toBeNull();
    expect(marks[1]!.querySelector("img")).toBeNull();
    expect(marks[1]!.querySelectorAll("svg")).toHaveLength(1);
  });
});
