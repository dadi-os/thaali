import { describe, expect, it } from "vitest";
import { answerReducer, dismissAnswer, promptGone, type AnswerState } from "./promptAnswer";

describe("prompt answer state machine", () => {
  it("sends once: a second send while one is on its way changes nothing", () => {
    const sending = answerReducer({ phase: "idle" }, { type: "send" });
    expect(sending).toEqual({ phase: "sending" });
    expect(answerReducer(sending, { type: "send" })).toBe(sending);
  });

  it("keeps a failure with its reason and can send again", () => {
    const failed = answerReducer({ phase: "sending" }, { type: "failed", code: "frozen", message: "The tab is frozen" });
    expect(failed).toEqual({ phase: "failed", code: "frozen", message: "The tab is frozen" });
    expect(answerReducer(failed, { type: "send" })).toEqual({ phase: "sending" });
  });

  it("ignores a failure nothing was waiting for", () => {
    const idle: AnswerState = { phase: "idle" };
    expect(answerReducer(idle, { type: "failed", code: null, message: "x" })).toBe(idle);
  });

  it("returns to idle when done", () => {
    expect(answerReducer({ phase: "sending" }, { type: "done" })).toEqual({ phase: "idle" });
  });

  it("treats a closed or missing prompt as gone", () => {
    expect(promptGone("prompt_closed")).toBe(true);
    expect(promptGone("not_found")).toBe(true);
    expect(promptGone("busy")).toBe(false);
    expect(promptGone(null)).toBe(false);
  });

  it("never confirms on dismiss", () => {
    expect(dismissAnswer("dialog", "confirm")).toEqual({ accept: false });
    expect(dismissAnswer("dialog", "alert")).toEqual({ accept: true });
    expect(dismissAnswer("beforeunload")).toEqual({ accept: false });
    expect(dismissAnswer("auth")).toEqual({ cancel: true });
    expect(dismissAnswer("file_chooser")).toEqual({ cancel: true });
    expect(dismissAnswer("passkey")).toEqual({ action: "cancel" });
  });
});
