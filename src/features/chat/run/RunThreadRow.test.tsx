// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDetail, runList } from "../../../dev/fixtures/runs";
import type { RunDetail, RunEntry, RunRecord } from "../../../types/hath";
import { runLive, RUN_REFRESH_MS } from "../../../shared/hooks/useEvents";
import { RunThreadRow } from "./RunThreadRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const AGENT = "finance-specialist";
const api = vi.hoisted(() => ({ getRun: vi.fn(), getLog: vi.fn() }));
vi.mock("../../../shared/api", () => ({ hath: api }));

let host: HTMLElement;
let root: Root;
let client: QueryClient;

beforeEach(() => {
  api.getRun.mockImplementation((agentId: string, runId: string) => Promise.resolve(runDetail("normal", agentId, runId)));
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

const runs = () => runList("normal", AGENT, 20, null).runs;
const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function draw(run: RunRecord) {
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <RunThreadRow run={run} nameOf={(id) => id ?? "Ankur"} onSelectAgent={() => undefined} />
      </QueryClientProvider>,
    ),
  );
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

const toggle = () => host.querySelector<HTMLButtonElement>("button[aria-expanded]")!;

describe("RunThreadRow", () => {
  it("is one centred button: how long it worked, its tool calls and its tokens, closed, its transcript not read", () => {
    const run: RunRecord = { ...runs()[1]!, started_at: at(10), ended_at: at(7), outcome: "yielded", counts: { tool_calls: 6, messages_sent: 1, messages_received: 1 } };
    draw(run);
    expect(host.textContent).toContain("Worked for 3 min · 6 tool calls · 274k tokens");
    expect(toggle().tagName).toBe("BUTTON");
    expect(host.textContent).not.toMatch(/\d:\d\d/);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(api.getRun).not.toHaveBeenCalled();
  });

  it("has no lead label, and says a failed run failed", () => {
    const base = runs()[1]!;
    draw({ ...base, started_at: at(10), ended_at: at(8), outcome: "yielded" });
    expect(host.textContent).toMatch(/^Worked for 2 min/);
    draw({ ...base, started_at: at(10), ended_at: at(9.5), outcome: "failed", error: "The run stopped" });
    expect(host.textContent).toMatch(/^Failed after 30s/);
  });

  it("draws no yield call, the end of a turn, and leaves it out of the count once the run is read", async () => {
    const run = runs()[1]!;
    const calls = run.counts.tool_calls;
    draw(run);
    expect(host.textContent).toContain(`${calls} tool calls`);
    act(() => toggle().click());
    await settle();
    expect(api.getRun).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain(`${calls - 1} tool calls`);
    expect([...host.querySelectorAll(".run-row__transcript button[aria-expanded]")].map((button) => button.textContent)).not.toContainEqual(expect.stringContaining("yield"));
    expect(host.textContent).toContain("Both pending charges are expected");
  });

  it("opens a running run at once, live, and keeps it open through its steps; it closes when the run ends unless Ankur chose", async () => {
    const running = runs()[0]!;
    expect(running.outcome).toBe("running");
    draw(running);
    await settle();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(host.textContent).toContain("Working");
    expect(host.querySelector("[aria-label='Thinking now']")?.textContent).toContain("gym's invoice");
    draw({ ...running, counts: { ...running.counts, tool_calls: running.counts.tool_calls + 1 } });
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    draw({ ...running, ended_at: new Date().toISOString(), outcome: "yielded" });
    expect(toggle().getAttribute("aria-expanded")).toBe("false");

    draw({ ...running, id: "chosen" });
    act(() => toggle().click());
    act(() => toggle().click());
    draw({ ...running, id: "chosen", ended_at: new Date().toISOString(), outcome: "yielded" });
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
  });

  it("shows the step in flight's whole thinking as it streams, reads the run once per window on its events, and settles when it ends", async () => {
    const running = runs()[0]!;
    const before: RunDetail = runDetail("normal", AGENT, running.id);
    const turns = before.entries.filter((entry) => entry.type === "turn").length;
    draw(running);
    await settle();
    const live = runLive(client);
    let seq = 0;
    const thought = (step: number, thinking: string) => live.handle({ type: "agent_thought", agent_id: AGENT, run_id: running.id, step, thinking, text: thinking, seq: ++seq, at: new Date().toISOString() });
    await act(async () => thought(turns + 1, "Comparing the statement against the budget; Spotify renews on the 3rd"));
    await settle();
    expect(host.querySelector("[aria-label='Thinking now']")?.textContent).toContain("Spotify renews on the 3rd");

    const reads = api.getRun.mock.calls.length;
    const written: RunEntry = { ord: 10_000, at: new Date().toISOString(), type: "turn", usage: { input_tokens: 1, output_tokens: 1, cache_write: 0, cache_read: 0 }, thinking: "Spotify renews on the 3rd", text: "Both pending charges are expected.", calls: [] };
    api.getRun.mockImplementation(() => Promise.resolve({ ...before, entries: [...before.entries, written], in_flight: null }));
    await act(async () => {
      for (let i = 0; i < 10; i++) live.handle({ type: "run_activity", agent_id: AGENT, run_id: running.id, counts: running.counts });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, RUN_REFRESH_MS + 50));
    });
    await settle();
    expect(api.getRun.mock.calls.length - reads).toBe(1);
    expect(host.textContent).toContain("Both pending charges are expected.");
    expect(host.querySelector("[aria-label='Thinking now']")).toBeNull();

    await act(async () => thought(turns + 2, "Drafting the reply"));
    await settle();
    expect(host.querySelector("[aria-label='Thinking now']")).not.toBeNull();
    await act(async () => live.handle({ type: "run_ended", agent_id: AGENT, run_id: running.id, outcome: "yielded", at: new Date().toISOString() }));
    await settle();
    expect(host.querySelector("[aria-label='Thinking now']")).toBeNull();
    live.stop();
  });
});
