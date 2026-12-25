import { describe, expect, it } from "vitest";
import { DETAIL_MIN_PX, folderBounds, listBounds } from "./layout";

describe("the vault's columns", () => {
  it.each([800, 836, 1100, 1600])("keep room for the open item however wide the others are dragged, on a %i px page", (width) => {
    const folders = folderBounds(width);
    for (const chosen of [folders.min, folders.fallback, folders.max]) {
      const rest = width - chosen;
      expect(rest - listBounds(rest).max).toBeGreaterThanOrEqual(DETAIL_MIN_PX);
    }
  });

  it("give the open item the most room by default", () => {
    const folders = folderBounds(836).fallback;
    const rest = 836 - folders;
    const list = listBounds(rest).fallback;
    expect(rest - list).toBeGreaterThan(list);
  });
});
