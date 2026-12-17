import { useReducer } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { webErrorType } from "../../../shared/api/nas/web";
import type { NasWebPrompt, NasWebPromptAnswer } from "../../../types/nas";
import { webPromptsKey } from "../data/keys";
import { removePrompt } from "../data/tabEvents";
import { answerReducer, promptGone, type AnswerState } from "./promptAnswer";

/** Answers one prompt of a tab: `answer` sends the reply once (a second press while it is on its way does nothing), and the prompt leaves the held list when Nas takes it or says it was already gone. */
export function usePromptAnswer(tab: string, prompt: NasWebPrompt): { state: AnswerState; answer: (answer: NasWebPromptAnswer) => Promise<void> } {
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(answerReducer, { phase: "idle" } as AnswerState);
  const answer = async (reply: NasWebPromptAnswer): Promise<void> => {
    if (state.phase === "sending") {
      return;
    }
    dispatch({ type: "send" });
    try {
      await nas.web.answerPrompt(tab, prompt.id, reply);
    } catch (error) {
      const code = webErrorType(error);
      if (!promptGone(code)) {
        dispatch({ type: "failed", code, message: error instanceof Error ? error.message : String(error) });
        return;
      }
    }
    queryClient.setQueryData<NasWebPrompt[]>(webPromptsKey(tab), (held) => removePrompt(held ?? [], prompt.id));
    dispatch({ type: "done" });
  };
  return { state, answer };
}
