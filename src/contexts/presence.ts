import type { AgentPresence, AgentRecord, HathEvent } from "../types/hath";

/** Each agent's presence: seeded from GET /agents, moved by `agent_presence`, the one source of what an agent is doing. */
export type PresenceMap = Record<string, AgentPresence>;

type Listener = (presences: PresenceMap) => void;

let presences: PresenceMap = {};
/** Router requests Hath reported in flight, by request id. */
let routerRequests = new Set<string>();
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

/** Listens for presence changes; returns the unsubscribe function. */
export function subscribePresence(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Seed from GET /agents (or reconnect refetch). */
export function seedPresenceFromAgents(agents: AgentRecord[]): void {
  flushLiveEvents();
  const next: PresenceMap = {};
  for (const agent of agents) {
    next[agent.id] = agent.presence;
  }
  if (JSON.stringify(presences) === JSON.stringify(next)) {
    return;
  }
  presences = next;
  emit();
}

/** The event that moves an agent's presence without a refetch. */
export type LiveEvent = Extract<HathEvent, { type: "agent_presence" }>;

/** Applies one event to the state and says whether anything changed: `agent_presence` is the one word on what the agent is doing. */
function reduce(event: LiveEvent): boolean {
  const current = presences[event.agent_id];
  if (current !== undefined && JSON.stringify(current) === JSON.stringify(event.presence)) {
    return false;
  }
  presences = { ...presences, [event.agent_id]: event.presence };
  return true;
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

/** How long presence events gather before they are applied together: Hath can send several a second, and one pass is one render. */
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

/** Queues an event to be applied with the others that arrive within {@link LIVE_FLUSH_MS}, in order. */
export function queueLiveEvent(event: LiveEvent): void {
  queued.push(event);
  flushTimer ??= setTimeout(flushLiveEvents, LIVE_FLUSH_MS);
}

/** True while the router has a run in flight anywhere, or this device's own POST /router has not answered. */
export function isRouting(): boolean {
  return routerRequests.size > 0 || localSends > 0;
}

/** True while this device's own POST /router has not answered; its rejection toasts there, so the event for the same failure stays quiet. */
export function hasLocalSend(): boolean {
  return localSends > 0;
}

/** Replaces the known requests with Hath's list: on connect, since a device that joins mid-request gets no event for it. */
export function seedRouterRequests(requestIds: string[]): void {
  routerRequests = new Set(requestIds);
  presences = { ...presences };
  emit();
}

/** Records a `router_started` request. */
export function startRouterRequest(requestId: string): void {
  routerRequests = new Set(routerRequests).add(requestId);
  presences = { ...presences };
  emit();
}

/** Records the end of a request, finished or failed; one it never heard start is ignored. */
export function endRouterRequest(requestId: string): void {
  if (!routerRequests.has(requestId)) {
    return;
  }
  const next = new Set(routerRequests);
  next.delete(requestId);
  routerRequests = next;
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
export function clearRouterRequests(): void {
  if (routerRequests.size === 0) {
    return;
  }
  routerRequests = new Set();
  presences = { ...presences };
  emit();
}
