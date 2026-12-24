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
import { getNote } from "../../contexts/note";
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

function render(presences: PresenceMap, unread: Record<string, number> = {}) {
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
            unread={unread}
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

const rows = () => [...host.querySelectorAll(".rail-row")].map((el) => el.textContent?.match(/^(older|today|yesterday|worker)/)?.[1]);

const tiles = () => [...host.querySelectorAll(".now-tile")].map((el) => el.textContent);
const rowOf = (id: string) => [...host.querySelectorAll<HTMLElement>(".rail-row")].find((el) => el.textContent?.startsWith(id))!;

describe("ConversationList", () => {
  it("pins only the agent with unread messages and lists everyone else newest first with no heading at all", () => {
    render({ worker: { state: "working", activity: null, waiting_on: [], since: null } }, { yesterday: 2 });
    expect(host.querySelectorAll(".now-tile")).toHaveLength(1);
    expect(tiles()[0]).toContain("yesterday");
    expect(host.querySelectorAll("h2")).toHaveLength(0);
    expect(rows()).toEqual(["today", "worker", "older"]);
  });

  it("has no pinned group and no heading while nothing is unread, working agents included in the one list", () => {
    render({ worker: { state: "working", activity: "Reading piazza.com", waiting_on: [], since: null } });
    expect(host.querySelectorAll(".now-tile")).toHaveLength(0);
    expect(host.querySelectorAll("h2")).toHaveLength(0);
    expect(rows()).toEqual(["today", "worker", "yesterday", "older"]);
  });

  it("opens a status slot beside a working or waiting agent's name and shows its activity or what it waits on instead of its last message", () => {
    render({ worker: { state: "working", activity: "Reading piazza.com", waiting_on: [], since: null }, today: { state: "waiting", activity: null, waiting_on: [{ kind: "agent", agent_id: "career-manager" }], since: null } });
    expect(rowOf("worker").textContent).toContain("Reading piazza.com");
    expect(rowOf("worker").textContent).not.toContain("from worker");
    expect(rowOf("worker").querySelector("[data-status-slot]")?.getAttribute("data-status-slot")).toBe("working");
    expect(rowOf("today").textContent).toContain("Waiting on career-manager");
    expect(rowOf("today").querySelector("[data-status-slot]")?.getAttribute("data-status-slot")).toBe("waiting");
    expect(rowOf("yesterday").textContent).toContain("from yesterday");
    expect(rowOf("yesterday").querySelector("[data-status-slot]")).toBeNull();
  });

  it("draws no icon or avatar anywhere in the list", () => {
    render({ worker: { state: "working", activity: null, waiting_on: [], since: null } }, { yesterday: 2 });
    expect(host.querySelector(".agent-avatar")).toBeNull();
  });

  it("pins by unread count alone: a bubble on the right edge, with the status slot beside the name when also working", () => {
    render({ worker: { state: "working", activity: "Reading piazza.com", waiting_on: [], since: null } }, { worker: 3, yesterday: 120 });
    expect(host.querySelectorAll(".now-tile")).toHaveLength(2);
    const pinned = (id: string) => [...host.querySelectorAll<HTMLElement>(".now-tile")].find((el) => el.getAttribute("aria-label")?.startsWith(id))!;
    expect(pinned("worker").getAttribute("aria-label")).toBe("worker, working, Reading piazza.com, 3 unread");
    expect(pinned("worker").querySelector("[data-status-slot]")?.getAttribute("data-status-slot")).toBe("working");
    expect(pinned("worker").querySelector("[data-unread-bubble]")?.textContent).toBe("3");
    expect(pinned("yesterday").querySelector("[data-status-slot]")).toBeNull();
    expect(pinned("yesterday").querySelector("[data-unread-bubble]")?.textContent).toBe("99+");
    expect(pinned("yesterday").getAttribute("aria-label")).toBe("yesterday, 120 unread");
  });

  it("moves between pinned rows with the arrow keys, Home and End", () => {
    render({}, { today: 1, yesterday: 1, worker: 1 });
    const buttons = () => [...host.querySelectorAll<HTMLButtonElement>(".now-tile")];
    expect(buttons().map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    const press = (key: string) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
    act(() => buttons()[0]!.focus());
    press("ArrowDown");
    expect(document.activeElement).toBe(buttons()[1]);
    press("End");
    expect(document.activeElement).toBe(buttons()[2]);
    press("ArrowUp");
    expect(document.activeElement).toBe(buttons()[1]);
    press("Home");
    expect(document.activeElement).toBe(buttons()[0]);
  });
});

describe("Stop from the list", () => {
  const working = { worker: { state: "working" as const, activity: null, waiting_on: [], since: null } };

  async function stopWorker(): Promise<void> {
    let request: ContextRequest | null = null;
    const stopMenu = installContextMenu((next) => (request = next));
    act(() => {
      rowOf("worker").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }));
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

  it("asks first, then says Stopped quietly, with no toast", async () => {
    resetToasts();
    stopAgent.mockResolvedValue({ stopped_tasks: [], halt_failed: [] });
    render(working);
    await stopWorker();
    expect(stopAgent).toHaveBeenCalledWith("worker");
    expect(getToasts()).toEqual([]);
    expect(getNote()?.text).toBe("Stopped worker");
  });

  it("says which helpers could not be halted, as an error that stays until dismissed", async () => {
    resetToasts();
    stopAgent.mockResolvedValue({ stopped_tasks: [], halt_failed: [{ task: "task/browser/9c41e2", error: "no answer" }] });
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
