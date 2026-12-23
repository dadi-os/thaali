import { describe, expect, it } from "vitest";
import { createPopupGate, REQUEST_REPEAT_MS } from "./popupGate";

describe("one window-open request is one tab", () => {
  it("lets a request through once, however many times the engine reports it", () => {
    const gate = createPopupGate();
    expect(gate("t1", "https://accounts.google.com/gsi/select", 0)).toBe(true);
    expect(gate("t1", "https://accounts.google.com/gsi/select", 1_100)).toBe(false);
  });

  it("treats another address or another opener as another request", () => {
    const gate = createPopupGate();
    expect(gate("t1", "https://a.example/", 0)).toBe(true);
    expect(gate("t1", "https://b.example/", 10)).toBe(true);
    expect(gate("t2", "https://a.example/", 20)).toBe(true);
  });

  it("lets the same page be opened again later", () => {
    const gate = createPopupGate();
    expect(gate("t1", "https://a.example/", 0)).toBe(true);
    expect(gate("t1", "https://a.example/", REQUEST_REPEAT_MS + 1)).toBe(true);
  });
});
