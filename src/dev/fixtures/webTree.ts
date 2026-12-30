import { ApiError } from "../../shared/api/errors";
import type { NasWebTab, NasWebTree, NasWebViewState } from "../../types/nas";
import type { NasWebTabTarget } from "../../shared/api/nas/web";
import { becomeTab, newTabOf, withMadeTab } from "../../features/web/data/newTab";
import type { Scenario } from "../scenario";
import { folderIdOf, isSystemOwned, withFolderIn, sectionOf, withTabIn, withWorkspaceAt, workspacesOf, type Tier } from "../../features/web/tree";

const REQUEST_ID = "7be0c2d4-1f9a-4a68-b5c3-2a84e0d91c57";

function fail(status: number, type: string, message: string): ApiError {
  return new ApiError(`HTTP ${status}: ${JSON.stringify({ error: { type, message } })}`, "http://nas.dadi", REQUEST_ID, status);
}

/** Refuses the file tab paths and view states Nas refuses, in its words, so a request only the real box would turn down fails here too. */
function checkFileTab(input: Record<string, unknown>): void {
  const canonical = (path: string) => /^(file:\/\/)?\/([^/]+(\/[^/]+)*\/?)?$/.test(path) && !path.split("/").some((part) => part === "." || part === "..");
  if (typeof input.path === "string" && !canonical(input.path)) throw fail(400, "invalid_request", `path "${input.path}" is not canonical`);
  const view = input.view_state as NasWebViewState | undefined;
  if (view === undefined) return;
  const open = view.open_files ?? [];
  if (open.length > 50 || (view.expanded ?? []).length > 200) throw fail(400, "invalid_request", "view_state holds at most 50 open files and 200 expanded folders");
  if (![...open, ...(view.expanded ?? [])].every(canonical)) throw fail(400, "invalid_request", "view_state paths must be file:// URLs or absolute paths");
  if (view.active !== undefined && !open.includes(view.active)) throw fail(400, "invalid_request", "view_state active must be one of open_files");
}

/** Nas's `/web/*` answers in fixture mode: a tree that mutations change in place, so a drag or a delete sticks until the page reloads, with the failures some scenarios provoke. */
export class FixtureWeb {
  private reads = 0;
  private next = 100;

  constructor(private tree: NasWebTree) {}

  /** Ends the helper run `task` (`task/browser/<id>`) as an interrupt does: the tab it worked in has no `driving` any more. Nothing structural changed, so `rev` stays. */
  interrupt(task: string): void {
    const held = this.tree.tabs.find((x) => x.driving?.task === task);
    if (held === undefined) throw fail(409, "conflict", "the run is not working");
    this.tree = { ...this.tree, tabs: this.tree.tabs.map((x) => (x.id === held.id ? { ...x, driving: undefined } : x)) };
  }

  /** `tab` made what a create or a become asks for, with what only the box knows: a shell's state, a box page loaded. */
  private became(tab: NasWebTab, input: Record<string, unknown>): NasWebTab {
    checkFileTab(input);
    const shown = becomeTab(tab, { ...input, kind: input.kind ?? "web" } as NasWebTabTarget);
    return shown.kind === "terminal" ? { ...shown, terminal_id: `${tab.id}-tmux`, terminal: { alive: true, busy: false, cwd: String(input.cwd ?? "/var/home/ankur") } } : shown.state === "waking" ? { ...shown, state: "live" } : shown;
  }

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
    const owned = (workspace: string | undefined) => {
      if (workspace !== undefined && isSystemOwned(this.tree, workspace)) throw fail(403, "workspace_system_owned", `workspace ${workspace} belongs to an agent; its tabs end by themselves an hour after last use`);
    };
    const bump = (tree: NasWebTree) => (this.tree = { ...tree, rev: tree.rev + 1 });
    const t = this.tree;
    let m: RegExpExecArray | null;
    if (route === "POST /web/workspaces") {
      if (scenario === "web-flaky") throw new ApiError("HTTP 503: nas.dadi is not answering", "http://nas.dadi", REQUEST_ID, 503);
      if ("group_id" in input) throw fail(400, "invalid_request", "unknown field group_id");
      const created = { id: `w${this.next++}`, name: String(input.name ?? "Workspace"), order: workspacesOf(t).length, created_at: new Date().toISOString() };
      bump({ ...t, workspaces: [...t.workspaces, created] });
      return { workspace: created };
    }
    if ((m = /^(PATCH|DELETE) \/web\/workspaces\/([^/]+)$/.exec(route))) {
      if (!t.workspaces.some((w) => w.id === m![2])) throw fail(404, "not_found", `workspace ${m[2]} not found`);
      owned(m[2]);
      if (m[1] === "DELETE") {
        const tabs = t.tabs.filter((x) => x.workspace_id !== m![2]);
        bump({ ...t, workspaces: t.workspaces.filter((w) => w.id !== m![2]), tabs });
        return undefined;
      }
      if ("group_id" in input) throw fail(400, "invalid_request", "unknown field group_id");
      if (typeof input.order === "number") bump(withWorkspaceAt(t, m[2]!, input.order));
      if (typeof input.name === "string") bump({ ...this.tree, workspaces: this.tree.workspaces.map((w) => (w.id === m![2] ? { ...w, name: input.name as string } : w)) });
      return this.tree.workspaces.find((w) => w.id === m![2]);
    }
    if ((m = /^POST \/web\/workspaces\/([^/]+)\/folders$/.exec(route))) {
      owned(m[1]);
      const held = t.folders.find((folder) => folder.id === input.id);
      if (held !== undefined) return held;
      if ("pinned" in input) throw fail(400, "invalid_request", "unknown field pinned");
      const created = { id: String(input.id), workspace_id: m[1]!, name: String(input.name), order: sectionOf(t, m[1]!, null, "pinned").length };
      bump({ ...t, folders: [...t.folders, created] });
      return created;
    }
    if ((m = /^(PATCH|DELETE) \/web\/folders\/([^/]+)$/.exec(route))) {
      const folder = t.folders.find((candidate) => candidate.id === m![2]);
      if (folder === undefined) throw fail(404, "not_found", `folder ${m[2]} not found`);
      if (m[1] === "DELETE") {
        if (t.tabs.some((tab) => tab.folder_id === folder.id)) throw fail(409, "folder_not_empty", "the folder still holds tabs");
        bump({ ...t, folders: t.folders.filter((other) => other.id !== folder.id) });
        return undefined;
      }
      if ("pinned" in input) throw fail(400, "invalid_request", "unknown field pinned");
      if (typeof input.order === "number") bump(withFolderIn(t, folder.id, input.order));
      if (typeof input.after === "string") {
        const ids = sectionOf(t, folder.workspace_id, null, "pinned").filter((other) => other !== folder.id);
        bump(withFolderIn(t, folder.id, input.after === "" ? 0 : ids.indexOf(input.after) + 1));
      }
      if (typeof input.name === "string") bump({ ...this.tree, folders: this.tree.folders.map((other) => (other.id === folder.id ? { ...other, name: input.name as string } : other)) });
      return this.tree.folders.find((other) => other.id === folder.id);
    }
    if ((m = /^POST \/web\/workspaces\/([^/]+)\/tabs$/.exec(route))) {
      owned(m[1]);
      const held = t.tabs.find((tab) => tab.id === input.id);
      if (held !== undefined) return held;
      const blank: NasWebTab = { ...newTabOf(typeof input.id === "string" ? input.id : `t${this.next++}`, m[1]!), expires_at: new Date(Date.now() + 36 * 3_600_000).toISOString() };
      const made = withMadeTab(t, input.kind === "new" ? blank : this.became(blank, input), typeof input.after === "string" ? input.after : undefined, typeof input.folder_id === "string" ? input.folder_id : null);
      bump(made.tree);
      return made.tab;
    }
    if ((m = /^POST \/web\/tabs\/([^/]+)\/become$/.exec(route))) {
      const tab = t.tabs.find((x) => x.id === m![1]);
      if (tab === undefined) throw fail(404, "not_found", "no such tab");
      if (tab.kind === input.kind) return tab;
      if (tab.kind !== "new") throw fail(409, "tab_not_new", `tab ${tab.id} is already a ${tab.kind} tab`);
      const became = this.became(tab, input);
      bump({ ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? became : x)) });
      return became;
    }
    if ((m = /^(PATCH|DELETE) \/web\/tabs\/([^/]+)$/.exec(route))) {
      const tab = t.tabs.find((x) => x.id === m![2]);
      if (tab === undefined) throw fail(404, "not_found", "no such tab");
      if (m[1] === "PATCH") owned(tab.workspace_id);
      if (m[1] === "DELETE") {
        bump({ ...t, tabs: t.tabs.filter((x) => x.id !== tab.id) });
        return undefined;
      }
      if (typeof input.workspace_id === "string") {
        owned(input.workspace_id);
        // As Nas: the tab leaves its folder unless one is given, and keeps its pin unless `pinned` says otherwise.
        const folder = typeof input.folder_id === "string" ? input.folder_id : "";
        const pinned = folder !== "" || ((input.pinned as boolean | undefined) ?? tab.pinned);
        const moved = { ...tab, id: `t${this.next++}`, workspace_id: input.workspace_id, state: "live" as const, pinned, folder_id: folder === "" ? undefined : folder };
        bump({ ...t, tabs: [...t.tabs.filter((x) => x.id !== tab.id), moved] });
        return { tab: moved, reopened: true, previous_id: tab.id };
      }
      if ("cwd" in input) {
        // As Nas: a shell running something is never typed into.
        if (tab.kind !== "terminal") throw fail(400, "invalid_request", "only a terminal tab has a directory");
        if (tab.terminal?.busy === true) throw fail(409, "terminal_busy", "the shell is running a command");
        this.tree = { ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? { ...x, terminal: { alive: true, busy: false, ...x.terminal, cwd: String(input.cwd) } } : x)) };
        return { tab: this.tree.tabs.find((x) => x.id === tab.id), reopened: false };
      }
      if ("title" in input) throw fail(400, "invalid_request", "unknown field title");
      if ("favorite" in input || "favorite_after" in input) throw fail(400, "invalid_request", "unknown field favorite");
      const folder = typeof input.folder_id === "string" ? (input.folder_id === "" ? null : input.folder_id) : folderIdOf(tab);
      if (input.view_state !== undefined || input.path !== undefined) {
        checkFileTab(input);
        bump({ ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? ({ ...x, ...input } as NasWebTab) : x)) });
        return { tab: this.tree.tabs.find((x) => x.id === tab.id), reopened: false };
      }
      const tier: Tier = folder !== null || ((input.pinned as boolean | undefined) ?? tab.pinned) ? "pinned" : "temporary";
      const after = input.after as string | undefined;
      const section = sectionOf(t, tab.workspace_id, folder, tier).filter((id) => id !== tab.id);
      const index = after === undefined ? section.length : after === "" ? 0 : section.indexOf(after) + 1;
      bump(withTabIn(t, tab.id, tier, index, folder));
      return { tab: this.tree.tabs.find((x) => x.id === tab.id), reopened: false };
    }
    throw new Error(`fixtures: no route for nas ${route}`);
  }
}
