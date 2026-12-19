import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/desktop/overlay", () => ({ onChipKey: vi.fn(), sendChipKey: vi.fn() }));

import type { NasWebFillItem } from "../../../types/nas";
import { chipItems, moveHighlight } from "./ChipList";
import { applyBrowserEvent, fieldOf, markLit, onChipKey, resetLocal } from "./store";

const item = (id: string, match: NasWebFillItem["match"], type: NasWebFillItem["type"] = "login"): NasWebFillItem => ({ id, name: id, type, match });

describe("field suggestion", () => {
  beforeEach(resetLocal);

  it("lists this site's logins first, then siblings, and never other sites, cards or codes", () => {
    const shown = chipItems([item("sibling", "parent"), item("other", "other"), item("here", "exact"), item("card", "exact", "card"), item("code", "exact", "totp")]);
    expect(shown.map((i) => i.id)).toEqual(["here", "sibling"]);
  });

  it("lists at most four", () => {
    expect(chipItems(Array.from({ length: 9 }, (_, i) => item(`i${i}`, "exact")))).toHaveLength(4);
  });

  it("starts with nothing highlighted and wraps", () => {
    expect(moveHighlight(-1, "down", 3)).toBe(0);
    expect(moveHighlight(2, "down", 3)).toBe(0);
    expect(moveHighlight(0, "up", 3)).toBe(2);
    expect(moveHighlight(-1, "up", 3)).toBe(2);
    expect(moveHighlight(0, "enter", 3)).toBeNull();
    expect(moveHighlight(0, "down", 0)).toBeNull();
  });

  it("keeps the focused field of a tab until it blurs or the page changes", () => {
    markLit("t1", "https://a.example/login");
    applyBrowserEvent({ kind: "field", tab: "t1", field: "password", x: 1, y: 2, w: 3, h: 4 });
    expect(fieldOf("t1")).toEqual({ field: "password", x: 1, y: 2, w: 3, h: 4 });
    applyBrowserEvent({ kind: "state", tab: "t1", url: "https://a.example/next", title: null, loading: null, can_back: null, can_forward: null, favicon: null });
    expect(fieldOf("t1")).toBeUndefined();
    applyBrowserEvent({ kind: "field", tab: "t1", field: "username", x: 1, y: 2, w: 3, h: 4 });
    applyBrowserEvent({ kind: "field_blur", tab: "t1" });
    expect(fieldOf("t1")).toBeUndefined();
  });

  it("passes the page's keys to listeners", () => {
    const heard: string[] = [];
    const stop = onChipKey((tab, key) => heard.push(`${tab}:${key}`));
    applyBrowserEvent({ kind: "chip_key", tab: "t1", key: "down" });
    stop();
    applyBrowserEvent({ kind: "chip_key", tab: "t1", key: "up" });
    expect(heard).toEqual(["t1:down"]);
  });
});
