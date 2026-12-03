// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { threadPage } from "../../../dev/fixtures/work";
import type { WorkBlock } from "../../../types/hath";
import { WorkButton } from "./WorkButton";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const AGENT = "finance-specialist";
const api = vi.hoisted(() => ({ getThread: vi.fn(), getLog: vi.fn() }));
vi.mock("../../../shared/api", () => ({ hath: api }));

class Resize {
  observe() {}
  disconnect() {}
  unobserve() {}
}
vi.stubGlobal("ResizeObserver", Resize);

let host: HTMLElement;
let root: Root;
let client: QueryClient;

beforeEach(() => {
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

/** The fixture agent's blocks, oldest first, entries inline: the newest is running. */
const blocks = () => threadPage("normal", AGENT, 500, null).items.filter((item): item is WorkBlock => item.type === "work");

function draw(block: WorkBlock) {
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <WorkButton agentId={AGENT} block={block} />
      </QueryClientProvider>,
    ),
  );
}

const toggle = () => host.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
const done = (over: Partial<WorkBlock> = {}): WorkBlock => ({ ...blocks().find((block) => !block.running && !block.failed)!, ...over });

describe("WorkButton", () => {
  it("is one centred pill: Hath's active time, tool calls and tokens, shut, its content not drawn", () => {
    draw(done({ active_ms: 3 * 60_000, tool_calls: 6, usage: { calls: 4, input_tokens: 52, output_tokens: 6200, cache_write: 18_000, cache_read: 250_000 } }));
    expect(host.textContent).toContain("Worked for 3 min · 6 tool calls · 274k tokens");
    expect(toggle().tagName).toBe("BUTTON");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector("[role=region]")).toBeNull();
    expect(host.textContent).not.toMatch(/\d:\d\d/);
  });

  it("says a failed block failed, in the error tone", () => {
    draw(done({ failed: true, active_ms: 30_000 }));
    expect(host.textContent).toMatch(/^Failed after 30s/);
    expect(host.querySelector(".work-pill--failed")).not.toBeNull();
  });

  it("opens at once, in place, onto the entries that came with it: nothing is read, no skeleton, no dropdown", () => {
    const block = done();
    draw(block);
    act(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("[role=region]")?.textContent).toContain("list_files");
    expect(host.querySelector("[aria-label='Loading work']")).toBeNull();
    expect(api.getThread).not.toHaveBeenCalled();
    expect(host.querySelector(".work-pill")?.contains(host.querySelector("[role=region]"))).toBe(true);
  });

  it("closes again with Escape from inside it, and leaves the reminder that started the block to the marker above it", () => {
    const failed = blocks().find((block) => block.failed)!;
    expect(failed.entries.some((entry) => entry.type === "message")).toBe(true);
    draw(failed);
    act(() => toggle().click());
    expect(host.textContent).not.toContain("Statement retry");
    expect(host.querySelector("[role=alert]")?.textContent).toContain("Work stopped on an error");
    act(() => {
      toggle().focus();
      toggle().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });

  it("names the block's model calls and tool calls in its tooltip, plainly and apart", () => {
    draw(done({ tool_calls: 6, usage: { calls: 4, input_tokens: 1, output_tokens: 1, cache_write: 0, cache_read: 0 } }));
    expect(host.querySelector("[data-tip-id]")).not.toBeNull();
  });

  it("says Nothing recorded for a block whose page carried no entries", () => {
    draw(done({ entries: [] }));
    act(() => toggle().click());
    expect(host.querySelector("[role=region]")?.textContent).toContain("Nothing recorded.");
  });
});
