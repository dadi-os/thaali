// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { AgentSheetPanelProps } from "./Panel";

const hath = vi.hoisted(() => ({ cancelReminder: vi.fn() }));
const drawn = vi.hoisted(() => ({ props: null as unknown }));
vi.mock("../../../shared/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../../shared/api")>()), hath, isMeshOnline: () => false }));
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: "offline" }) }));
vi.mock("./Panel", () => ({
  AgentSheetPanel: (props: AgentSheetPanelProps) => {
    drawn.props = props;
    return null;
  },
}));

import { agents, reminders } from "../../../dev/fixtures/hath";
import { AGENTS_QUERY_KEY } from "../../../shared/hooks/useEvents";
import { AgentSheet } from ".";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("AgentSheet", () => {
  it("takes a cancelled reminder off before Hath answers, and puts it back when Hath refuses", async () => {
    const list = reminders("finance-specialist").reminders;
    const id = list[0]!.id;
    const client = new QueryClient();
    client.setQueryData(AGENTS_QUERY_KEY, agents("normal"));
    client.setQueryData(["agent-reminders", "finance-specialist"], list);
    let reject!: (error: Error) => void;
    hath.cancelReminder.mockReturnValueOnce(new Promise((_, no) => (reject = no)));
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root.render(<QueryClientProvider client={client}><AgentSheet agentId="finance-specialist" onSelect={() => undefined} /></QueryClientProvider>));
    const ids = () => {
      const feed = (drawn.props as AgentSheetPanelProps).reminders;
      return feed.kind === "ready" ? feed.items.map((one) => one.id) : [];
    };
    let done!: Promise<unknown>;
    await act(async () => {
      done = (drawn.props as AgentSheetPanelProps).onCancelReminder(id).catch((error: unknown) => error);
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(ids()).not.toContain(id);
    await act(async () => {
      reject(new Error("not_found"));
      await done;
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    await expect(done).resolves.toEqual(new Error("not_found"));
    expect(ids()).toEqual(list.map((one) => one.id));
    act(() => root.unmount());
  });
});
