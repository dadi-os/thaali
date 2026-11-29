import { describe, expect, it } from "vitest";
import type { AgentPresence, AgentRecord } from "../types/hath";
import {
  applyLiveEvents,
  clearRouterRuns,
  endRouterRun,
  flushLiveEvents,
  getLiveWake,
  getPresence,
  getThoughts,
  hasLocalSend,
  isRouting,
  queueLiveEvent,
  seedPresenceFromAgents,
  seedRouterRuns,
  setLocalSend,
  startRouterRun,
  subscribePresence,
  type LiveEvent,
} from "./presence";

describe("router runs", () => {
  it("stays routing until every overlapping run has ended", () => {
    clearRouterRuns();
    startRouterRun("a");
    startRouterRun("b");
    endRouterRun("a");
    expect(isRouting()).toBe(true);
    endRouterRun("b");
    expect(isRouting()).toBe(false);
  });

  it("ignores the end of a run it never heard start", () => {
    clearRouterRuns();
    endRouterRun("unknown");
    expect(isRouting()).toBe(false);
  });

  it("takes Hath's list as the runs in flight when a device connects mid-run", () => {
    clearRouterRuns();
    seedRouterRuns(["a", "b"]);
    expect(isRouting()).toBe(true);
    seedRouterRuns([]);
    expect(isRouting()).toBe(false);
  });

  it("counts this device's own send as routing until it answers", () => {
    clearRouterRuns();
    setLocalSend(true);
    expect(isRouting()).toBe(true);
    expect(hasLocalSend()).toBe(true);
    setLocalSend(false);
    expect(isRouting()).toBe(false);
    expect(hasLocalSend()).toBe(false);
  });

  it("forgets every run when the mesh goes away", () => {
    startRouterRun("a");
    clearRouterRuns();
    expect(isRouting()).toBe(false);
  });
});

const AT = "2026-11-15T12:00:00.000Z";
const presence = (over: Partial<AgentPresence> = {}): AgentPresence => ({ state: "idle", activity: null, waiting_on: [], standing: null, since: null, ...over });
const agent = (id: string, over: Partial<AgentPresence> = {}) => ({ id, presence: presence(over) }) as AgentRecord;
const started = (agent_id: string, wake_id: string): LiveEvent => ({ type: "wake_started", agent_id, wake_id, reason: { kind: "message", ref: null }, at: AT });
const ended = (agent_id: string, wake_id: string): LiveEvent => ({ type: "wake_ended", agent_id, wake_id, outcome: "yielded", at: AT });
const presenceEvent = (agent_id: string, over: Partial<AgentPresence>): LiveEvent => ({ type: "agent_presence", agent_id, presence: presence(over), at: AT });
const thought = (agent_id: string, step: number, text: string, wake_id = "w1"): LiveEvent => ({ type: "agent_thought", agent_id, wake_id, step, text, at: AT });

describe("presence", () => {
  it("is seeded from the agents list and moved by agent_presence, not by the wake that starts or ends", () => {
    seedPresenceFromAgents([agent("a")]);
    applyLiveEvents([started("a", "w1")]);
    expect(getPresence().a!.state).toBe("idle");
    expect(getLiveWake("a")).toEqual({ wakeId: "w1", counts: { tool_calls: 0, messages_sent: 0, messages_received: 0 } });
    applyLiveEvents([presenceEvent("a", { state: "working", activity: "Reading piazza.com" })]);
    expect(getPresence().a).toMatchObject({ state: "working", activity: "Reading piazza.com" });
    applyLiveEvents([ended("a", "w1")]);
    expect(getPresence().a!.state).toBe("working");
    expect(getLiveWake("a")).toBeUndefined();
  });

  it("takes the counts of wake_activity", () => {
    seedPresenceFromAgents([]);
    applyLiveEvents([started("new", "w2"), { type: "wake_activity", agent_id: "new", wake_id: "w2", counts: { tool_calls: 4, messages_sent: 1, messages_received: 2 } }]);
    expect(getLiveWake("new")?.counts).toEqual({ tool_calls: 4, messages_sent: 1, messages_received: 2 });
  });

  it("drops the live wake and thought of an agent a refetch says is no longer working", () => {
    seedPresenceFromAgents([agent("b", { state: "working" })]);
    applyLiveEvents([started("b", "w3"), thought("b", 1, "reading", "w3")]);
    expect(getThoughts().b?.text).toBe("reading");
    seedPresenceFromAgents([agent("b")]);
    expect(getLiveWake("b")).toBeUndefined();
    expect(getThoughts().b).toBeUndefined();
  });
});

describe("thoughts", () => {
  it("show the newest step's text, and drop a step older than the one shown", () => {
    seedPresenceFromAgents([agent("t", { state: "working" })]);
    applyLiveEvents([thought("t", 1, "first"), thought("t", 2, "second")]);
    expect(getThoughts().t).toEqual({ wakeId: "w1", step: 2, text: "second" });
    applyLiveEvents([thought("t", 1, "late")]);
    expect(getThoughts().t?.text).toBe("second");
    applyLiveEvents([thought("t", 2, "second, longer")]);
    expect(getThoughts().t?.text).toBe("second, longer");
  });

  it("clear when the agent leaves working and when its wake ends", () => {
    seedPresenceFromAgents([agent("u", { state: "working" }), agent("v", { state: "working" })]);
    applyLiveEvents([thought("u", 1, "x"), thought("v", 1, "y")]);
    applyLiveEvents([presenceEvent("u", { state: "waiting", activity: "Waiting on bob" })]);
    expect(getThoughts().u).toBeUndefined();
    applyLiveEvents([ended("v", "w1")]);
    expect(getThoughts().v).toBeUndefined();
  });

  it("do not clear for a presence that is still working", () => {
    seedPresenceFromAgents([agent("w", { state: "working" })]);
    applyLiveEvents([thought("w", 1, "x"), presenceEvent("w", { state: "working", activity: "Searching memory" })]);
    expect(getThoughts().w?.text).toBe("x");
  });
});

describe("live event queue", () => {
  it("applies what arrives together in order and in one pass", () => {
    seedPresenceFromAgents([agent("q", { state: "working" })]);
    let passes = 0;
    const stop = subscribePresence(() => passes++);
    queueLiveEvent(thought("q", 1, "one"));
    queueLiveEvent(thought("q", 2, "two"));
    queueLiveEvent(presenceEvent("q", { state: "idle" }));
    expect(passes).toBe(0);
    flushLiveEvents();
    stop();
    expect(passes).toBe(1);
    expect(getThoughts().q).toBeUndefined();
    expect(getPresence().q!.state).toBe("idle");
  });

  it("is flushed before a refetch seeds, so the list's answer is the later word", () => {
    seedPresenceFromAgents([agent("r", { state: "working" })]);
    queueLiveEvent(presenceEvent("r", { state: "waiting" }));
    seedPresenceFromAgents([agent("r", { state: "idle" })]);
    expect(getPresence().r!.state).toBe("idle");
  });
});
