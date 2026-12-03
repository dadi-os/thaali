// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation } from "../../contexts/chat";
import type { PresenceMap } from "../../contexts/presence";
const stopAgent = vi.hoisted(() => vi.fn());
vi.mock("../../shared/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../shared/api")>()), hath: { stopAgent } }));

import { ConversationList } from "./list";
import { getToasts, resetToasts } from "../../contexts/toasts";
import { installContextMenu, type ContextRequest } from "../../shared/interaction/contextMenu";
import type { Action } from "../../shared/interaction/actions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const conv = (id: string, lastAt: string): Conversation => ({ agent_id: id, agent_name: id, last_message: `from ${id}`, last_at: lastAt, from_user: false });
const CONVERSATIONS = [conv("older", "2026-11-27T10:00:00.000Z"), conv("today", "2026-11-30T19:00:00.000Z"), conv("yesterday", "2026-11-29T12:00:00.000Z"), conv("worker", "2026-11-30T18:00:00.000Z")];

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(presences: PresenceMap) {
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ConversationList
            conversations={CONVERSATIONS}
            selectedAgentId={null}
            historyStatus="ready"
            historyError={null}
            onRetry={() => {}}
            presences={presences}
            icons={{}}
            unread={{}}
            offline={false}
            wide={false}
            now={NOW}
            onOpenAgent={() => {}}
            onShowDetails={() => {}}
            onDismissKeyboard={() => {}}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
}

const headings = () => [...host.querySelectorAll(".ui-label")].map((el) => el.textContent);
const rows = () => [...host.querySelectorAll(".rail-row")].map((el) => el.textContent?.match(/^(older|today|yesterday|worker)/)?.[1]);

describe("ConversationList", () => {
  it("lists everyone newest first under one Idle heading below Now, with no Now or day headings", () => {
    render({ worker: { state: "working", activity: null, waiting_on: [], since: null } });
    expect(host.querySelectorAll(".now-tile")).toHaveLength(1);
    expect(headings()).toEqual(["Idle", "3"]);
    expect(rows()).toEqual(["today", "yesterday", "older"]);
  });

  it("has no heading at all while nobody is live", () => {
    render({});
    expect(host.querySelectorAll(".now-tile")).toHaveLength(0);
    expect(headings()).toEqual([]);
    expect(rows()).toEqual(["today", "worker", "yesterday", "older"]);
  });
});

describe("Stop from the list", () => {
  const working = { worker: { state: "working" as const, activity: null, waiting_on: [], since: null } };

  async function stopWorker(): Promise<void> {
    let request: ContextRequest | null = null;
    const stopMenu = installContextMenu((next) => (request = next));
    act(() => {
      host.querySelector(".now-tile")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }));
    });
    stopMenu();
    const stop = ((request as ContextRequest | null)?.actions ?? []).find((entry): entry is Action => entry !== "separator" && entry.id === "conversation.stop")!;
    act(() => void stop.run());
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((button) => button.textContent === "Stop")!;
    await act(async () => {
      confirm.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }

  it("asks first, then says Stopping and then Stopped in a toast, never in a popover", async () => {
    resetToasts();
    stopAgent.mockResolvedValue({ agent_id: "worker", was_working: true, stopped_tasks: [], halt_failed: [] });
    render(working);
    await stopWorker();
    expect(stopAgent).toHaveBeenCalledWith("worker");
    const shown = getToasts().filter((toast) => !toast.leaving).map((toast) => [toast.tone, toast.title, toast.body, toast.persistent]);
    expect(shown).toEqual([["ok", "Stopped worker.", "It stays stopped until you or another agent message it.", false]]);
  });

  it("says which helpers could not be halted, as an error that stays until dismissed", async () => {
    resetToasts();
    stopAgent.mockResolvedValue({ agent_id: "worker", was_working: true, stopped_tasks: [], halt_failed: [{ task: "task/browser/9c41e2", error: "no answer" }] });
    render(working);
    await stopWorker();
    const shown = getToasts().filter((toast) => !toast.leaving);
    expect(shown.map((toast) => [toast.tone, toast.body, toast.persistent])).toEqual([["error", "Could not halt browser/9c41e2: no answer", true]]);
  });

  it("says a failed stop as an error that stays until dismissed", async () => {
    resetToasts();
    stopAgent.mockRejectedValue(new Error("hath is down"));
    render(working);
    await stopWorker();
    const shown = getToasts().filter((toast) => !toast.leaving);
    expect(shown.map((toast) => [toast.tone, toast.title, toast.persistent])).toEqual([["error", "Could not stop worker", true]]);
  });
});
