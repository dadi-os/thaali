import { describe, expect, it } from "vitest";
import { SENT_KEPT, flushed, follows, idle, navigated } from "./sync";

const A = "file:///var/home/ankur/a/";
const B = "file:///var/home/ankur/b/";
const C = "file:///var/home/ankur/c.ts";

describe("live place sync", () => {
  it("follows a place another device chose", () => {
    expect(follows(idle, A, B)).toBe(true);
  });

  it("ignores the place on show and the echo of its own writes, even a stale echo after moving on", () => {
    expect(follows(idle, A, A)).toBe(false);
    const sent = flushed(flushed(idle, A), B);
    expect(follows(sent, B, B)).toBe(false);
    expect(follows(sent, B, A)).toBe(false);
    expect(follows(sent, B, C)).toBe(true);
  });

  it("ignores a place the box says this device wrote, and follows another device's", () => {
    expect(follows(idle, A, B, "thaali-1", "thaali-1")).toBe(false);
    expect(follows(idle, A, B, "thaali-2", "thaali-1")).toBe(true);
  });

  it("lets a place waiting to be sent win over an arrival", () => {
    expect(follows(navigated(idle), A, B)).toBe(false);
    expect(follows(flushed(navigated(idle), B), B, C)).toBe(true);
  });

  it("remembers a bounded number of its writes, each once", () => {
    let sync = idle;
    for (let n = 0; n < SENT_KEPT + 3; n += 1) {
      sync = flushed(sync, `file:///p${n}`);
    }
    sync = flushed(sync, "file:///p10");
    expect(sync.sent).toHaveLength(SENT_KEPT);
    expect(new Set(sync.sent).size).toBe(SENT_KEPT);
    expect(sync.sent[sync.sent.length - 1]).toBe("file:///p10");
  });
});
