// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
const markThreadRead = vi.hoisted(() => vi.fn());
vi.mock("../../shared/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../shared/api")>()), hath: { markThreadRead } }));

import { applyThreadRead, countAgentMessage, getChatState, type ChatMessage } from "../../contexts/chat";
import { getToasts } from "../../contexts/toasts";
import { useMarkRead } from "./useMarkRead";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ seq }: { seq: number }) {
  useMarkRead("finance", [{ id: "m", seq, content: "hi" } as unknown as ChatMessage], 1, true);
  return null;
}

describe("useMarkRead", () => {
  it("clears the unread count before Hath answers, and brings it back with a toast when the mark fails", async () => {
    applyThreadRead("finance", 1, 0);
    countAgentMessage("finance", { windowVisible: false });
    countAgentMessage("finance", { windowVisible: false });
    let reject!: (error: Error) => void;
    markThreadRead.mockReturnValueOnce(new Promise((_, no) => (reject = no)));
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root.render(<Probe seq={3} />));
    expect(markThreadRead).toHaveBeenCalledWith("finance", 3);
    expect(getChatState().unread.finance).toBe(0);
    await act(async () => reject(new Error("HTTP 502")));
    expect(getChatState().unread.finance).toBe(2);
    expect(getChatState().readSeq.finance).toBe(1);
    expect(getToasts().some((toast) => toast.title === "Couldn't mark the chat read")).toBe(true);
    act(() => root.unmount());
  });
});
