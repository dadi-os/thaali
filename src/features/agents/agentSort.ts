import type { AgentPresence, AgentRecord, PresenceState } from "../../types/hath";

/** A column of the Hath list that sorts. */
export type SortKey = "name" | "state" | "now" | "helpers" | "active";

/** How the list is sorted; null is the tree order, each agent under its parent. */
export type AgentSort = { key: SortKey; dir: "asc" | "desc" } | null;

/** The direction a column's first click takes: names and words A to Z, state working first, counts most first, times newest first. */
const FIRST: Record<SortKey, "asc" | "desc"> = { name: "asc", state: "asc", now: "asc", helpers: "desc", active: "desc" };

/** The order of states when sorted by state, ascending: what needs eyes first. */
const STATE_RANK: Record<PresenceState, number> = { working: 0, waiting: 1, idle: 2, stopped: 3 };

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/** The sort after a click on `key`: its first direction, then the other, then back to the tree order. */
export function nextSort(current: AgentSort, key: SortKey): AgentSort {
  if (current === null || current.key !== key) {
    return { key, dir: FIRST[key] };
  }
  return current.dir === FIRST[key] ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : null;
}

/** `sort` as the URL keeps it (`state` ascending is `state`, descending `-state`), and back; anything else is the tree order. */
export function sortParam(sort: AgentSort): string | null {
  return sort === null ? null : `${sort.dir === "desc" ? "-" : ""}${sort.key}`;
}
export function parseSort(param: string | null): AgentSort {
  const key = param?.replace(/^-/, "");
  return key !== undefined && key in FIRST ? { key: key as SortKey, dir: param!.startsWith("-") ? "desc" : "asc" } : null;
}

/**
 * The agents in `sort`'s order. Each column compares its own way (names and words by the locale, ignoring case; state by
 * {@link STATE_RANK}; helpers by count; last active by instant), and ties fall back to the name and then the id, so equal
 * rows never trade places as the data refreshes. An agent with no activity sorts after those with one either way.
 */
export function sortAgents(agents: AgentRecord[], presenceOf: (agent: AgentRecord) => AgentPresence, sort: NonNullable<AgentSort>): AgentRecord[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  const byName = (a: AgentRecord, b: AgentRecord) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const primary = (a: AgentRecord, b: AgentRecord): number => {
    switch (sort.key) {
      case "name":
        return 0;
      case "state":
        return STATE_RANK[presenceOf(a).state] - STATE_RANK[presenceOf(b).state];
      case "now": {
        const x = presenceOf(a).activity;
        const y = presenceOf(b).activity;
        if (x === null || y === null) {
          return x === y ? 0 : x === null ? 1 * sign : -1 * sign;
        }
        return collator.compare(x, y);
      }
      case "helpers":
        return a.sessions.tasks.length - b.sessions.tasks.length;
      case "active":
        return Date.parse(a.updated_at) - Date.parse(b.updated_at);
    }
  };
  return [...agents].sort((a, b) => sign * primary(a, b) || (sort.key === "name" ? sign : 1) * byName(a, b));
}
