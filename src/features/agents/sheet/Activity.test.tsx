// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logRow, runDetail, runList } from "../../../dev/fixtures/runs";
import type { RunCursor } from "../../../types/hath";
import { Activity } from "./Activity";
import { runLive, RUN_REFRESH_MS } from "../../../shared/hooks/useEvents";
import type { RunDetail, RunEntry } from "../../../types/hath";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const AGENT = "finance-specialist";


const api = vi.hoisted(() => ({
  listRuns: vi.fn(),
  getRun: vi.fn(),
  getLog: vi.fn(),
}));

vi.mock("../../../shared/api", () => ({ hath: api }));

let host: HTMLElement;
let root: Root;
let failList = false;

beforeEach(() => {
  failList = false;
  api.listRuns.mockImplementation((agentId: string, query?: { limit?: number; before?: RunCursor }) =>
    failList ? Promise.reject(new Error("hath is down")) : Promise.resolve(runList("normal", agentId, query?.limit ?? 20, query?.before ?? null)),
  );
  api.getRun.mockImplementation((agentId: string, runId: string) => Promise.resolve(runDetail("normal", agentId, runId)));
  api.getLog.mockImplementation((agentId: string, logId: string) => Promise.resolve(logRow("normal", agentId, logId)));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

/** Draws the activity section of the fixtures' working agent and lets its reads settle. */
async function render(onSelectAgent: (agentId: string) => void = vi.fn()): Promise<QueryClient> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Activity agentId={AGENT} connected nameOf={(id) => id ?? "Ankur"} onSelectAgent={onSelectAgent} now={Date.now()} />
      </QueryClientProvider>,
    ),
  );
  await settle();
  return client;
}

/** Waits for reads and animations to settle inside act. */
async function settle() {
  const STEP_MS = 60;
  const GIVE_UP_MS = 3000;
  let previous = "";
  let stable = 0;
  for (let waited = 0; waited < GIVE_UP_MS && stable < 3; waited += STEP_MS) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, STEP_MS));
    });
    stable = host.textContent === previous ? stable + 1 : 0;
    previous = host.textContent ?? "";
  }
}

/** The run toggles of the list, newest first: every expandable's button that names a run, not a call or a thought. */
function runToggles(): HTMLElement[] {
  return [...host.querySelectorAll<HTMLElement>("button[aria-expanded][aria-labelledby]")].filter((toggle) => /^(You|Reminder|Note from Hath|Started by)|-/.test(host.querySelector(`#${CSS.escape(toggle.getAttribute("aria-labelledby")!)}`)?.textContent ?? ""));
}

/** The toggle of the expandable whose title starts with `prefix`. */
function toggleTitled(prefix: string): HTMLElement {
  const found = [...host.querySelectorAll<HTMLElement>("button[aria-expanded][aria-labelledby]")].find((toggle) => host.querySelector(`#${CSS.escape(toggle.getAttribute("aria-labelledby")!)}`)?.textContent?.startsWith(prefix));
  if (found === undefined) {
    throw new Error(`no expandable titled ${prefix}`);
  }
  return found;
}

/** The button whose text is `text`. */
function button(text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === text);
  if (found === undefined) {
    throw new Error(`no button ${text}`);
  }
  return found;
}

describe("Activity", () => {
  it("opens the running run with its current call and lists the rest collapsed", async () => {
    await render();
    expect(host.textContent).toContain("Current call");
    expect(host.textContent).toContain("recall");
    expect(host.textContent).toContain("gym membership monthly charge");
    expect(host.textContent).toContain("Running");
    expect(host.textContent).toContain("Failed");
    expect(host.textContent).toContain("The run stopped: the prompt reached the 96000-token ceiling");
    expect(host.textContent).toContain("Reminder: Morning money check");
  });

  it("has no lane filter: one loop, one list of entries", async () => {
    await render();
    expect(host.querySelectorAll('[role="radiogroup"]')).toHaveLength(0);
    expect(host.textContent).not.toMatch(/\b(Process|Work)\b/);
  });

  it("shows a skeleton until the whole run is read, then every entry at once", async () => {
    let release: (value: unknown) => void = () => undefined;
    api.getRun.mockImplementation((agentId: string, runId: string) => new Promise((resolve) => (release = () => resolve(runDetail("normal", agentId, runId)))));
    await render();
    expect(host.querySelector('[aria-label="Loading run"]')).not.toBeNull();
    expect(host.textContent).not.toContain("searched the receipts folder directly");
    release(null);
    await settle();
    expect(host.querySelector('[aria-label="Loading run"]')).toBeNull();
    expect(host.textContent).toContain("Reconcile the October statement");
    expect(host.textContent).toContain("searched the receipts folder directly");
  });

  it("opens the popover of the agent that started a run", async () => {
    const onSelectAgent = vi.fn();
    await render(onSelectAgent);
    const link = [...host.querySelectorAll("button[title^='Show ']")][0] as HTMLButtonElement | undefined;
    expect(link).toBeDefined();
    act(() => link!.click());
    expect(onSelectAgent).toHaveBeenCalledTimes(1);
  });

  it("pages earlier runs with the cursor Hath gave, until it gives none", async () => {
    await render();
    expect(api.listRuns).toHaveBeenCalledTimes(1);
    act(() => button("Load earlier").click());
    await settle();
    expect(api.listRuns).toHaveBeenCalledTimes(2);
    expect(api.listRuns.mock.calls[1]![1].before).toEqual(expect.objectContaining({ id: expect.any(String), started_at: expect.any(String) }));
    expect([...host.querySelectorAll("button")].some((candidate) => candidate.textContent === "Load earlier")).toBe(false);
  });

  it("shows hath's note to the agent as a note, apart from what anyone said", async () => {
    await render();
    const failed = runToggles().find((toggle) => toggle.parentElement!.textContent?.includes("Failed"))!;
    act(() => failed.click());
    await settle();
    expect(host.textContent).toContain("Note from hath");
    expect(host.textContent).toContain("The run failed: the prompt reached the 96000-token ceiling.");
  });

  it("fetches the raw row for a result the run cut short", async () => {
    await render();
    const readFile = toggleTitled("read_file");
    act(() => readFile.click());
    await settle();
    act(() => button("Show full result").click());
    await settle();
    expect(api.getLog).toHaveBeenCalledWith(AGENT, expect.stringMatching(/^a1f0c0de/));
    expect(host.textContent).toContain("row 120:");
  });

  it("says details expired for an aged-out run but still lists its messages", async () => {
    await render();
    act(() => button("Load earlier").click());
    await settle();
    const rows = runToggles();
    const trimmed = rows[rows.length - 1]!;
    act(() => trimmed.click());
    await settle();
    expect(host.textContent).toContain("Details expired");
    expect(host.textContent).toContain("Morning money check: balances and anything pending.");
  });

  it("shows the error with a retry when the runs cannot be read", async () => {
    failList = true;
    await render();
    expect(host.textContent).toContain("hath is down");
    failList = false;
    act(() => button("Retry").click());
    await settle();
    expect(host.textContent).toContain("Running");
  });
});

/** Lets React Query's batched notifications (a timer) reach the screen. */
async function tick() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe("the open running run stays live", () => {
  it("shows the step in flight's thinking as it streams, reads new entries on the run's events once per window, and settles when the run ends", async () => {
    const client = await render();
    const running = runList("normal", AGENT, 20, null).runs[0]!;
    expect(running.outcome).toBe("running");
    const before: RunDetail = runDetail("normal", AGENT, running.id);
    const turns = before.entries.filter((entry) => entry.type === "turn").length;
    const live = runLive(client);
    let seq = 0;
    const reads = api.getRun.mock.calls.length;

    await act(async () => {
      live.handle({ type: "agent_thought", agent_id: AGENT, run_id: running.id, step: turns + 1, thinking: "Comparing the statement against the budget", text: "Comparing the statement against the budget", seq: ++seq, at: new Date().toISOString() });
    });
    await tick();
    expect(host.querySelector("[aria-label='Thinking now']")?.textContent).toContain("Comparing the statement against the budget");
    await act(async () => {
      live.handle({ type: "agent_thought", agent_id: AGENT, run_id: running.id, step: turns + 1, thinking: "Comparing the statement against the budget; Spotify renews on the 3rd", text: "Comparing the statement against the budget; Spotify renews on the 3rd", seq: ++seq, at: new Date().toISOString() });
    });
    await tick();
    expect(host.querySelector("[aria-label='Thinking now']")?.textContent).toContain("Spotify renews on the 3rd");
    expect(host.querySelector("[aria-label='Thinking now']")?.textContent).toContain("Comparing the statement");

    const written: RunEntry = { ord: 10_000, at: new Date().toISOString(), type: "turn", usage: { input_tokens: 1, output_tokens: 1, cache_write: 0, cache_read: 0 }, thinking: "Spotify renews on the 3rd", text: "Both pending charges are expected.", calls: [] };
    api.getRun.mockImplementation((agentId: string, runId: string) => Promise.resolve(runId === running.id ? { ...before, entries: [...before.entries, written] } : runDetail("normal", agentId, runId)));
    await act(async () => {
      for (let i = 0; i < 10; i++) live.handle({ type: "run_activity", agent_id: AGENT, run_id: running.id, counts: running.counts });
      live.handle({ type: "agent_presence", agent_id: AGENT, presence: { state: "working", activity: "Reading chase.com", waiting_on: [], since: null }, at: new Date().toISOString() });
    });
    await tick();
    expect(api.getRun.mock.calls.length).toBe(reads);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, RUN_REFRESH_MS + 50));
    });
    await settle();
    expect(api.getRun.mock.calls.filter(([, id]) => id === running.id).length - (reads > 0 ? api.getRun.mock.calls.slice(0, reads).filter(([, id]) => id === running.id).length : 0)).toBe(1);
    expect(host.textContent).toContain("Both pending charges are expected.");
    expect(host.querySelector("[aria-label='Thinking now']")).toBeNull();

    await act(async () => {
      live.handle({ type: "agent_thought", agent_id: AGENT, run_id: running.id, step: turns + 2, thinking: "Drafting the reply", text: "Drafting the reply", seq: ++seq, at: new Date().toISOString() });
    });
    await tick();
    expect(host.querySelector("[aria-label='Thinking now']")).not.toBeNull();
    await act(async () => {
      live.handle({ type: "run_ended", agent_id: AGENT, run_id: running.id, outcome: "yielded", at: new Date().toISOString() });
    });
    await settle();
    expect(host.querySelector("[aria-label='Thinking now']")).toBeNull();
    live.stop();
  });
});
