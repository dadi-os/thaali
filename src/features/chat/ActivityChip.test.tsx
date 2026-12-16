// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { threadPage } from "../../dev/fixtures/work";
import { thoughtKey } from "../../shared/hooks/useEvents";
import type { AgentPresence, WorkBlock } from "../../types/hath";
import { ActivityChip } from "./ActivityChip";
import { land } from "./work/flight";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;
vi.mock("../../shared/api", () => ({ hath: { getLog: vi.fn() } }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
    unobserve() {}
  },
);

let host: HTMLElement;
let root: Root;
let client: QueryClient;

beforeEach(() => {
  client = new QueryClient();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const running = (): WorkBlock => threadPage("normal", "finance-specialist", 500, null).items.filter((item): item is WorkBlock => item.type === "work").find((block) => block.running)!;
const draw = (state: "working" | "waiting", block: WorkBlock | null, presence?: AgentPresence) =>
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <ActivityChip state={state} presence={presence} agentId="finance-specialist" block={block} />
      </QueryClientProvider>,
    ),
  );
const pill = () => host.querySelector<HTMLButtonElement>(".work-pill__head--button");

describe("the status pill", () => {
  it("shows again for the next send after an earlier block landed, before the new block is in the thread", () => {
    const earlier = { ...running(), id: "earlier-block" };
    draw("working", earlier);
    act(() => land(earlier.id));
    draw("working", null);
    expect(host.querySelector("[role=status]")).toBeNull();
    act(() => root.render(<QueryClientProvider client={client}><ActivityChip state={undefined} agentId="finance-specialist" block={null} /></QueryClientProvider>));
    draw("working", null);
    expect(host.querySelector("[role=status]")?.getAttribute("aria-label")).toBe("working");
  });

  it("stays a plain pill with no block and no presence to open onto", () => {
    draw("waiting", null);
    expect(host.querySelector("[role=status]")?.getAttribute("aria-label")).toBe("waiting");
    expect(pill()).toBeNull();
    draw("working", null);
    expect(pill()).toBeNull();
  });

  it("opens, on a press, onto what the agent is doing now, live, and closes with the next press or Escape", () => {
    client.setQueryData(thoughtKey("finance-specialist"), { step: 7, text: "Looking for the gym's invoice", startedAt: "2026-12-01T20:00:00Z", at: "2026-12-01T20:00:00Z", seq: 1 });
    draw("working", running());
    expect(pill()?.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector("[role=region]")).toBeNull();
    act(() => pill()!.click());
    expect(pill()?.getAttribute("aria-expanded")).toBe("true");
    const region = host.querySelector("[role=region]")!;
    expect(region.textContent).toContain("list_files");
    expect(region.querySelector("[aria-label='Thinking now']")?.textContent).toContain("Looking for the gym's invoice");
    act(() => pill()!.click());
    expect(pill()?.getAttribute("aria-expanded")).toBe("false");
    act(() => pill()!.click());
    act(() => {
      pill()!.focus();
      pill()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(pill()?.getAttribute("aria-expanded")).toBe("false");
  });

  it("stops being a button when the agent stops, so nothing is left open on it", () => {
    draw("working", running());
    act(() => pill()!.click());
    draw("working", null);
    expect(pill()).toBeNull();
  });

  it("is one pill while it works and waits: the same element, the word and the dots change, the body stays", () => {
    const waitingOn = [{ kind: "agent" as const, agent_id: "career-manager" }];
    draw("working", running(), { state: "working", activity: "Reading piazza.com", waiting_on: [], since: null });
    const element = host.querySelector(".work-pill");
    act(() => pill()!.click());
    draw("waiting", running(), { state: "waiting", activity: null, waiting_on: waitingOn, since: null });
    expect(host.querySelector(".work-pill")).toBe(element);
    expect(host.querySelector(".work-pill__word")?.textContent).toBe("waiting");
    expect(pill()?.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("[role=region]")?.textContent).toContain("list_files");
    expect(host.querySelector("[data-status-detail]")?.textContent).toContain("career-manager");
  });

  it("pins the status above the scrolling body: the summary is not inside the scroller", () => {
    draw("working", running(), { state: "working", activity: "Reading piazza.com", waiting_on: [], since: null });
    act(() => pill()!.click());
    const summary = host.querySelector(".work-pill__summary")!;
    const body = host.querySelector(".work-pill__body")!;
    expect(summary.textContent).toContain("Reading piazza.com");
    expect(body.contains(summary)).toBe(false);
    expect(summary.nextElementSibling).toBe(body);
  });

  it("opens a waiting agent with no block onto its status alone", () => {
    draw("waiting", null, { state: "waiting", activity: null, waiting_on: [{ kind: "helper", task: "task/browser/1", helper: "browser", status: "working", host: "piazza.com" }], since: null });
    act(() => pill()!.click());
    expect(host.querySelector("[data-status-detail]")?.textContent).toContain("browser helper");
    expect(host.querySelector(".work-pill__body")).toBeNull();
  });
});
