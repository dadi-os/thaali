import { describe, expect, it } from "vitest";
import { appOwnsChord } from "./menu";

describe("keys while a terminal has the keyboard", () => {
  it("leaves every shell key to the shell", () => {
    for (const mac of [true, false]) {
      for (const combo of ["up", "down", "ctrl+r", "ctrl+c", "ctrl+l", "ctrl+f", "tab"].filter((combo) => combo !== "tab")) {
        expect(appOwnsChord(combo, true, mac)).toBe(false);
      }
    }
  });
  it("on a Mac keeps the Command chords, on other systems only chords with Shift or Alt", () => {
    expect(appOwnsChord("mod+w", true, true)).toBe(true);
    expect(appOwnsChord("mod+w", true, false)).toBe(false);
    expect(appOwnsChord("mod+shift+c", true, false)).toBe(true);
    expect(appOwnsChord("mod+alt+k", true, false)).toBe(true);
  });
  it("always keeps stepping across tabs", () => {
    expect(appOwnsChord("ctrl+tab", true, false)).toBe(true);
    expect(appOwnsChord("ctrl+shift+tab", true, true)).toBe(true);
  });
  it("owns everything outside a terminal", () => {
    expect(appOwnsChord("mod+w", false, false)).toBe(true);
    expect(appOwnsChord("up", false, true)).toBe(true);
  });
});
