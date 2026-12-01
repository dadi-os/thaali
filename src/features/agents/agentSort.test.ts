import { describe, expect, it } from "vitest";
import { agents } from "../../dev/fixtures/hath";
import type { AgentPresence, AgentRecord, PresenceState } from "../../types/hath";
import { nextSort, parseSort, sortAgents, sortParam } from "./agentSort";

const base = agents("normal")[0]!;
const presence = (state: PresenceState, activity: string | null = null): AgentPresence => ({ state, activity, waiting_on: [], standing: null, since: null });
const agent = (id: string, over: { state?: PresenceState; activity?: string | null; tasks?: number; at?: string } = {}): AgentRecord => ({
  ...base,
  id,
  name: id,
  presence: presence(over.state ?? "idle", over.activity ?? null),
  updated_at: over.at ?? "2026-11-15T12:00:00Z",
  sessions: { tasks: Array.from({ length: over.tasks ?? 0 }, (_, i) => ({ ...base.sessions.tasks[0]!, id: `task/browser/${id}${i}` })) },
});
const ids = (list: AgentRecord[]) => list.map((a) => a.id);
const of = (a: AgentRecord) => a.presence;

describe("nextSort", () => {
  it("cycles each column through its first direction, the other, then the tree order", () => {
    expect(nextSort(null, "name")).toEqual({ key: "name", dir: "asc" });
    expect(nextSort({ key: "name", dir: "asc" }, "name")).toEqual({ key: "name", dir: "desc" });
    expect(nextSort({ key: "name", dir: "desc" }, "name")).toBeNull();
    expect(nextSort(null, "active")).toEqual({ key: "active", dir: "desc" });
    expect(nextSort({ key: "active", dir: "desc" }, "active")).toEqual({ key: "active", dir: "asc" });
    expect(nextSort({ key: "active", dir: "asc" }, "active")).toBeNull();
    expect(nextSort({ key: "name", dir: "desc" }, "helpers")).toEqual({ key: "helpers", dir: "desc" });
  });

  it("keeps the sort in the URL as a key with a minus for descending, ignoring anything else", () => {
    expect(sortParam({ key: "state", dir: "asc" })).toBe("state");
    expect(sortParam({ key: "active", dir: "desc" })).toBe("-active");
    expect(parseSort("-active")).toEqual({ key: "active", dir: "desc" });
    expect(parseSort("bogus")).toBeNull();
    expect(parseSort(null)).toBeNull();
  });
});

describe("sortAgents", () => {
  const list = [
    agent("Zeta", { state: "idle", tasks: 2, at: "2026-11-15T10:00:00Z" }),
    agent("alpha", { state: "stopped", tasks: 0, at: "2026-11-15T11:00:00Z" }),
    agent("beta", { state: "working", activity: "Reading piazza.com", tasks: 1, at: "2026-11-15T09:00:00Z" }),
    agent("gamma", { state: "waiting", activity: "Waiting on bob", tasks: 2, at: "2026-11-15T11:00:00Z" }),
  ];

  it("sorts names by the locale, ignoring case", () => {
    expect(ids(sortAgents(list, of, { key: "name", dir: "asc" }))).toEqual(["alpha", "beta", "gamma", "Zeta"]);
    expect(ids(sortAgents(list, of, { key: "name", dir: "desc" }))).toEqual(["Zeta", "gamma", "beta", "alpha"]);
  });

  it("sorts state by rank, working first, never alphabetically", () => {
    expect(ids(sortAgents(list, of, { key: "state", dir: "asc" }))).toEqual(["beta", "gamma", "Zeta", "alpha"]);
  });

  it("puts agents with nothing in flight after the rest when sorted by what they do, either way", () => {
    expect(ids(sortAgents(list, of, { key: "now", dir: "asc" })).slice(0, 2)).toEqual(["beta", "gamma"]);
    expect(ids(sortAgents(list, of, { key: "now", dir: "desc" })).slice(0, 2)).toEqual(["gamma", "beta"]);
  });

  it("sorts counts and times, breaking ties by name so equal rows never trade places", () => {
    expect(ids(sortAgents(list, of, { key: "helpers", dir: "desc" }))).toEqual(["gamma", "Zeta", "beta", "alpha"]);
    expect(ids(sortAgents(list, of, { key: "active", dir: "desc" }))).toEqual(["alpha", "gamma", "Zeta", "beta"]);
  });
});
