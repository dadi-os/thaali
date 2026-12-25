import { describe, expect, it } from "vitest";
import { fixtureTab } from "../../../dev/fixtures/web";
import type { NasWebTab } from "../../../types/nas";
import { familyOf } from "./fileGlyphs";
import { markPlan } from "./tabMark";

const tab = (over: Partial<NasWebTab>): NasWebTab => ({ ...fixtureTab("t", "w", 0, false, "t", "https://a.example"), ...over }) as NasWebTab;

describe("markPlan", () => {
  it("shows a loaded page's icon with no badge, and the browser glyph alone before it", () => {
    expect(markPlan(tab({ state: "live", favicon_url: "https://a.example/i.png" }))).toEqual({ primary: { kind: "favicon", url: "https://a.example/i.png" }, badge: null, muted: false });
    expect(markPlan(tab({ state: "live", favicon_url: undefined }))).toEqual({ primary: { kind: "type", icon: "browser" }, badge: null, muted: false });
    expect(markPlan(tab({ state: "live", favicon_url: "x" }), false, "x").primary).toEqual({ kind: "type", icon: "browser" });
  });

  it("keeps an unloaded page to the muted glyph, never its icon", () => {
    expect(markPlan(tab({ state: "frozen", favicon_url: "https://a.example/i.png" }))).toEqual({ primary: { kind: "type", icon: "browser" }, badge: null, muted: true });
  });

  it("shows a file's type with no badge, the folder glyph for a folder, and the file glyph alone for no place or a closed tab", () => {
    expect(markPlan(tab({ kind: "file", path: "file:///var/home/ankur/a.md" }))).toEqual({ primary: { kind: "file", family: "markdown" }, badge: null, muted: false });
    expect(markPlan(tab({ kind: "file", path: "file:///var/home/ankur/notes%20v2.csv" })).primary).toEqual({ kind: "file", family: "data" });
    expect(markPlan(tab({ kind: "file", path: "file:///var/home/ankur/x.unknown" })).primary).toEqual({ kind: "file", family: "generic" });
    expect(markPlan(tab({ kind: "file", path: "file:///var/home/ankur/" })).primary).toEqual({ kind: "type", icon: "folder" });
    expect(markPlan(tab({ kind: "file", path: undefined })).badge).toBeNull();
    expect(markPlan(tab({ kind: "file", path: "file:///a.md" }), true)).toEqual({ primary: { kind: "type", icon: "doc" }, badge: null, muted: true });
  });

  it("shows a busy shell as play with the terminal badge, an idle one as the glyph, a gone or closed one muted", () => {
    expect(markPlan(tab({ kind: "terminal", terminal: { alive: true, busy: true } }))).toEqual({ primary: { kind: "play" }, badge: "terminal", muted: false });
    expect(markPlan(tab({ kind: "terminal", terminal: { alive: true, busy: false } }))).toEqual({ primary: { kind: "type", icon: "terminal" }, badge: null, muted: false });
    expect(markPlan(tab({ kind: "terminal", terminal: { alive: false, busy: true } }))).toEqual({ primary: { kind: "type", icon: "terminal" }, badge: null, muted: true });
    expect(markPlan(tab({ kind: "terminal", terminal: { alive: true, busy: true } }), true).muted).toBe(true);
  });

  it("gives a new tab a mark of its own, never the browser's", () => {
    expect(markPlan(tab({ kind: "new", url: "", state: "frozen" }))).toEqual({ primary: { kind: "type", icon: "search" }, badge: null, muted: false });
  });

  it("maps extensions to families with a generic fallback", () => {
    expect([familyOf("a.TS"), familyOf("b.png"), familyOf("c.pdf"), familyOf("Makefile"), familyOf(".env")]).toEqual(["code", "image", "pdf", "generic", "generic"]);
  });
});
