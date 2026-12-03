// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { threadPage, workPage } from "../../../dev/fixtures/work";
import type { WorkBlock, WorkEntry, WorkPage } from "../../../types/hath";
import { workLive } from "../../../shared/hooks/useEvents";
import { WorkButton } from "./WorkButton";
import { seedThought } from "./WorkTranscript";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const AGENT = "finance-specialist";
const api = vi.hoisted(() => ({ getWork: vi.fn(), getThread: vi.fn(), getLog: vi.fn() }));
vi.mock("../../../shared/api", () => ({ hath: api }));

let host: HTMLElement;
let root: Root;
let client: QueryClient;

beforeEach(() => {
  api.getWork.mockImplementation((agentId: string, workId: string, query?: { limit?: number; before?: number }) => Promise.resolve(workPage("normal", agentId, workId, query?.limit ?? 100, query?.before ?? null)));
  api.getThread.mockImplementation((agentId: string, query?: { limit?: number }) => Promise.resolve(threadPage("normal", agentId, query?.limit ?? 30, null)));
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

/** The fixture agent's blocks, oldest first: the newest is running. */
const blocks = () => threadPage("normal", AGENT, 30, null).items.filter((item): item is WorkBlock => item.type === "work");

function draw(block: WorkBlock) {
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <WorkButton agentId={AGENT} block={block} />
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
const done = (over: Partial<WorkBlock> = {}): WorkBlock => ({ ...blocks().find((block) => !block.running && !block.failed)!, ...over });

describe("WorkButton", () => {
  it("is one centred button: Hath's active time, tool calls and tokens, closed, its entries not read", () => {
    draw(done({ active_ms: 3 * 60_000, tool_calls: 6, usage: { calls: 4, input_tokens: 52, output_tokens: 6200, cache_write: 18_000, cache_read: 250_000 } }));
    expect(host.textContent).toContain("Worked for 3 min · 6 tool calls · 274k tokens");
    expect(toggle().tagName).toBe("BUTTON");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(host.textContent).not.toMatch(/\d:\d\d/);
    expect(api.getWork).not.toHaveBeenCalled();
  });

  it("says a failed block failed, in the error tone", () => {
    draw(done({ failed: true, active_ms: 30_000 }));
    expect(host.textContent).toMatch(/^Failed after 30s/);
    expect(host.querySelector(".work-row--failed")).not.toBeNull();
  });

  it("opens to its turns as flat rows and never draws what reached the agent outside the thread", async () => {
    const failed = blocks().find((block) => block.failed)!;
    const page: WorkPage = workPage("normal", AGENT, failed.id, 100, null);
    expect(page.entries.some((entry) => entry.type === "message")).toBe(true);
    draw(failed);
    act(() => toggle().click());
    await settle();
    expect(api.getWork).toHaveBeenCalledWith(AGENT, failed.id, { limit: 100, before: undefined });
    expect(host.textContent).toContain("list_files");
    expect(host.textContent).not.toContain("Statement retry");
    expect(host.textContent).not.toContain("Reminder");
  });

  it("opens on the newest entries and loads earlier ones on demand", async () => {
    const block = done();
    api.getWork.mockImplementation((agentId: string, workId: string, query?: { before?: number }) => Promise.resolve(workPage("normal", agentId, workId, 1, query?.before ?? null)));
    draw(block);
    act(() => toggle().click());
    await settle();
    const earlier = [...host.querySelectorAll("button")].find((button) => button.textContent === "Show earlier work")!;
    expect(earlier).toBeDefined();
    act(() => earlier.click());
    await settle();
    expect(api.getWork).toHaveBeenLastCalledWith(AGENT, block.id, { limit: 100, before: expect.any(Number) });
  });

  it("opens a running block at once, live, and keeps it open; it closes when it stops running unless Ankur chose", async () => {
    const all = blocks();
    const running = all[all.length - 1]!;
    expect(running.running).toBe(true);
    draw(running);
    await settle();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(host.textContent).toContain("Working");
    expect(host.querySelector("[aria-label='Thinking now']")?.textContent).toContain("gym's invoice");
    draw({ ...running, running: false, to_at: new Date().toISOString() });
    expect(toggle().getAttribute("aria-expanded")).toBe("false");

    draw({ ...running, id: "work-chosen" });
    act(() => toggle().click());
    act(() => toggle().click());
    await settle();
    draw({ ...running, id: "work-chosen", running: false, to_at: new Date().toISOString() });
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
  });

  it("opens a block that is not held yet only once its entries are read, so it never shows a skeleton", async () => {
    const block = done();
    draw(block);
    act(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    await settle();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("[aria-label='Loading work']")).toBeNull();
  });

  it("streams the call in flight's thinking, and on work_changed reads the block again and takes its in_flight", async () => {
    const all = blocks();
    const running = all[all.length - 1]!;
    const before = workPage("normal", AGENT, running.id, 100, null);
    draw(running);
    await settle();
    const live = workLive(client);
    let seq = 0;
    const step = before.in_flight!.step;
    const thought = (at: number, thinking: string) => live.handle({ type: "agent_thought", agent_id: AGENT, step: at, thinking, text: thinking, seq: ++seq, at: new Date().toISOString() });
    await act(async () => thought(step, `${before.in_flight!.thinking} Comparing the statement against the budget; Spotify renews on the 3rd`));
    await settle();
    expect(host.querySelector("[aria-label='Thinking now']")?.textContent).toContain("Spotify renews on the 3rd");

    const written: WorkEntry = { ord: 10_000, at: new Date().toISOString(), type: "turn", usage: { input_tokens: 1, output_tokens: 1, cache_write: 0, cache_read: 0 }, thinking: "Spotify renews on the 3rd", text: "Both pending charges are expected.", calls: [] };
    api.getWork.mockImplementation(() => Promise.resolve({ ...before, entries: [...before.entries, written], in_flight: null }));
    await act(async () => live.handle({ type: "work_changed", agent_id: AGENT, at: new Date().toISOString() }));
    await settle();
    expect(host.textContent).toContain("Both pending charges are expected.");
    expect(host.querySelector("[aria-label='Thinking now']")).toBeNull();
  });
});

describe("seedThought", () => {
  const held = { step: 4, text: "Reading the statement and the budget", startedAt: "2026-12-01T20:00:00Z", at: "2026-12-01T20:00:02Z", seq: 7 };

  it("drops what is held when nothing is in flight, and takes a new call's thinking", () => {
    expect(seedThought(held, null)).toBeNull();
    expect(seedThought(held, { step: 5, thinking: "Drafting", started_at: "2026-12-01T20:01:00Z" })).toMatchObject({ step: 5, text: "Drafting", seq: 0 });
  });

  it("keeps a held thought of the same call that streamed further than the read", () => {
    expect(seedThought(held, { step: 4, thinking: "Reading", started_at: "2026-12-01T20:00:00Z" })).toBe(held);
    expect(seedThought(held, { step: 4, thinking: `${held.text} and more`, started_at: "2026-12-01T20:00:00Z" })?.text).toBe(`${held.text} and more`);
  });
});
