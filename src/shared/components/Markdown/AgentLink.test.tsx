// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENTS_QUERY_KEY } from "../../hooks/useEvents";
import type { AgentRecord } from "../../../types/hath";

const openAgent = vi.hoisted(() => vi.fn());
vi.mock("../../../contexts/chat", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../../contexts/chat")>()), openAgent }));
vi.mock("../../hooks/useConnection", () => ({ useConnection: () => ({ state: "offline" }) }));

import { MarkdownBody } from ".";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  openAgent.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const agent = (id: string, active: boolean) => ({ id, name: id, active }) as AgentRecord;

async function render(content: string, agents: AgentRecord[] | undefined) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (agents !== undefined) {
    client.setQueryData(AGENTS_QUERY_KEY, agents);
  }
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MarkdownBody content={content} />
      </QueryClientProvider>,
    );
  });
}

describe("an agent link in Markdown", () => {
  it("is a button, never an anchor, and a press opens that agent's thread", async () => {
    await render("Ask [finance](agent://finance-specialist) about it.", [agent("finance-specialist", true)]);
    expect(host.querySelector('a[href^="agent:"]')).toBeNull();
    const link = host.querySelector("button")!;
    expect(link.textContent).toBe("finance");
    await act(async () => link.click());
    expect(openAgent).toHaveBeenCalledWith("finance-specialist");
  });

  it("shows a retired agent struck through with the reason, and does nothing on a press", async () => {
    await render("[old](agent://old-one)", [agent("old-one", false)]);
    const link = host.querySelector("button")!;
    expect(link.disabled).toBe(true);
    expect(link.textContent).toContain("Agent retired");
    expect(link.querySelector(".line-through")?.textContent).toBe("old");
  });

  it("says an agent Hath does not list was not found, and reaches no verdict before the list is known", async () => {
    await render("[ghost](agent://ghost)", [agent("someone", true)]);
    expect(host.querySelector("button")!.textContent).toContain("Agent not found");
    act(() => root.unmount());
    root = createRoot(host);
    await render("[ghost](agent://ghost)", undefined);
    expect(host.querySelector("button")!.textContent).toBe("ghost");
  });
});
