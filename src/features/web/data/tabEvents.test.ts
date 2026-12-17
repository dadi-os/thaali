import { describe, expect, it } from "vitest";
import type { NasWebDownload, NasWebPrompt } from "../../../types/nas";
import { addPrompt, applyDownload, isTabEvent, removePrompt } from "./tabEvents";

const prompt = (id: string): NasWebPrompt => ({ id, kind: "beforeunload", created_at: "2026-12-16T10:00:00Z", payload: { message: "" } });
const download = (state: NasWebDownload["state"], progress?: number): NasWebDownload => ({ type: "tab_download", tab: "t1", id: "d1", name: "a.pdf", state, progress });

describe("tab event reducers", () => {
  it("adds a prompt once and in order", () => {
    const first = addPrompt([], prompt("a"));
    const both = addPrompt(first, prompt("b"));
    expect(addPrompt(both, prompt("a")).map((held) => held.id)).toEqual(["a", "b"]);
  });

  it("removes a prompt whoever closed it", () => {
    expect(removePrompt([prompt("a"), prompt("b")], "a").map((held) => held.id)).toEqual(["b"]);
  });

  it("replaces a download's report and never undoes a finished one", () => {
    const progressed = applyDownload([download("started")], download("progress", 0.5));
    expect(progressed).toEqual([download("progress", 0.5)]);
    const done = applyDownload(progressed, download("done"));
    expect(applyDownload(done, download("progress", 0.9))).toEqual([download("done")]);
  });

  it("recognises its events", () => {
    expect(isTabEvent({ type: "tab_prompt" })).toBe(true);
    expect(isTabEvent({ type: "tab_state" })).toBe(false);
    expect(isTabEvent(null)).toBe(false);
  });
});
