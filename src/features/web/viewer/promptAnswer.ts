import type { NasWebPromptAnswer, NasWebPromptKind } from "../../../types/nas";

/** Where answering one prompt stands: nothing sent, a reply on its way, or one that failed (kept with its reason so the person can try again). */
export type AnswerState = { phase: "idle" } | { phase: "sending" } | { phase: "failed"; code: string | null; message: string };

/** What happens to an answer. */
export type AnswerEvent = { type: "send" } | { type: "failed"; code: string | null; message: string } | { type: "done" };

/**
 * The prompt state machine: `send` is ignored while a reply is already on its way (a double press never answers twice); a failure returns to
 * a state that can send again; `done` (the prompt closed, or Nas said it was already answered) returns to idle.
 */
export function answerReducer(state: AnswerState, event: AnswerEvent): AnswerState {
  switch (event.type) {
    case "send":
      return state.phase === "sending" ? state : { phase: "sending" };
    case "failed":
      return state.phase === "sending" ? { phase: "failed", code: event.code, message: event.message } : state;
    case "done":
      return { phase: "idle" };
  }
}

/** Whether a Nas error type says the prompt is already gone, so answering again is moot: the question was answered elsewhere or closed by the page. */
export function promptGone(code: string | null): boolean {
  return code === "prompt_closed" || code === "not_found";
}

/** The answer a dismissed prompt stands for: Escape or a press outside never confirms. A page's alert has nothing to refuse, so it is acknowledged. */
export function dismissAnswer(kind: NasWebPromptKind, type?: string): NasWebPromptAnswer {
  switch (kind) {
    case "dialog":
      return { accept: type === "alert" };
    case "beforeunload":
      return { accept: false };
    case "auth":
    case "file_chooser":
      return { cancel: true };
    case "passkey":
      return { action: "cancel" };
  }
}
