import { ApiError } from "../../shared/api/errors";
import type { NasWebTab, NasWebTree } from "../../types/nas";
import type { Scenario } from "../scenario";
import { withGroupAt, withTabIn, withWorkspaceAt, type Tier } from "../../features/web/tree";

const REQUEST_ID = "7be0c2d4-1f9a-4a68-b5c3-2a84e0d91c57";

function fail(status: number, type: string, message: string): ApiError {
  return new ApiError(`HTTP ${status}: ${JSON.stringify({ error: { type, message } })}`, "http://nas.dadi", REQUEST_ID, status);
}

/** Nas's `/web/*` answers in fixture mode: a tree that mutations change in place, so a drag or a delete sticks until the page reloads, with the failures some scenarios provoke. */
export class FixtureWeb {
  private reads = 0;
  private next = 100;

  constructor(private tree: NasWebTree) {}

  respond(route: string, body: unknown, scenario: Scenario): unknown {
    if (scenario === "web-unsupported") throw fail(404, "not_found", "no such route");
    if (scenario === "web-down") throw new ApiError("HTTP 502: nas.dadi is not answering", "http://nas.dadi", REQUEST_ID, 502);
    if (route === "GET /web/tree") {
      this.reads += 1;
      if (scenario === "web-stale" && this.reads > 1) throw fail(500, "internal_error", "tree unreadable");
      return structuredClone(this.tree);
    }
    let n: RegExpExecArray | null;
    if ((n = /^GET \/web\/tabs\/([^/]+)$/.exec(route))) {
      const found = this.tree.tabs.find((x) => x.id === n![1]);
      if (found === undefined) throw fail(404, "not_found", "no such tab");
      return { ...structuredClone(found), prompts: [] };
    }
    if ((n = /^POST \/web\/tabs\/([^/]+)\/navigate$/.exec(route))) {
      const found = this.tree.tabs.find((x) => x.id === n![1]);
      if (found === undefined) throw fail(404, "not_found", "no such tab");
      const url = (body as { url?: string } | undefined)?.url;
      this.tree = { ...this.tree, rev: this.tree.rev + 1, tabs: this.tree.tabs.map((x) => (x.id === found.id && url !== undefined ? { ...x, url, title: url, can_back: true } : x)) };
      return undefined;
    }
    if ((n = /^POST \/web\/tabs\/([^/]+)\/wake$/.exec(route))) {
      if (scenario === "web-busy") throw fail(409, "busy", "No memory for another workspace");
      this.tree = { ...this.tree, rev: this.tree.rev + 1, tabs: this.tree.tabs.map((x) => (x.id === n![1] ? { ...x, state: "live" as const } : x)) };
      return undefined;
    }
    if (/^POST \/web\/tabs\/[^/]+\/prompts\/[^/]+$/.test(route)) return undefined;
    if (scenario === "web-refused") throw fail(409, "conflict", "The tree changed under this request");
    const input = (body ?? {}) as Record<string, unknown>;
    const bump = (tree: NasWebTree) => (this.tree = { ...tree, rev: tree.rev + 1 });
    const t = this.tree;
    let m: RegExpExecArray | null;
    if (route === "POST /web/groups") {
      const group = { id: `g${this.next++}`, name: String(input.name), order: t.groups.length };
      bump({ ...t, groups: [...t.groups, group] });
      return group;
    }
    if ((m = /^(PATCH|DELETE) \/web\/groups\/([^/]+)$/.exec(route))) {
      if (m[1] === "DELETE") {
        const gone = new Set(t.workspaces.filter((w) => w.group_id === m![2]).map((w) => w.id));
        const tabs = t.tabs.filter((x) => !gone.has(x.workspace_id));
        const favorites = t.favorites.filter((id) => tabs.some((x) => x.id === id));
        bump({ ...t, groups: t.groups.filter((g) => g.id !== m![2]), workspaces: t.workspaces.filter((w) => !gone.has(w.id)), tabs, favorites });
        return { favorites_removed: t.favorites.length - favorites.length };
      }
      if (typeof input.order === "number") bump(withGroupAt(t, m[2]!, input.order));
      if (typeof input.name === "string") bump({ ...this.tree, groups: this.tree.groups.map((g) => (g.id === m![2] ? { ...g, name: input.name as string } : g)) });
      return this.tree.groups.find((g) => g.id === m![2]);
    }
    if (route === "POST /web/workspaces") {
      const groupId = (input.group_id as string | undefined) ?? t.groups[0]?.id ?? "g-new";
      const created = { id: `w${this.next++}`, group_id: groupId, name: String(input.name ?? "Workspace"), order: t.workspaces.length, created_at: new Date().toISOString() };
      const groups = t.groups.some((g) => g.id === groupId) ? t.groups : [...t.groups, { id: groupId, name: "Browsing", order: 0 }];
      bump({ ...t, groups, workspaces: [...t.workspaces, created] });
      return { workspace: created };
    }
    if ((m = /^(PATCH|DELETE) \/web\/workspaces\/([^/]+)$/.exec(route))) {
      if (m[1] === "DELETE") {
        const tabs = t.tabs.filter((x) => x.workspace_id !== m![2]);
        const favorites = t.favorites.filter((id) => tabs.some((x) => x.id === id));
        bump({ ...t, workspaces: t.workspaces.filter((w) => w.id !== m![2]), tabs, favorites });
        return { favorites_removed: t.favorites.length - favorites.length };
      }
      if (typeof input.group_id === "string" || typeof input.order === "number") {
        const current = t.workspaces.find((w) => w.id === m![2])!;
        bump(withWorkspaceAt(t, m[2]!, (input.group_id as string | undefined) ?? current.group_id, (input.order as number | undefined) ?? 0));
      }
      if (typeof input.name === "string") bump({ ...this.tree, workspaces: this.tree.workspaces.map((w) => (w.id === m![2] ? { ...w, name: input.name as string } : w)) });
      return this.tree.workspaces.find((w) => w.id === m![2]);
    }
    if ((m = /^POST \/web\/workspaces\/([^/]+)\/tabs$/.exec(route))) {
      const created: NasWebTab = { id: `t${this.next++}`, workspace_id: m[1]!, pinned: false, favorite: false, where: "box", order: t.tabs.length, url: String(input.url), title: String(input.url), state: "live", loading: false, snapshot_version: 0, can_back: false, can_forward: false, created_by: "user", expires_at: new Date(Date.now() + 36 * 3_600_000).toISOString(), created_at: new Date().toISOString(), last_active_at: new Date().toISOString(), attached: [] };
      bump({ ...t, tabs: [...t.tabs, created] });
      return created;
    }
    if ((m = /^(PATCH|DELETE) \/web\/tabs\/([^/]+)$/.exec(route))) {
      const tab = t.tabs.find((x) => x.id === m![2]);
      if (tab === undefined) throw fail(404, "not_found", "no such tab");
      if (m[1] === "DELETE") {
        bump({ ...t, tabs: t.tabs.filter((x) => x.id !== tab.id), favorites: t.favorites.filter((id) => id !== tab.id) });
        return undefined;
      }
      if (typeof input.workspace_id === "string") {
        const moved = { ...tab, id: `t${this.next++}`, workspace_id: input.workspace_id, state: "live" as const };
        bump({ ...t, tabs: [...t.tabs.filter((x) => x.id !== tab.id), moved], favorites: t.favorites.map((id) => (id === tab.id ? moved.id : id)) });
        return { tab: moved, reopened: true, previous_id: tab.id };
      }
      const tier: Tier = input.favorite === true ? "favorites" : ((input.pinned as boolean | undefined) ?? tab.pinned) ? "pinned" : "temporary";
      const after = (input.favorite_after === null ? "" : (input.favorite_after ?? input.after)) as string | undefined;
      const section = tier === "favorites" ? t.favorites.filter((id) => id !== tab.id) : t.tabs.filter((x) => x.workspace_id === tab.workspace_id && x.pinned === (tier === "pinned") && !x.favorite && x.id !== tab.id).sort((a, b) => a.order - b.order).map((x) => x.id);
      const index = after === undefined ? section.length : after === "" ? 0 : section.indexOf(after) + 1;
      bump(withTabIn(t, tab.id, tier, index));
      return { tab: this.tree.tabs.find((x) => x.id === tab.id), reopened: false };
    }
    throw new Error(`fixtures: no route for nas ${route}`);
  }
}
