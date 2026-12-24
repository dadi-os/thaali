// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
class FakeObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeObserver;

const held: { tree: NasWebTree } = { tree: { rev: 1, workspaces: [], folders: [], tabs: [] } };
vi.mock("../data/useWebTree", () => ({ useWebTree: () => ({ query: { data: held.tree }, state: { kind: "ready" } }) }));
vi.mock("../local/useLocalEngine", () => ({ useLocalEngine: () => undefined }));
vi.mock("../local/LocalViewer", () => ({ LocalViewer: ({ tab }: { tab: NasWebTab }) => <div data-testid="local-viewer">{tab.id}</div> }));
vi.mock("../../../shared/api", () => ({ nas: { web: { liveSnapshotUrl: () => "about:blank", snapshotUrl: () => "about:blank" } }, isMeshOnline: () => true }));
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: "connected", link: "connected" }) }));
// The page's entrance animation is not under test, and happy-dom cancels it noisily on unmount.
vi.mock("motion/react", async (original) => {
  const real = await original<typeof import("motion/react")>();
  const { createElement } = await import("react");
  const plain = new Proxy({}, { get: (_, tag: string) => ({ children, ...props }: Record<string, unknown>) => createElement(tag, Object.fromEntries(Object.entries(props).filter(([key]) => /^(role|aria-|data-|className)/.test(key))), children as never) });
  return { ...real, motion: plain, AnimatePresence: ({ children }: { children: React.ReactNode }) => children };
});
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn(), dismissToastKey: vi.fn() }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { setOpenTab } from "../../../contexts/webTab";
import { PageRegion } from "./index";
import { installSessionFactory, type Session, type SessionState } from "./session";

const opened: string[] = [];
const connected: string[] = [];
/** A session that connects and then fails or goes live as the test asks. */
let finish: SessionState = { phase: "live" };
function fakeSession(tab: string): Session {
  opened.push(tab);
  const states = new Set<(state: SessionState) => void>();
  return {
    capabilities: { cursor: false },
    connect: () => {
      connected.push(tab);
      queueMicrotask(() => states.forEach((listener) => listener(finish)));
    },
    sendInput: () => undefined,
    onFrame: () => () => undefined,
    onMeta: () => () => undefined,
    onState: (listener) => (states.add(listener), listener({ phase: "connecting" }), () => states.delete(listener)),
    retry: () => connected.push(`${tab} retry`),
    close: () => states.clear(),
  } as Session;
}

const box = fixtureTab("t-box", "agents", 0, false, "Agent page", "https://agent.example/", { where: "box", state: "live", created_by: "agent:helper" });
const local = { ...fixtureTab("t-local", "w", 0, false, "Local page", "https://local.example/"), where: "local", state: "frozen" } as NasWebTab;
const blank = { ...fixtureTab("t-blank", "w", 1, false, "", ""), where: "local", state: "frozen" } as NasWebTab;
const pinned = { ...fixtureTab("t-pinned", "w", 2, true, "Pinned", "https://pinned.example/"), where: "local", state: "frozen" } as NasWebTab;
const agentWorkspace = { ...fixtureWorkspace("agents", "helper", 0), owner: { kind: "agent", agent_id: "helper" }, live: true };

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  opened.length = 0;
  connected.length = 0;
  finish = { phase: "live" };
  held.tree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0), agentWorkspace as never], folders: [], tabs: [box, local, blank, pinned] };
  installSessionFactory(fakeSession);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setOpenTab(null);
});

const show = async (id: string) => {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PageRegion />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    setOpenTab(id);
  });
  await act(async () => undefined);
};

describe("every kind of tab opens and shows its view", () => {
  it("an agent's box tab opens a session on its own id and connects", async () => {
    await show("t-box");
    expect(host.querySelector('[role="region"]')?.getAttribute("aria-label")).toBe("Browser: Agent page");
    expect(opened).toEqual(["t-box"]);
    expect(connected).toEqual(["t-box"]);
  });

  it.each([["t-local"], ["t-blank"], ["t-pinned"]])("the local pointer %s draws the local viewer and opens no box session", async (id) => {
    await show(id);
    expect(host.querySelector('[data-testid="local-viewer"]')?.textContent).toBe(id);
    expect(opened).toEqual([]);
  });

  it("a box tab whose stream cannot be had says so and offers Retry, not a blank", async () => {
    finish = { phase: "failed", error: "Not connected" };
    await show("t-box");
    expect(host.textContent).toContain("Not connected");
    expect(host.textContent).toContain("Retry");
  });
});
