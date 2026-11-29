import type { AgentPresence, AgentRecord, HathEvent, WakeCounts } from "../types/hath";

/** Each agent's presence: seeded from GET /agents, moved by `agent_presence`, the one source of what an agent is doing. */
export type PresenceMap = Record<string, AgentPresence>;

/** A wake that is running now and what it has done so far. */
export type LiveWake = { wakeId: string; counts: WakeCounts };

/** The newest summarized-thinking tail of an agent's step in flight. */
export type Thought = { wakeId: string; step: number; text: string };

type Listener = (presences: PresenceMap) => void;

const NO_COUNTS: WakeCounts = { tool_calls: 0, messages_sent: 0, messages_received: 0 };

let presences: PresenceMap = {};
/** The running wake of each agent, with the counts `wake_activity` last reported. */
let liveWakes: Record<string, LiveWake> = {};
/** The thought of each agent's step in flight; kept only while the agent works. */
let thoughts: Record<string, Thought> = {};
/** Router runs Hath reported in flight, by run id. */
let routerRuns = new Set<string>();
/** This device's own POST /router calls in flight. */
let localSends = 0;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) {
    listener(presences);
  }
}

/** What each agent is doing, per agent; changes identity on every change, for `useSyncExternalStore`. */
export function getPresence(): PresenceMap {
  return presences;
}

/** The running wake of an agent, or undefined while it has none. */
export function getLiveWake(agentId: string): LiveWake | undefined {
  return liveWakes[agentId];
}

/** The counts of every running wake; changes identity whenever one moves, for `useSyncExternalStore`. */
export function getLiveWakes(): Record<string, LiveWake> {
  return liveWakes;
}

/** The thought of every agent whose step is in flight; changes identity whenever one moves, for `useSyncExternalStore`. */
export function getThoughts(): Record<string, Thought> {
  return thoughts;
}

/** Listens for presence, live-wake and thought changes; returns the unsubscribe function. */
export function subscribePresence(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([id]) => id !== key));
}

/** Seed from GET /agents (or reconnect refetch). An agent that is not working has no live wake and no thought. */
export function seedPresenceFromAgents(agents: AgentRecord[]): void {
  flushLiveEvents();
  const next: PresenceMap = {};
  for (const agent of agents) {
    next[agent.id] = agent.presence;
  }
  const working = (id: string) => next[id]?.state === "working";
  const nextLive = Object.fromEntries(Object.entries(liveWakes).filter(([id]) => working(id)));
  const nextThoughts = Object.fromEntries(Object.entries(thoughts).filter(([id]) => working(id)));
  if (
    JSON.stringify(presences) === JSON.stringify(next) &&
    Object.keys(nextLive).length === Object.keys(liveWakes).length &&
    Object.keys(nextThoughts).length === Object.keys(thoughts).length
  ) {
    return;
  }
  presences = next;
  liveWakes = nextLive;
  thoughts = nextThoughts;
  emit();
}

/** The events that move an agent's presence, live wake or thought without a refetch. */
export type LiveEvent = Extract<HathEvent, { type: "agent_presence" | "agent_thought" | "wake_started" | "wake_ended" | "wake_activity" }>;

/**
 * Applies one event to the state and says whether anything changed. `agent_presence` is the one word on whether the agent works, and a
 * thought does not outlive that; a thought of a step older than the one shown is a late arrival and is dropped; a wake's start opens its live wake and its end
 * closes it with its thought.
 */
function reduce(event: LiveEvent): boolean {
  switch (event.type) {
    case "agent_presence": {
      const current = presences[event.agent_id];
      const same = current !== undefined && JSON.stringify(current) === JSON.stringify(event.presence);
      const leaves = event.presence.state !== "working" && event.agent_id in thoughts;
      if (same && !leaves) {
        return false;
      }
      presences = { ...presences, [event.agent_id]: event.presence };
      if (leaves) {
        thoughts = withoutKey(thoughts, event.agent_id);
      }
      return true;
    }
    case "agent_thought": {
      const current = thoughts[event.agent_id];
      if (current !== undefined && current.wakeId === event.wake_id && (event.step < current.step || (event.step === current.step && event.text === current.text))) {
        return false;
      }
      thoughts = { ...thoughts, [event.agent_id]: { wakeId: event.wake_id, step: event.step, text: event.text } };
      return true;
    }
    case "wake_started":
      liveWakes = { ...liveWakes, [event.agent_id]: { wakeId: event.wake_id, counts: NO_COUNTS } };
      thoughts = withoutKey(thoughts, event.agent_id);
      return true;
    case "wake_ended":
      liveWakes = withoutKey(liveWakes, event.agent_id);
      thoughts = withoutKey(thoughts, event.agent_id);
      return true;
    case "wake_activity":
      liveWakes = { ...liveWakes, [event.agent_id]: { wakeId: event.wake_id, counts: event.counts } };
      return true;
  }
}

/** Applies events in order, then tells listeners once. */
export function applyLiveEvents(events: LiveEvent[]): void {
  let changed = false;
  for (const event of events) {
    changed = reduce(event) || changed;
  }
  if (changed) {
    emit();
  }
}

/** How long live events gather before they are applied together: Hath sends up to two a second per working agent, and one pass is one render. */
export const LIVE_FLUSH_MS = 250;

let queued: LiveEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** Applies every queued event now, in the order they arrived. */
export function flushLiveEvents(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  const batch = queued;
  queued = [];
  applyLiveEvents(batch);
}

/** Queues an event to be applied with the others that arrive within {@link LIVE_FLUSH_MS}, in order; a start or end of a wake is ordered with the thoughts around it. */
export function queueLiveEvent(event: LiveEvent): void {
  queued.push(event);
  flushTimer ??= setTimeout(flushLiveEvents, LIVE_FLUSH_MS);
}

/** True while the router has a run in flight anywhere, or this device's own POST /router has not answered. */
export function isRouting(): boolean {
  return routerRuns.size > 0 || localSends > 0;
}

/** True while this device's own POST /router has not answered; its rejection toasts there, so the event for the same failure stays quiet. */
export function hasLocalSend(): boolean {
  return localSends > 0;
}

/** Replaces the known runs with Hath's list: on connect, since a device that joins mid-run gets no event for the run. */
export function seedRouterRuns(runIds: string[]): void {
  routerRuns = new Set(runIds);
  presences = { ...presences };
  emit();
}

/** Records a `router_started` run. */
export function startRouterRun(runId: string): void {
  routerRuns = new Set(routerRuns).add(runId);
  presences = { ...presences };
  emit();
}

/** Records the end of a run, finished or failed; a run it never heard start is ignored. */
export function endRouterRun(runId: string): void {
  if (!routerRuns.has(runId)) {
    return;
  }
  const next = new Set(routerRuns);
  next.delete(runId);
  routerRuns = next;
  presences = { ...presences };
  emit();
}

/** Counts this device's own POST /router while it is in flight, so routing shows before and without its events. */
export function setLocalSend(inFlight: boolean): void {
  localSends = Math.max(0, localSends + (inFlight ? 1 : -1));
  presences = { ...presences };
  emit();
}

/** Forgets every run: the mesh went away, so none of them can be known to still be running. */
export function clearRouterRuns(): void {
  if (routerRuns.size === 0) {
    return;
  }
  routerRuns = new Set();
  presences = { ...presences };
  emit();
}
