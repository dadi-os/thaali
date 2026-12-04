import { describe, expect, it, vi } from "vitest";

vi.mock("./log", () => ({ logLine: vi.fn() }));
import { logLine } from "./log";
import { loadMarkFont } from "./fonts";

const face = {} as FontFace;

describe("loadMarkFont", () => {
  it("is true once both weights load, and loads them for the mark's own text", async () => {
    const load = vi.fn(async () => [face]);
    expect(await loadMarkFont({ load })).toBe(true);
    expect(load).toHaveBeenCalledWith('500 1em "Noto Sans Gujarati"', "દાદી");
    expect(load).toHaveBeenCalledWith('600 1em "Noto Sans Gujarati"', "દાદી");
  });

  it("logs mark_font_unavailable when a face is missing or fails, and never throws", async () => {
    expect(await loadMarkFont({ load: vi.fn(async () => []) })).toBe(false);
    expect(await loadMarkFont({ load: vi.fn(async () => { throw new Error("NetworkError"); }) })).toBe(false);
    expect(logLine).toHaveBeenCalledWith("warn", expect.any(String), "mark_font_unavailable");
  });
});
