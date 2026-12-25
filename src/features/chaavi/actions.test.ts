import { describe, expect, it, vi } from "vitest";
import type { ChaaviItem } from "../../types/chaavi";
import { itemActions } from "./actions";

const ids = (item: Partial<ChaaviItem>) =>
  itemActions({ type: "secureNote", name: "n", favorite: false, ...item } as ChaaviItem, { edit: vi.fn(), toggleFavorite: vi.fn(), remove: vi.fn() }).flatMap((row) => (row === "separator" ? [] : [row.id]));

describe("vault item actions", () => {
  it("leaves out Open (a click selects) and Add to favorites (a drop on Favorites)", () => {
    expect(ids({})).toEqual(["edit", "copy-name", "delete"]);
  });

  it("keeps Remove from favorites for a starred item, the one way to unstar a row", () => {
    expect(ids({ favorite: true })).toEqual(["edit", "favorite", "copy-name", "delete"]);
  });
});
