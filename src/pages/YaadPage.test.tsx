// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { graph as fixtureGraph } from "../dev/fixtures/yaad";

const graphCalls = vi.hoisted(() => ({ count: 0 }));
const drawn = vi.hoisted(() => ({ mounts: 0, renders: [] as Array<{ sim: unknown; graph: unknown; nodes: Array<{ id: string; x?: number; y?: number; z?: number }>; matches: Set<string> | null }> }));

vi.mock("../shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../shared/api")>()),
  isMeshOnline: () => true,
  yaad: {
    graph: async () => {
      graphCalls.count += 1;
      return fixtureGraph("normal");
    },
  },
  hath: { listAgents: async () => ({ agents: [] }) },
}));
vi.mock("../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: "connected" }) }));
vi.mock("../shared/layout/Page", () => ({ Page: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../shared/layout/Measured", () => ({ Measured: ({ children }: { children: () => React.ReactNode }) => <div>{children()}</div> }));
vi.mock("../features/memory/MemoryGraph3D", async () => {
  const { useEffect } = await import("react");
  return {
    MemoryGraph3D: (props: { sim: unknown; graph: { nodes: Array<{ id: string; x?: number; y?: number; z?: number }> }; matches: Set<string> | null }) => {
      useEffect(() => {
        drawn.mounts += 1;
      }, []);
      drawn.renders.push({ sim: props.sim, graph: props.graph, nodes: props.graph.nodes, matches: props.matches });
      return <div data-testid="graph" />;
    },
  };
});

import { YaadPage } from "./YaadPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  graphCalls.count = 0;
  drawn.mounts = 0;
  drawn.renders = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

describe("YaadPage kind filter", () => {
  it("only redraws the built graph: no new read, no new simulation or graph, no remount, no node moved", async () => {
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={["/yaad"]}>
            <YaadPage />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    await settle();
        expect(graphCalls.count).toBe(1);
    const first = drawn.renders[drawn.renders.length - 1]!;
    const positions = first.nodes.map((node) => [node.id, node.x, node.y, node.z]);
    const select = host.querySelector<HTMLButtonElement>(".menu-select")!;
    for (const label of ["People", "Places", "Memories", "Plans", "Tasks", "Everything"]) {
      act(() => select.click());
      await settle();
      const row = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((item) => item.textContent?.startsWith(label))!;
      act(() => row.click());
      await settle();
      const now = drawn.renders[drawn.renders.length - 1]!;
      expect(now.sim).toBe(first.sim);
      expect(now.graph).toBe(first.graph);
      expect(now.nodes.map((node) => [node.id, node.x, node.y, node.z])).toEqual(positions);
      expect(now.matches === null).toBe(label === "Everything");
    }
    expect(graphCalls.count).toBe(1);
    expect(drawn.mounts).toBe(1);
  });
});
