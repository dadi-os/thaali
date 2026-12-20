import { describe, expect, it } from "vitest";
import { forgetSnapshot, rememberSnapshot, snapshotOf } from "./snapshots";

describe("page pictures", () => {
  it("keeps the newest picture of a tab and the eight tabs seen last", () => {
    for (let n = 0; n < 10; n += 1) {
      rememberSnapshot(`t${n}`, `picture ${n}`);
    }
    expect(snapshotOf("t0")).toBeUndefined();
    expect(snapshotOf("t1")).toBeUndefined();
    expect(snapshotOf("t9")).toBe("picture 9");
    rememberSnapshot("t2", "newer");
    rememberSnapshot("t10", "x");
    expect(snapshotOf("t2")).toBe("newer");
    expect(snapshotOf("t3")).toBeUndefined();
    forgetSnapshot("t2");
    expect(snapshotOf("t2")).toBeUndefined();
  });
});
