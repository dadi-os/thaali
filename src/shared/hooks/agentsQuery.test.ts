import { QueryClient, QueryObserver, skipToken, type QueryObserverOptions } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentRecord } from "../../types/hath";

const listAgents = vi.fn(async () => ({ agents: [] as AgentRecord[] }));
vi.mock("../api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../api")>()), hath: { listAgents: () => listAgents() } }));

const { AGENTS_QUERY_KEY, agentsQueryOptions } = await import("./useEvents");

describe("the shared agents query", () => {
  let client: QueryClient;
  const unsubscribe: Array<() => void> = [];
  const observe = (options: QueryObserverOptions<AgentRecord[], Error, AgentRecord[], AgentRecord[], readonly ["agents"]>) => {
    const observer = new QueryObserver(client, options);
    unsubscribe.push(observer.subscribe(() => undefined));
    return observer;
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    listAgents.mockClear();
  });
  afterEach(() => {
    unsubscribe.splice(0).forEach((stop) => stop());
    client.clear();
  });

  it("reproduces the bug: a skipToken reader beside the fetching observer turns an invalidation into Missing queryFn", async () => {
    observe({ ...agentsQueryOptions, enabled: true });
    await settled();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    observe({ queryKey: AGENTS_QUERY_KEY, queryFn: skipToken });
    await client.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
    expect(client.getQueryState(AGENTS_QUERY_KEY)?.error?.message).toBe(`Missing queryFn: '["agents"]'`);
    vi.restoreAllMocks();
  });

  it("refetches through Hath on invalidation when readers observe it with enabled: false", async () => {
    observe({ ...agentsQueryOptions, enabled: true });
    await settled();
    observe({ ...agentsQueryOptions, enabled: false });
    await client.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
    expect(client.getQueryState(AGENTS_QUERY_KEY)?.status).toBe("success");
    expect(listAgents).toHaveBeenCalledTimes(2);
  });

  it("leaves the cache as it was when only a reader is mounted and the agents are invalidated", async () => {
    client.setQueryData(AGENTS_QUERY_KEY, []);
    observe({ ...agentsQueryOptions, enabled: false });
    await expect(client.invalidateQueries({ queryKey: AGENTS_QUERY_KEY })).resolves.toBeUndefined();
    await client.refetchQueries({ queryKey: AGENTS_QUERY_KEY });
    expect(client.getQueryState(AGENTS_QUERY_KEY)?.error).toBeNull();
  });
});
