// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agents, reminders } from "../../../dev/fixtures/hath";
import { nasTasks } from "../../../dev/fixtures/tasks";
import { wakeDetail, wakeList } from "../../../dev/fixtures/wakes";
import type { WakeCursor } from "../../../types/hath";
import { AgentSheetPanel } from "./Panel";
import { getTakeover, setTakeover, subscribeTakeover } from "../../../contexts/takeover";
import { installContextMenu, type ContextRequest } from "../../../shared/interaction/contextMenu";
import type { Action } from "../../../shared/interaction/actions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const api = vi.hoisted(() => ({ listWakes: vi.fn(), getWake: vi.fn(), getLog: vi.fn() }));
vi.mock("../../../shared/api", () => ({ hath: api }));

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  api.listWakes.mockImplementation((agentId: string, query?: { limit?: number; before?: WakeCursor }) => Promise.resolve(wakeList("normal", agentId, query?.limit ?? 20, query?.before ?? null)));
  api.getWake.mockImplementation((agentId: string, wakeId: string) => Promise.resolve(wakeDetail("normal", agentId, wakeId)));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

async function mount(agentId: string, onClose: () => void = () => undefined) {
  const agent = agents("normal").find((candidate) => candidate.id === agentId)!;
  const tasks = agent.sessions.tasks.map((task) => ({ task: { ...task, status: nasTasks("normal").find((candidate) => candidate.task === task.id)!.status }, question: "" }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <AgentSheetPanel
          agent={agent}
          stop={{ pending: false, result: null, error: null }}
          onStop={() => undefined}
          tasks={tasks}
          onHaltTask={() => Promise.resolve()}
          reminders={{ kind: "ready", items: reminders(agentId).reminders }}
          onCancelReminder={() => Promise.resolve()}
          parent={null}
          onSelectAgent={() => undefined}
          nameOf={(id) => id ?? "Ankur"}
          connected
          onOpenThread={() => undefined}
          onClose={onClose}
          now={Date.now()}
        />
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
}

describe("AgentSheetPanel", () => {
  it("keeps one order: header, facts, helper tasks, reminders, wakes, then the charter at the foot, with no About section", async () => {
    await mount("finance-specialist");
    const text = host.textContent ?? "";
    const order = ["Last active", "Created", "Helper tasks", "Reminders", "Wakes", "Charter"].map((word) => text.indexOf(word));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(text).not.toContain("About");
  });

  it("puts the primary action in the header, before the close control, and draws no Stop button anywhere", async () => {
    await mount("finance-specialist");
    const buttons = [...host.querySelectorAll("button")];
    const open = buttons.findIndex((button) => button.textContent === "Open thread");
    const close = buttons.findIndex((button) => button.getAttribute("aria-label") === "Close");
    expect(open).toBeGreaterThanOrEqual(0);
    expect(host.querySelector("header")!.contains(buttons[open]!)).toBe(true);
    expect(close === -1 || close > open).toBe(true);
    expect(buttons.some((button) => /^stop\b/i.test(button.textContent ?? "") || /^stop /i.test(button.getAttribute("aria-label") ?? ""))).toBe(false);
  });

  it("shows the same short facts for a working, a waiting and an idle agent, and nothing of what it is doing now", async () => {
    for (const id of ["finance-specialist", "networking-specialist", "career-manager"]) {
      await mount(id);
      const text = host.textContent ?? "";
      expect(text).toContain("Last active");
      expect(text).toContain("Created");
      for (const gone of ["Asked by", "Started by", "Procedure", "Waiting on", "So far", "Told you", "Answer due", "Answer was due", "Saved to memory", "Reading piazza.com", "a browser helper (linkedin.com)"]) {
        expect(text).not.toContain(gone);
      }
    }
  });

  it("offers Stop agent only while it works or waits, from the header's right-click, and asks first", async () => {
    const menuOf = () => {
      let request: ContextRequest | null = null;
      const stopMenu = installContextMenu((next) => (request = next));
      const header = host.querySelector("header [data-context]")!;
      act(() => {
        header.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }));
      });
      stopMenu();
      return ((request as ContextRequest | null)?.actions ?? []).filter((entry): entry is Action => entry !== "separator");
    };
    await mount("finance-specialist");
    const actions = menuOf();
    expect(actions.map((action) => action.label)).toEqual(["Stop agent", "Open thread", "Copy agent name"]);
    act(() => void actions[0]!.run());
    expect(host.textContent).toContain("Ends the run and its helper tasks.");
    await mount("networking-specialist");
    expect(menuOf().map((action) => action.label)).toEqual(["Stop agent", "Open thread", "Copy agent name"]);
    await mount("career-manager");
    expect(menuOf().map((action) => action.label)).toEqual(["Open thread", "Copy agent name"]);
  });

  it("closes itself before a helper task's live view opens, so the modal never stacks over it", async () => {
    const order: string[] = [];
    const unsubscribe = subscribeTakeover(() => order.push(`takeover ${getTakeover()}`));
    await mount("finance-specialist", () => order.push("close"));
    const row = [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Browser"))!;
    act(() => row.click());
    unsubscribe();
    setTakeover(null);
    expect(order).toEqual(["close", "takeover task/browser/3f2a91"]);
  });

  it("shows reminders as cards: shut they say when and how they repeat, opened their note, with no Cancel button", async () => {
    await mount("finance-specialist");
    expect(host.textContent).toContain("Morning money check");
    expect(host.textContent).toContain("Daily 7:30 AM");
    expect(host.textContent).not.toContain("compare them with the budget");
    expect(host.textContent).not.toContain("Old budget nudge");
    const toggle = [...host.querySelectorAll<HTMLElement>("button[aria-expanded][aria-labelledby]")].find((button) => host.querySelector(`#${CSS.escape(button.getAttribute("aria-labelledby")!)}`)?.textContent === "Morning money check")!;
    act(() => toggle.click());
    expect(host.textContent).toContain("compare them with the budget");
    expect([...host.querySelectorAll("button")].some((b) => /^cancel/i.test(b.textContent ?? ""))).toBe(false);
    expect(host.textContent?.toLowerCase()).not.toContain("routine");
  });
});

describe("the reminders card with many reminders", () => {
  it("lists them next run first, the one-shot by its note's first line, five then Show all, under one Reminders N", async () => {
    const agent = agents("normal").find((candidate) => candidate.id === "finance-specialist")!;
    const list = reminders("project-manager").reminders;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <AgentSheetPanel
            agent={agent}
            stop={{ pending: false, result: null, error: null }}
            onStop={() => undefined}
            tasks={[]}
            onHaltTask={() => Promise.resolve()}
            reminders={{ kind: "ready", items: list }}
            onCancelReminder={() => Promise.resolve()}
            parent={null}
            onSelectAgent={() => undefined}
            nameOf={(id) => id ?? "Ankur"}
            connected
            onOpenThread={() => undefined}
            now={Date.now()}
          />
        </QueryClientProvider>,
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    const text = host.textContent ?? "";
    expect(text).toContain("Reminders25");
    expect(text).toContain("Ankur asked to work on his short-form post");
    expect(text.indexOf("Ankur asked to work")).toBeLessThan(text.indexOf("x-post-1"));
    expect(text).toContain("x-post-4");
    expect(text).not.toContain("x-post-5");
    const showAll = [...host.querySelectorAll("button")].find((button) => button.textContent === "Show all 25")!;
    act(() => showAll.click());
    expect(host.textContent).toContain("x-post-24");
  });
});
