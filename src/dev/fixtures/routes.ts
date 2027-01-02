import { ApiError } from "../../shared/api/errors";
import type { NasTask } from "../../shared/api/nas";
import type { NasFindRequest } from "../../types/nas";
import { applyCommand } from "../../features/ghar/model";
import type { GharCommand, GharCommissionJob, GharDevice, GharTag } from "../../types/ghar";
import type { AgentPresence, AgentRunning, AgentTask, PostMessageResponse, ReminderList, StopResult, ThreadReadMark } from "../../types/hath";
import type { QueryRequest } from "../../types/yaad";
import type { AttendedRequest, RsvpRequest, PlansRequest, TaskDoneRequest, TasksRequest } from "../../types/planner";
import type { Scenario } from "../scenario";
import * as chaavi from "./chaavi";
import type { ChaaviFolder } from "../../types/chaavi";
import { COMMAND_PLACES, FixtureFiles } from "./files";
import { FixtureGit, GIT_ROOT } from "./git";
import * as ghar from "./ghar";
import * as hath from "./hath";
import * as nas from "./nas";
import { webTree } from "./web";
import { FixtureWeb } from "./webTree";
import { nasTasks } from "./tasks";
import { plans, setAttended, setRsvp, setTaskDone, tasks } from "./planner";
import * as work from "./work";
import * as yaad from "./yaad";
import { ago } from "./time";

/** Entries Nas returns from `GET /logs` when the request names no limit. */
const DEFAULT_LOG_LIMIT = 200;

/** Units (a message or an entry each) Hath pages `GET /agents/:id/thread` by when the request names no limit. */
const DEFAULT_THREAD_LIMIT = 100;

/** The most units a thread page holds in the fixtures: `?threadUnits=<n>` on the dev URL makes pages small, so "View more" can be looked at without a box. */
function threadUnitsCap(): number {
  const asked = Number(new URLSearchParams(window.location.search).get("threadUnits"));
  return Number.isInteger(asked) && asked > 0 ? asked : 500;
}

/** A service host in the mesh, as the fixture routes name it. */
export type Host = "hath" | "nas" | "yaad" | "ghar" | "chaavi";

/** What a route needs of a request. */
export type FixtureRequest = {
  host: Host;
  method: string;
  /** Path and query, as the client sent them. */
  path: string;
  body: unknown;
  /** The multipart body of an upload. */
  form?: FormData;
  /** What the caller reads the response as; a file's bytes answer as text or as a blob. */
  responseType?: "json" | "text" | "blob";
};

/**
 * The answers every dadi service gives in fixture mode: typed data from the fixtures
 * modules, with the few writes a page makes applied to a copy so a toggle sticks until
 * the page is reloaded. A request no route knows throws, so a missing fixture is loud.
 */
export class Fixtures {
  private readonly devices: GharDevice[];
  private readonly tasks: NasTask[];
  private readonly web: FixtureWeb;
  private readonly files: FixtureFiles;
  private readonly git: FixtureGit;
  /** Folders the `find-indexing` box says it has read so far; it grows with each ask. */
  private indexRead = 0;
  private readonly reminders = new Map<string, ReminderList>();
  /** Agents Ankur stopped since the page loaded: their loop ends and they read idle. */
  private readonly stopped = new Set<string>();
  /** Each `POST /tasks/:kind/:id/resume` the page made, in order, with the note it carried, so a flow can check the hand-back summary. */

  constructor(private readonly scenario: Scenario) {
    this.devices = ghar.devices(scenario);
    this.tasks = nasTasks(scenario);
    this.web = new FixtureWeb(webTree(scenario));
    this.files = scenario.startsWith("web-command") || scenario === "web-composed" ? new FixtureFiles(COMMAND_PLACES) : new FixtureFiles();
    this.git = new FixtureGit((path) => this.files.raw(path, "text") as string);
  }

  /** The body of the response to `request`. */
  respond({ host, method, path, body, form, responseType }: FixtureRequest): unknown {
    const url = new URL(path, "http://fixtures.invalid");
    const route = `${method} ${url.pathname}`;
    switch (host) {
      case "hath":
        return this.hath(route, url, body);
      case "nas":
        return this.nas(route, url, body, form, responseType);
      case "yaad":
        return this.yaad(route, body);
      case "ghar":
        return this.ghar(route, body);
      case "chaavi":
        return this.chaavi(route, body);
    }
  }

  private hath(route: string, url: URL, body: unknown): unknown {
    const s = this.scenario;
    const agent = /^\w+ \/agents\/([^/]+)(\/\w+)?$/.exec(route);
    if (route === "GET /health") return hath.health();
    if (route === "GET /agents") return { agents: hath.agents(s).map((a) => this.stoppedAgent(a)) };
    if (route === "GET /threads") return { threads: hath.threads(s) };
    if (route === "POST /devices/presence") {
      return { ...(body as { node_name: string; platform: string; app_version: string }), at: ago(0) };
    }
    if (route === "GET /router") return { routing: false };
    if (route === "POST /router") return { messages: [] };
    if (route === "POST /messages") {
      const sent = body as { to_agent_id: string; content: string };
      const response: PostMessageResponse = { to_agent_id: sent.to_agent_id, content: sent.content, seq: 2000, created_at: ago(0) };
      return response;
    }
    const log = /^GET \/agents\/([^/]+)\/logs\/([^/]+)$/.exec(route);
    if (log) return work.logRow(s, log[1]!, log[2]!);
    const halt = /^POST \/agents\/([^/]+)\/sessions\/([^/]+)\/halt$/.exec(route);
    if (halt) return this.haltSession(halt[1]!, decodeURIComponent(halt[2]!));
    const cancel = /^DELETE \/reminders\/([^/]+)$/.exec(route);
    if (cancel) {
      return this.cancel(cancel[1]!);
    }
    if (agent) {
      const [, id, sub] = agent;
      if (route.startsWith("GET") && sub === undefined) return this.stoppedAgent(hath.agentDetail(s, id!));
      if (route.startsWith("GET") && sub === "/messages") return { messages: hath.messages(s, id!) };
      if (route.startsWith("GET") && sub === "/thread") {
        return work.threadPage(s, id!, Math.min(Number(url.searchParams.get("limit") ?? DEFAULT_THREAD_LIMIT), threadUnitsCap()), url.searchParams.get("before"), this.stopped.has(id!));
      }
      if (route.startsWith("GET") && sub === "/reminders") return structuredClone(this.remindersOf(id!));
      if (route.startsWith("POST") && sub === "/stop") return this.stop(id!);
      if (route.startsWith("POST") && sub === "/read") {
        const mark: ThreadReadMark = { agent_id: id!, read_seq: (body as { seq: number }).seq, unread: 0 };
        return mark;
      }
    }
    throw new Error(`fixtures: no route for hath ${route}${url.search}`);
  }

  /** Hath `POST /agents/:id/sessions/:task_id/halt`: Nas stops the task and Hath answers with the agent's row of it. */
  private haltSession(agentId: string, taskId: string): { task: AgentTask } {
    this.settleTask((task) => task.task === taskId, "stopped");
    const row = hath.agentDetail(this.scenario, agentId).sessions.tasks.find((task) => task.id === taskId);
    if (row === undefined) {
      throw new Error(`fixtures: task_not_found ${taskId}`);
    }
    return { task: { ...row, status: "stopped" } };
  }

  /** The reminders of `agentId` a page may have cancelled since it loaded. */
  private remindersOf(agentId: string): ReminderList {
    const held = this.reminders.get(agentId) ?? hath.reminders(agentId);
    this.reminders.set(agentId, held);
    return held;
  }

  private cancel(id: string): { cancelled: true; reminder_id: string } {
    for (const agentId of ["finance-specialist", "career-manager", "project-manager"]) {
      const held = this.remindersOf(agentId).reminders;
      const index = held.findIndex((item) => item.id === id);
      if (index >= 0) {
        held.splice(index, 1);
        return { cancelled: true, reminder_id: id };
      }
    }
    throw new Error(`fixtures: no reminder ${id}`);
  }

  /** An agent as it reads after Ankur stopped it: its loop ended, so it is idle. */
  private stoppedAgent<T extends { id: string; running: AgentRunning; presence: AgentPresence }>(agent: T): T {
    if (!this.stopped.has(agent.id)) {
      return agent;
    }
    return { ...agent, running: { working: false, waiting_on: [] }, presence: { ...agent.presence, state: "idle", activity: null, waiting_on: [], since: null } };
  }

  /** The status every `/fs/*` request fails with while a flow holds the files down; null is working. */
  private filesFailing: number | null = null;

  /** Makes every file request fail with `status`, or work again with null. */
  failFiles(status: number | null): void {
    this.filesFailing = status;
  }

  /** Changes a file the way a helper's write does, for a flow that watches the tab follow it; returns the `fs_changed` event Nas would publish. */
  writeAs(path: string, content: string, by: string): unknown {
    this.files.write(path, content, undefined);
    return { type: "fs_changed", path, mtime: Date.now() * 1_000_000, by, at: new Date().toISOString() };
  }

  /** Ends an agent's work as Ankur's stop does, for a flow that watches the pill land. */
  endWork(agentId: string): void {
    this.stop(agentId);
  }

  private stop(agentId: string): StopResult {
    this.stopped.add(agentId);
    const failed = agentId === "networking-specialist" ? [{ task: "task/browser/9c41e2", error: "the browser did not answer" }] : [];
    return { stopped_tasks: [], halt_failed: failed };
  }

  private nas(route: string, url: URL, body: unknown, form: FormData | undefined, responseType: FixtureRequest["responseType"]): unknown {
    const s = this.scenario;
    if (route === "GET /health") return { status: "ok" };
    if (this.filesFailing !== null && /^(GET|POST) \/fs\//.test(route)) {
      throw new ApiError(`HTTP ${this.filesFailing}: {"error":{"type":"internal_error","message":"the disk did not answer"}}`, "http://nas.dadi", "7be0c2d4-1f9a-4a68-b5c3-2a84e0d91c57", this.filesFailing);
    }
    if (route === "GET /git/status") return gitStatusOf(url.searchParams.get("path")!, this.git);
    if (route === "GET /git/hunks") return { path: url.searchParams.get("path"), hunks: this.git.hunks(url.searchParams.get("path")!) };
    if (route === "GET /git/diff") return { path: url.searchParams.get("path"), against: "head", diff: "" };
    if (route === "GET /git/show") {
      const content = this.git.show(url.searchParams.get("path")!);
      return { path: url.searchParams.get("path"), rev: "HEAD", content, size: content.length };
    }
    if (route === "GET /git/branches") return this.git.branches();
    if (route === "POST /git/switch") {
      const to = body as { branch: string; remote?: boolean };
      return this.git.switch(to.branch, to.remote === true);
    }
    if (route === "GET /git/staging") return this.git.staging(url.searchParams.get("path")!);
    if (route === "POST /git/stage") {
      const stage = body as { path: string; rev: string; patch: string; reverse?: boolean };
      return this.git.stage(stage.path, stage.rev, stage.patch, stage.reverse === true);
    }
    if (route === "GET /code/languages") {
      return { languages: CODE_LANGUAGES, servers: [{ language: "typescript", root: GIT_ROOT, state: "ready" }] };
    }
    if (route === "POST /code/hover" || route === "POST /code/definition") {
      const { path, line, character } = body as { path: string; line: number; character: number };
      const text = (this.files.raw(path, "text") as string).split("\n")[line] ?? "";
      let from = character;
      let to = character;
      while (from > 0 && /\w/.test(text[from - 1]!)) from -= 1;
      while (to < text.length && /\w/.test(text[to]!)) to += 1;
      const known = CODE_HOVERS[text.slice(from, to)];
      const place = known?.definition;
      // As the box does: a definition is named unless the place asked about is the definition itself.
      const target = place === undefined ? undefined : { path: place.file === null ? path : path.replace(/[^/]+$/, place.file), range: { start: { line: place.line, character: place.character }, end: { line: place.line, character: place.character + (to - from) } } };
      const definition = target !== undefined && (target.path !== path || target.range.start.line !== line) ? target : undefined;
      if (route === "POST /code/definition") {
        return { language: "typescript", targets: definition === undefined ? [] : [definition], outside: 0 };
      }
      return known === undefined ? { language: "typescript", contents: "" } : { language: "typescript", contents: known.contents, range: { start: { line, character: from }, end: { line, character: to } }, ...(definition === undefined ? {} : { definition }) };
    }
    if (route === "GET /fs/list") return this.files.list(url.searchParams.get("path")!);
    if (route === "GET /fs/stat") return this.files.stat(url.searchParams.get("path")!);
    if (route === "GET /fs/raw") return this.files.raw(url.searchParams.get("path")!, responseType === "text" ? "text" : "blob");
    if (route === "POST /fs/write") {
      const write = body as { path: string; content: string; if_match?: string };
      return this.files.write(write.path, write.content, write.if_match);
    }
    if (route === "GET /fs/folders") return { epoch: "fixture", rev: 1, indexing: false, folders: this.files.folders() };
    if (route === "POST /fs/find") {
      if (s === "find-slow" || (s === "web-command-far" && (body as NasFindRequest).query !== "")) return new Promise(() => undefined);
      if (s === "find-indexing") {
        this.indexRead = Math.min(this.indexRead + 60, 420);
        return { ...this.files.find(body as NasFindRequest), indexing: true, indexing_read: this.indexRead, indexing_found: 480 };
      }
      return { ...this.files.find(body as NasFindRequest), indexing: false };
    }
    if (route === "POST /fs/grep") {
      const grep = body as { pattern: string; cwd: string; limit: number };
      return this.files.grep(grep.cwd, grep.pattern, grep.limit);
    }
    if (route === "POST /fs/upload") return this.files.upload(form!);
    if (route === "POST /fs/mkdir") return this.files.mkdir((body as { path: string }).path);
    if (route === "POST /fs/move") return this.files.move((body as { from: string; to: string }).from, (body as { from: string; to: string }).to);
    if (route === "POST /fs/trash") return this.files.trash((body as { path: string }).path);
    const interrupt = /^POST \/tasks\/browser\/([^/]+)\/interrupt$/.exec(route);
    if (interrupt) {
      this.web.interrupt(`task/browser/${interrupt[1]}`);
      const run = this.tasks.find((task) => task.kind === "browser" && task.id === interrupt[1]);
      if (run !== undefined) run.status = "finished";
      return { task: `task/browser/${interrupt[1]}`, status: "finished" };
    }
    if (url.pathname.startsWith("/web/")) return this.web.respond(route, body, s);
    if (route === "GET /status") return nas.status(s);
    if (route === "GET /tasks") return this.tasks.map((task) => ({ ...task }));
    if (route === "GET /logs/services") return { services: nas.logServices() };
    if (route === "GET /logs") return { entries: this.filterLogs(url) };
    if (route === "GET /clients") return nas.clients(this.scenario);
    if (route === "GET /headscale/publish") return nas.headscalePublish();
    throw new Error(`fixtures: no route for nas ${route}${url.search}`);
  }

  /** Puts the task `match` finds in `status`, as Nas does when Ankur drives, hands back or stops it, and answers with it. */
  private settleTask(match: (task: NasTask) => boolean, status: NasTask["status"]): NasTask {
    const task = this.tasks.find(match);
    if (task === undefined) {
      throw new Error("fixtures: no task to settle");
    }
    task.status = status;
    return { ...task };
  }

  private filterLogs(url: URL) {
    const services = url.searchParams.get("services");
    const level = url.searchParams.get("level");
    const q = url.searchParams.get("q");
    const limit = Number(url.searchParams.get("limit") ?? DEFAULT_LOG_LIMIT);
    return nas
      .logEntries(this.scenario)
      .filter((e) => (services === null || services.split(",").includes(e.service)) && (level === null || e.level === level) && (q === null || e.raw?.includes(q)))
      .slice(0, limit);
  }

  private yaad(route: string, body: unknown): unknown {
    const s = this.scenario;
    if (route === "POST /graph") return yaad.graph(s);
    if (route === "GET /counts") return yaad.kindCounts(s);
    if (route === "POST /query") return yaad.query(s, body as QueryRequest);
    if (route === "POST /planner/plans") return plans(s, body as PlansRequest);
    if (route === "POST /planner/tasks") return tasks(s, body as TasksRequest);
    if (route === "PUT /planner/tasks/done") return setTaskDone(body as TaskDoneRequest);
    if (route === "PUT /planner/plans/attended") return setAttended(body as AttendedRequest);
    if (route === "PUT /planner/plans/rsvp") return setRsvp(body as RsvpRequest);
    const node = /^GET \/nodes\/([^/]+)$/.exec(route);
    if (node) return yaad.node(s, node[1]!);
    throw new Error(`fixtures: no route for yaad ${route}`);
  }

  private ghar(route: string, body: unknown): unknown {
    if (route === "GET /health") return { status: "ok" };
    if (route === "GET /devices") return { devices: structuredClone(this.devices) };
    if (route === "GET /events") return { events: [] };
    if (route === "POST /tags") {
      const { name, device_ids } = body as { name: string; device_ids: string[] };
      const created = this.tagNamed(name);
      for (const device of this.devices.filter((d) => device_ids.includes(d.id))) {
        device.tags.push(created);
      }
      return created;
    }
    const tag = /^(PATCH|DELETE) \/tags\/([^/]+)$/.exec(route);
    if (tag) {
      for (const device of this.devices) {
        device.tags = tag[1] === "DELETE" ? device.tags.filter((t) => t.id !== tag[2]) : device.tags.map((t) => (t.id === tag[2] ? { ...t, name: (body as { name: string }).name } : t));
      }
      return tag[1] === "DELETE" ? undefined : this.tagNamed((body as { name: string }).name);
    }
    const members = /^POST \/tags\/([^/]+)\/devices$/.exec(route);
    if (members) {
      const named = this.tagById(members[1]!);
      for (const device of this.devices.filter((d) => (body as { device_ids: string[] }).device_ids.includes(d.id))) {
        if (!device.tags.some((t) => t.id === named.id)) device.tags.push(named);
      }
      return undefined;
    }
    const member = /^DELETE \/tags\/([^/]+)\/devices\/([^/]+)$/.exec(route);
    if (member) {
      const device = this.devices.find((d) => d.id === member[2]);
      if (!device) throw new Error(`fixtures: no ghar device ${member[2]}`);
      device.tags = device.tags.filter((t) => t.id !== member[1]);
      return undefined;
    }
    const patch = /^PATCH \/devices\/([^/]+)$/.exec(route);
    if (patch) return this.patchDevice(patch[1]!, body as { name?: string; tags?: string[] });
    const command = /^POST \/devices\/([^/]+)\/command$/.exec(route);
    if (command) {
      const index = this.devices.findIndex((d) => d.id === command[1]);
      if (index < 0) throw new Error(`fixtures: no ghar device ${command[1]}`);
      this.devices[index] = applyCommand(this.devices[index]!, body as GharCommand);
      return undefined;
    }
    if (/^POST \/devices\/[^/]+\/identify$/.test(route)) return undefined;
    if (route === "POST /commission") return { job_id: this.commissionJob((body as { code: string }).code) };
    const job = /^GET \/commission\/([^/]+)$/.exec(route);
    if (job) return this.commission(job[1]!);
    throw new Error(`fixtures: no route for ghar ${route}`);
  }

  private patchDevice(id: string, body: { name?: string; tags?: string[] }): GharDevice {
    const device = this.devices.find((d) => d.id === id);
    if (!device) {
      throw new Error(`fixtures: no ghar device ${id}`);
    }
    if (body.name !== undefined) device.name = body.name;
    if (body.tags !== undefined) device.tags = body.tags.map((name) => this.tagNamed(name));
    return device;
  }

  /** The tag a name stands for: the one a device already carries, or a new one. */
  private tagNamed(name: string): GharTag {
    const known = this.devices.flatMap((d) => d.tags).find((t) => t.name === name);
    return known ?? { id: `t-${name}`, name };
  }

  private tagById(id: string): GharTag {
    const known = this.devices.flatMap((d) => d.tags).find((t) => t.id === id);
    if (!known) throw new Error(`fixtures: no ghar tag ${id}`);
    return known;
  }

  /** The commission job a setup code starts: its first four digits choose how far it gets (0000 listening, 1111 pairing, 2222 paired, else failed). */
  private commissionJob(code: string): string {
    const stage = { "0000": "discovering", "1111": "commissioning", "2222": "succeeded" }[code.slice(0, 4)] ?? "failed";
    return `job-${stage}`;
  }

  private commission(jobId: string): GharCommissionJob {
    const base = { id: jobId, node_id: null, started_at: ago(0), finished_at: null };
    switch (jobId) {
      case "job-discovering":
        return { ...base, device_ids: null, status: "discovering", error: null };
      case "job-commissioning":
        return { ...base, device_ids: null, status: "commissioning", error: null };
      case "job-succeeded":
        return { ...base, device_ids: [this.devices[2]!.id], status: "succeeded", error: null, finished_at: ago(0) };
      default:
        return { ...base, device_ids: null, status: "failed", error: "Ghar found no device with that code.", finished_at: ago(0) };
    }
  }

  /** The vault's folders as this page has changed them: made, renamed and deleted, as Chaavi keeps them. */
  private vaultFolders: ChaaviFolder[] | null = null;

  private chaavi(route: string, body: unknown): unknown {
    const s = this.scenario;
    const folders = (this.vaultFolders ??= chaavi.folders(s));
    if (route === "GET /health") return chaavi.health();
    if (route === "GET /v1/items") return { items: chaavi.items(s) };
    if (route === "GET /v1/folders") return { folders };
    if (route === "POST /v1/folders") {
      const made = { id: `f0000000-0000-4000-8000-${String(100 + folders.length).padStart(12, "0")}`, name: (body as { name: string }).name };
      this.vaultFolders = [...folders, made];
      return made;
    }
    const folder = /^(PATCH|DELETE) \/v1\/folders\/([^/]+)$/.exec(route);
    if (folder !== null) {
      this.vaultFolders = folder[1] === "DELETE" ? folders.filter((one) => one.id !== folder[2]) : folders.map((one) => (one.id === folder[2] ? { ...one, name: (body as { name: string }).name } : one));
      return folder[1] === "DELETE" ? undefined : this.vaultFolders.find((one) => one.id === folder[2]);
    }
    if (/^POST \/v1\/items\/[^/]+\/used$/.test(route)) return { at: new Date().toISOString(), by: "thaali", how: "copy" };
    if (/^POST \/v1\/items\/[^/]+\/totp$/.test(route)) return chaavi.totp();
    throw new Error(`fixtures: no route for chaavi ${route}`);
  }
}


/** The fixture repository: the project folder, with a changed, a new and a deleted file. */
/** What the fixture's language server says of a few names of the fixture project, as the real ones say it: a fenced signature, then its documentation. */
const CODE_HOVERS: Record<string, { contents: string; definition?: { file: string | null; line: number; character: number } }> = {
  load: { contents: "```typescript\nfunction load(name: string): Session[]\n```\nReads the sessions of a schedule file, in week order.\n\n*@param* `name` — the file, relative to the project's `data` folder", definition: { file: "schedule.ts", line: 7, character: 16 } },
  Card: { contents: "```typescript\n(alias) function Card({ session }: { session: Session }): JSX.Element\nimport Card\n```\nOne session of the schedule as a card." },
  sessions: { contents: "```typescript\nconst sessions: Session[]\n```", definition: { file: null, line: 4, character: 8 } },
  App: { contents: "```typescript\nfunction App(): JSX.Element\n```" },
};

/** The languages the fixture box has a server for: enough of the real list to show a file with one and a file without. */
const CODE_LANGUAGES = [
  { id: "typescript", name: "TypeScript", extensions: [".ts", ".mts", ".cts", ".tsx", ".js", ".mjs", ".cjs", ".jsx"], filenames: [] },
  { id: "python", name: "Python", extensions: [".py", ".pyi"], filenames: [] },
  { id: "go", name: "Go", extensions: [".go"], filenames: [] },
  { id: "dockerfile", name: "Dockerfile", extensions: [".dockerfile"], filenames: ["Dockerfile", "Containerfile"] },
];

function gitStatusOf(path: string, git: FixtureGit): unknown {
  if (path !== GIT_ROOT && !path.startsWith(`${GIT_ROOT}/`)) {
    return { repo: null };
  }
  const app = git.sides();
  const branch = git.current();
  return {
    root: GIT_ROOT,
    branch,
    head: "3f2a9c1d4e5b6a7988c0d1e2f3a4b5c6d7e8f901",
    upstream: `origin/${branch}`,
    ahead: 1,
    behind: 0,
    detached: false,
    state: "none",
    truncated: false,
    files: [
      ...(app.index === "." && app.worktree === "." ? [] : [{ path: "src/App.tsx", ...app }]),
      { path: "src/components/Card.tsx", index: "A", worktree: "." },
      { path: "src/legacy.ts", index: ".", worktree: "D" },
    ],
  };
}
