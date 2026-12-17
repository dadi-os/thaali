import { describe, expect, it } from "vitest";
import { acceptsInput, viewerStatus, type StatusInput } from "./status";

const base: StatusInput = { tab: { state: "live" }, session: { phase: "live" }, meshOnline: true, wakeRefused: null };
const kind = (patch: Partial<StatusInput>) => viewerStatus({ ...base, ...patch }).kind;

describe("viewer status", () => {
  it("is live while the tab and its session are", () => {
    expect(kind({})).toBe("live");
    expect(acceptsInput(viewerStatus(base))).toBe(true);
  });

  it("puts an unreachable box before everything", () => {
    expect(kind({ meshOnline: false, tab: { state: "frozen" } })).toBe("unreachable");
  });

  it("lets the tab's state win over its session", () => {
    expect(kind({ tab: { state: "frozen" }, session: null })).toBe("frozen");
    expect(kind({ tab: { state: "waking" } })).toBe("waking");
    expect(kind({ tab: { state: "crashed", crash_reason: "out of memory" } })).toBe("crashed");
  });

  it("shows a refused wake on a frozen tab", () => {
    expect(viewerStatus({ ...base, tab: { state: "frozen" }, wakeRefused: { code: "busy", message: "no memory" } })).toMatchObject({ kind: "wake-refused", code: "busy" });
  });

  it("follows the session's phases", () => {
    expect(kind({ session: null })).toBe("connecting");
    expect(kind({ session: { phase: "connecting" } })).toBe("connecting");
    expect(kind({ session: { phase: "reconnecting", error: "dropped" } })).toBe("reconnecting");
    expect(kind({ session: { phase: "failed", error: "gone" } })).toBe("failed");
  });

  it("names a stream Nas refused, apart from one that failed", () => {
    expect(viewerStatus({ ...base, session: { phase: "failed", error: "HTTP 429", refused: "stream_limit" } })).toEqual({ kind: "refused", code: "stream_limit" });
    expect(viewerStatus({ ...base, session: { phase: "failed", error: "HTTP 503", refused: "encoder_unavailable" } })).toEqual({ kind: "refused", code: "encoder_unavailable" });
  });

  it("takes input only while live", () => {
    expect(acceptsInput(viewerStatus({ ...base, session: { phase: "failed", error: "x" } }))).toBe(false);
    expect(acceptsInput(viewerStatus({ ...base, tab: { state: "frozen" } }))).toBe(false);
  });
});
