import { ApiError } from "../../shared/api/errors";
import type { NasWebTab, NasWebTree, NasWebViewState } from "../../types/nas";
import type { NasWebTabTarget } from "../../shared/api/nas/web";
import { becomeTab, seatOf, withMadeTab } from "../../features/web/data/newTab";
import type { Scenario } from "../scenario";
import { layoutProblem, leavesOf, MAX_PANES } from "../../features/web/composed/layout";
import { panesOf, withComposed, withoutComposed, withPaneAdded, withPaneRemoved, withPanesFollowing } from "../../features/web/composed/model";
import type { NasWebCompose, NasWebPaneTab, NasWebSeat } from "../../shared/api/nas/web";
import type { NasWebLayout } from "../../types/nas";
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
  private became(tab: Parameters<typeof becomeTab>[0], input: Record<string, unknown>): NasWebTab {
    checkFileTab(input);
    const shown = becomeTab(tab, { ...input, kind: input.kind ?? "web" } as NasWebTabTarget);
    return shown.kind === "terminal" ? { ...shown, terminal_id: `${tab.id}-tmux`, terminal: { alive: true, busy: false, cwd: String(input.cwd ?? "/var/home/ankur") } } : shown.state === "waking" ? { ...shown, state: "live" } : shown;
  }

  /** `tab` put in `folder` where a patch asks, as Nas does: `after` must name a sibling there, a tab pinned now takes the place it is at as its bookmark unless one is named, and an unpinned tab has none. */
  private placed(tree: NasWebTree, tab: NasWebTab, folder: string | null, input: Record<string, unknown>): NasWebTree {
    if (folder !== null && !tree.folders.some((other) => other.id === folder && other.workspace_id === tab.workspace_id)) throw fail(400, "invalid_request", `folder ${folder} is not a folder of workspace ${tab.workspace_id}`);
    if (folder !== null && input.pinned === false) throw fail(409, "tab_in_folder", `tab ${tab.id} is in a folder and stays pinned; move it out of the folder to unpin it`);
    const pinned = folder !== null || ((input.pinned as boolean | undefined) ?? tab.pinned);
    const field = tab.kind === "file" ? "pinned_path" : tab.kind === "terminal" ? "pinned_cwd" : "pinned_url";
    if (typeof input[field] === "string" && !pinned) throw fail(409, "tab_not_pinned", `tab ${tab.id} is not pinned; pin it first`);
    const at = tab.kind === "file" ? tab.path : tab.kind === "terminal" ? tab.terminal?.cwd : tab.url;
    const bookmark = !pinned ? undefined : ((input[field] as string | undefined) ?? (tab.pinned ? tab[field] : at));
    const tier: Tier = pinned ? "pinned" : "temporary";
    const after = (input.after as string | undefined) ?? (tab.pinned && !pinned ? "" : undefined);
    const section = sectionOf(tree, tab.workspace_id, folder, tier).filter((id) => id !== tab.id);
    if (after !== undefined && after !== "" && !section.includes(after)) throw fail(400, "invalid_request", `after ${after} is not a sibling in the same workspace, folder and pinned tier`);
    const stays = input.after === undefined && pinned === tab.pinned && folder === folderIdOf(tab) && tree === this.tree;
    const there = stays ? tree : withTabIn(tree, tab.id, tier, after === undefined ? section.length : after === "" ? 0 : section.indexOf(after) + 1, folder);
    // As Nas: a pinned file tab's home keeps a view, the one named, else the one the tab is in when it is pinned or its home is moved.
    if (input.pinned_view !== undefined && (tab.kind !== "file" || (input.pinned_view !== "view" && input.pinned_view !== "edit"))) throw fail(400, "invalid_request", "pinned_view must be view or edit, on a file tab");
    if (input.pinned_view !== undefined && !pinned) throw fail(409, "tab_not_pinned", `tab ${tab.id} is not pinned; pin it first`);
    const view = !pinned || tab.kind !== "file" ? undefined : ((input.pinned_view as NasWebTab["pinned_view"]) ?? (!tab.pinned || input.pinned_path !== undefined || tab.pinned_view === undefined ? (tab.view_state?.mode === "view" ? "view" : "edit") : tab.pinned_view));
    return { ...there, tabs: there.tabs.map((x) => (x.id === tab.id ? { ...x, [field]: bookmark, pinned_view: view } : x)) };
  }

  /** The tab a compose or a pane joining names: the one there is, else the one the entry makes, as a create would. */
  private entered(tree: NasWebTree, workspace: string, entry: NasWebPaneTab): NasWebTab | undefined {
    if (tree.tabs.some((tab) => tab.id === entry.id)) return undefined;
    return { ...this.became(seatOf(entry.id, workspace), entry as Record<string, unknown>), expires_at: new Date(Date.now() + 36 * 3_600_000).toISOString() };
  }

  /** Refuses an arrangement Nas refuses: its leaves must be exactly `panes`. */
  private checkLayout(layout: NasWebLayout, panes: readonly string[]): void {
    const problem = layoutProblem(layout);
    const leaves = leavesOf(layout);
    if (problem !== null || leaves.length !== panes.length || !panes.every((id) => leaves.includes(id))) throw fail(409, "layout_invalid", problem ?? "the layout's leaves are not the composed tab's panes");
  }

  /** What Nas answers a compose, a pane joining and a pane leaving. */
  private composition(id: string, removed?: string, survivor?: string) {
    const composed = this.tree.tabs.find((tab) => tab.id === id);
    const find = (tab: string | undefined) => this.tree.tabs.find((held) => held.id === tab);
    return { ...(composed === undefined ? {} : { composed }), panes: composed === undefined ? [] : panesOf(this.tree, composed), ...(find(removed) === undefined ? {} : { removed: find(removed) }), ...(find(survivor) === undefined ? {} : { survivor: find(survivor) }) };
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
      const seat = seatOf(typeof input.id === "string" ? input.id : `t${this.next++}`, m[1]!);
      const made = withMadeTab(t, { ...this.became(seat, input), expires_at: new Date(Date.now() + 36 * 3_600_000).toISOString() }, typeof input.after === "string" ? input.after : undefined, typeof input.folder_id === "string" ? input.folder_id : null);
      bump(made.tree);
      return made.tab;
    }
    if (route === "POST /web/compose") {
      const ask = input as unknown as NasWebCompose;
      owned(ask.workspace_id);
      if (t.tabs.some((tab) => tab.id === ask.id)) return this.composition(ask.id);
      if (ask.tabs.length < 2 || ask.tabs.length > MAX_PANES) throw fail(400, "invalid_request", "a composed tab has two to four panes");
      this.checkLayout(ask.layout, ask.tabs.map((entry) => entry.id));
      const made = ask.tabs.flatMap((entry) => this.entered(t, ask.workspace_id, entry) ?? []);
      bump(withComposed(t, ask, made));
      return this.composition(ask.id);
    }
    if ((m = /^POST \/web\/tabs\/([^/]+)\/panes$/.exec(route))) {
      const composed = t.tabs.find((tab) => tab.id === m![1] && tab.kind === "composed");
      if (composed === undefined) throw fail(404, "not_found", "no such composed tab");
      const ask = input as unknown as { tab: NasWebPaneTab; layout: NasWebLayout; pinned_layout?: NasWebLayout };
      const panes = panesOf(t, composed).map((pane) => pane.id);
      if (panes.includes(ask.tab.id)) return this.composition(composed.id);
      if (panes.length >= MAX_PANES) throw fail(409, "compose_full", "a composed tab holds at most four panes");
      this.checkLayout(ask.layout, [...panes, ask.tab.id]);
      bump(withPaneAdded(t, composed.id, ask.tab, ask.layout, ask.pinned_layout, this.entered(t, composed.workspace_id, ask.tab)));
      return this.composition(composed.id);
    }
    if ((m = /^DELETE \/web\/tabs\/([^/]+)\/panes\/([^/]+)$/.exec(route))) {
      const composed = t.tabs.find((tab) => tab.id === m![1] && tab.kind === "composed");
      if (composed === undefined) throw fail(404, "not_found", "no such composed tab");
      const panes = panesOf(t, composed).map((pane) => pane.id);
      if (!panes.includes(m[2]!)) throw fail(404, "not_found", `tab ${m[2]} is not a pane of ${composed.id}`);
      const ask = input as { layout?: NasWebLayout; to?: NasWebSeat };
      if (ask.layout !== undefined && panes.length > 2) this.checkLayout(ask.layout, panes.filter((id) => id !== m![2]));
      bump(withPaneRemoved(t, composed.id, m[2]!, ask));
      return this.composition(composed.id, m[2], panes.length === 2 ? panes.find((id) => id !== m![2]) : undefined);
    }
    if ((m = /^POST \/web\/tabs\/([^/]+)\/become$/.exec(route))) {
      const tab = t.tabs.find((x) => x.id === m![1]);
      if (tab === undefined) throw fail(404, "not_found", "no such tab");
      if (tab.kind === input.kind) return tab;
      owned(tab.workspace_id);
      // As Nas: a shell that is running something is ended only when the ask says so.
      if (tab.kind === "terminal" && tab.terminal?.busy === true && input.end_running !== true) throw fail(409, "terminal_busy", "the shell is running a command");
      const became = this.became(tab, input);
      bump({ ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? became : x)) });
      return became;
    }
    if ((m = /^(?:POST \/web\/tabs\/([^/]+)\/opened|PATCH \/web\/tabs\/([^/]+)\/local)$/.exec(route))) {
      // What a device running the page itself reports, which only the app's own engine sends.
      const tab = t.tabs.find((x) => x.id === (m![1] ?? m![2]));
      if (tab === undefined) throw fail(404, "not_found", "no such tab");
      if (m[2] === undefined) {
        if (tab.kind !== "terminal" || tab.state !== "gone") return tab;
        // As Nas: opening an unloaded terminal starts a shell where it was left.
        const loaded = { ...tab, state: "live" as const, terminal: { alive: true, busy: false, cwd: tab.terminal?.cwd } };
        bump({ ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? loaded : x)) });
        return loaded;
      }
      const { url, title, loading, scroll } = input as { url?: string; title?: string; loading?: boolean; scroll?: { x: number; y: number } };
      const told = { ...tab, ...(url === undefined ? {} : { url }), ...(title === undefined ? {} : { title }), ...(loading === undefined ? {} : { loading }), ...(scroll === undefined ? {} : { scroll }) };
      this.tree = { ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? told : x)) };
      return told;
    }
    if ((m = /^POST \/web\/tabs\/([^/]+)\/freeze$/.exec(route))) {
      const tab = t.tabs.find((x) => x.id === m![1]);
      if (tab === undefined) throw fail(404, "not_found", "no such tab");
      if (tab.kind === "composed") {
        // As Nas: every pane is unloaded as its kind, and the layout, the addresses and the pins stay.
        bump({ ...t, tabs: t.tabs.map((x) => (x.composed_in !== tab.id ? x : x.kind === "terminal" ? { ...x, state: "gone" as const, terminal: { alive: false, busy: false, cwd: x.terminal?.cwd } } : x.kind === "web" && x.where !== "local" ? { ...x, state: "frozen" as const } : x)) });
        return tab;
      }
      if (tab.kind !== "terminal") throw fail(409, "tab_not_web", "only a page or a terminal is unloaded on the box");
      owned(tab.workspace_id);
      // As Nas: the shell ends with what it runs, and the tab stays where it was.
      const unloaded = { ...tab, state: "gone" as const, terminal: { alive: false, busy: false, cwd: tab.terminal?.cwd } };
      bump({ ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? unloaded : x)) });
      return unloaded;
    }
    if ((m = /^(PATCH|DELETE) \/web\/tabs\/([^/]+)$/.exec(route))) {
      const tab = t.tabs.find((x) => x.id === m![2]);
      if (tab === undefined) throw fail(404, "not_found", "no such tab");
      if (m[1] === "PATCH") owned(tab.workspace_id);
      if (m[1] === "DELETE") {
        // As Nas: a composed tab goes with its panes, and a pane that goes leaves the layout (the composed tab ends at one).
        bump(tab.kind === "composed" ? withoutComposed(t, tab.id) : tab.composed_in === undefined ? { ...t, tabs: t.tabs.filter((x) => x.id !== tab.id) } : ((left) => ({ ...left, tabs: left.tabs.filter((x) => x.id !== tab.id) }))(withPaneRemoved(t, tab.composed_in, tab.id, {})));
        return undefined;
      }
      if (tab.composed_in !== undefined && ("pinned" in input || "after" in input || "folder_id" in input || "workspace_id" in input)) throw fail(409, "tab_is_pane", `tab ${tab.id} is a pane; take it out first`);
      if (tab.kind === "composed") {
        const panes = panesOf(t, tab).map((pane) => pane.id);
        const answer = () => ({ tab: this.tree.tabs.find((x) => x.id === tab.id), reopened: false });
        const set = (change: Partial<NasWebTab>) => ({ ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? { ...x, ...change } : x)) });
        if (input.home === true) {
          if (!tab.pinned || tab.pinned_layout === undefined) throw fail(409, "tab_not_pinned", `tab ${tab.id} is not pinned; pin it first`);
          this.tree = set({ layout: tab.pinned_layout });
          return answer();
        }
        if (typeof input.name === "string") {
          if (input.name.trim() === "" || input.name.length > 80) throw fail(400, "invalid_request", "name is 1 to 80 characters");
          bump(set({ name: input.name }));
          return answer();
        }
        if (input.pinned_layout !== undefined && !("pinned" in input)) {
          if (!tab.pinned) throw fail(409, "tab_not_pinned", `tab ${tab.id} is not pinned; pin it first`);
          this.checkLayout(input.pinned_layout as NasWebLayout, panes);
          bump(set({ pinned_layout: input.pinned_layout as NasWebLayout }));
          return answer();
        }
        if (input.layout !== undefined) {
          // As Nas: an arrangement alone changes no revision.
          this.checkLayout(input.layout as NasWebLayout, panes);
          this.tree = set({ layout: input.layout as NasWebLayout });
          return answer();
        }
        const folder = typeof input.folder_id === "string" ? (input.folder_id === "" ? null : input.folder_id) : folderIdOf(tab);
        bump(withPanesFollowing(this.placed(t, tab, folder, input), tab.id));
        return answer();
      }
      if (typeof input.workspace_id === "string" && input.workspace_id !== tab.workspace_id) {
        const workspace = input.workspace_id;
        owned(workspace);
        if (!t.workspaces.some((other) => other.id === workspace)) throw fail(404, "not_found", `workspace ${workspace} not found`);
        if (tab.kind !== "web") throw fail(400, "invalid_request", `a ${tab.kind} tab does not change workspace`);
        // As Nas: the tab leaves its folder unless one is given, and keeps its pin unless `pinned` says otherwise. A tab on a device keeps its id; a box tab is reopened under a new one, frozen.
        const id = tab.where === "local" ? tab.id : `t${this.next++}`;
        const { folder_id: _left, ...rest } = tab;
        const arrived: NasWebTab = { ...rest, id, workspace_id: workspace, ...(tab.where === "local" ? {} : { state: "frozen" as const }) };
        const folder = typeof input.folder_id === "string" && input.folder_id !== "" ? input.folder_id : null;
        bump(this.placed({ ...t, tabs: [...t.tabs.filter((x) => x.id !== tab.id), arrived] }, arrived, folder, input));
        const moved = this.tree.tabs.find((x) => x.id === id)!;
        return tab.where === "local" ? { tab: moved, reopened: false } : { tab: moved, reopened: true, previous_id: tab.id };
      }
      if ("cwd" in input) {
        // As Nas: a shell running something is never typed into.
        if (tab.kind !== "terminal") throw fail(400, "invalid_request", "only a terminal tab has a directory");
        if (tab.terminal?.busy === true) throw fail(409, "terminal_busy", "the shell is running a command");
        this.tree = { ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? { ...x, terminal: { alive: true, busy: false, ...x.terminal, cwd: String(input.cwd) } } : x)) };
        return { tab: this.tree.tabs.find((x) => x.id === tab.id), reopened: false };
      }
      if (input.home === true) {
        // As Nas: a file tab goes back to its home in the view the home keeps, and the rest of its view state is dropped.
        if (tab.kind !== "file" || !tab.pinned) throw fail(409, "tab_not_pinned", `tab ${tab.id} is not pinned; pin it first`);
        const { view_state: _left, ...rest } = tab;
        const back: NasWebTab = { ...rest, path: tab.pinned_path, ...(tab.pinned_view === "view" ? { view_state: { mode: "view" as const } } : {}) };
        this.tree = { ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? back : x)) };
        return { tab: back, reopened: false };
      }
      if ("title" in input) throw fail(400, "invalid_request", "unknown field title");
      if ("favorite" in input || "favorite_after" in input) throw fail(400, "invalid_request", "unknown field favorite");
      const folder = typeof input.folder_id === "string" ? (input.folder_id === "" ? null : input.folder_id) : folderIdOf(tab);
      if (input.view_state !== undefined || input.path !== undefined) {
        checkFileTab(input);
        bump({ ...t, tabs: t.tabs.map((x) => (x.id === tab.id ? ({ ...x, ...input } as NasWebTab) : x)) });
        return { tab: this.tree.tabs.find((x) => x.id === tab.id), reopened: false };
      }
      bump(this.placed(t, tab, folder, input));
      return { tab: this.tree.tabs.find((x) => x.id === tab.id), reopened: false };
    }
    throw new Error(`fixtures: no route for nas ${route}`);
  }
}
