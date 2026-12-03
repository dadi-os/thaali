import { describe, expect, it } from "vitest";
import type { AgentPresence, AgentRecord } from "../types/hath";
import {
  applyLiveEvents,
  clearRouterRequests,
  endRouterRequest,
  flushLiveEvents,
  getPresence,
  hasLocalSend,
  isRouting,
  queueLiveEvent,
  seedPresenceFromAgents,
  seedRouterRequests,
  setLocalSend,
  startRouterRequest,
  subscribePresence,
  type LiveEvent,
} from "./presence";

describe("router requests", () => {
  it("stays routing until every overlapping request has ended", () => {
    clearRouterRequests();
    startRouterRequest("a");
    startRouterRequest("b");
    endRouterRequest("a");
    expect(isRouting()).toBe(true);
    endRouterRequest("b");
    expect(isRouting()).toBe(false);
  });

  it("ignores the end of a request it never heard start", () => {
    clearRouterRequests();
    endRouterRequest("unknown");
    expect(isRouting()).toBe(false);
  });

  it("takes Hath's list as the runs in flight when a device connects mid-run", () => {
    clearRouterRequests();
    seedRouterRequests(["a", "b"]);
    expect(isRouting()).toBe(true);
    seedRouterRequests([]);
    expect(isRouting()).toBe(false);
  });

  it("counts this device's own send as routing until it answers", () => {
    clearRouterRequests();
    setLocalSend(true);
    expect(isRouting()).toBe(true);
    expect(hasLocalSend()).toBe(true);
    setLocalSend(false);
    expect(isRouting()).toBe(false);
    expect(hasLocalSend()).toBe(false);
  });

  it("forgets every request when the mesh goes away", () => {
    startRouterRequest("a");
    clearRouterRequests();
    expect(isRouting()).toBe(false);
  });
});

const AT = "2026-11-15T12:00:00.000Z";
const presence = (over: Partial<AgentPresence> = {}): AgentPresence => ({ state: "idle", activity: null, waiting_on: [], since: null, ...over });
const agent = (id: string, over: Partial<AgentPresence> = {}) => ({ id, presence: presence(over) }) as AgentRecord;
const presenceEvent = (agent_id: string, over: Partial<AgentPresence>): LiveEvent => ({ type: "agent_presence", agent_id, presence: presence(over), at: AT });

describe("presence", () => {
  it("is seeded from the agents list and moved by agent_presence", () => {
    seedPresenceFromAgents([agent("a")]);
    expect(getPresence().a!.state).toBe("idle");
    applyLiveEvents([presenceEvent("a", { state: "working", activity: "Reading piazza.com" })]);
    expect(getPresence().a).toMatchObject({ state: "working", activity: "Reading piazza.com" });
  });

  it("tells no one when the same presence arrives again", () => {
    seedPresenceFromAgents([agent("s", { state: "working" })]);
    let passes = 0;
    const stop = subscribePresence(() => passes++);
    applyLiveEvents([presenceEvent("s", { state: "working" })]);
    stop();
    expect(passes).toBe(0);
  });
});

describe("live event queue", () => {
  it("applies what arrives together in order and in one pass", () => {
    seedPresenceFromAgents([agent("q", { state: "working" })]);
    let passes = 0;
    const stop = subscribePresence(() => passes++);
    queueLiveEvent(presenceEvent("q", { state: "waiting" }));
    queueLiveEvent(presenceEvent("q", { state: "idle" }));
    expect(passes).toBe(0);
    flushLiveEvents();
    stop();
    expect(passes).toBe(1);
    expect(getPresence().q!.state).toBe("idle");
  });

  it("is flushed before a refetch seeds, so the list's answer is the later word", () => {
    seedPresenceFromAgents([agent("r", { state: "working" })]);
    queueLiveEvent(presenceEvent("r", { state: "waiting" }));
    seedPresenceFromAgents([agent("r", { state: "idle" })]);
    expect(getPresence().r!.state).toBe("idle");
  });
});
