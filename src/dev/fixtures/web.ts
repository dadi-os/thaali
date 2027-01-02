import type { NasWebLayout, NasWebTab, NasWebTabState, NasWebTree, NasWebWorkspace } from "../../types/nas";
import type { Scenario } from "../scenario";
import { ago, DAY, HOUR, MIN } from "./time";

const TIME_LEFT_MS = 36 * HOUR;

/** The host of a fixture tab's address, as Nas's `domain` has it; absent for a blank page. */
function domainOf(url: string): string | undefined {
  try {
    return new URL(url).host || undefined;
  } catch {
    return undefined;
  }
}

/** A fixture tab: live, signed in nowhere, with 36 hours less two to live unless pinned. */
export function fixtureTab(id: string, workspace: string, order: number, pinned: boolean, title: string, url: string, extra: Partial<NasWebTab> = {}): NasWebTab {
  return {
    id,
    workspace_id: workspace,
    kind: "web",
    pinned,
    where: "box",
    order,
    url,
    title,
    state: "live" as NasWebTabState,
    loading: false,
    snapshot_version: 0,
    can_back: false,
    can_forward: false,
    created_by: "user",
    ...(domainOf(url) === undefined ? {} : { domain: domainOf(url) }),
    ...(pinned ? {} : { expires_at: ago(-(TIME_LEFT_MS - 2 * HOUR)) }),
    created_at: ago(3 * DAY),
    last_used_at: ago(2 * HOUR),
    ...extra,
  };
}

/** A fixture workspace of the user's, as Nas sends it: an id, a name, an order and when it was made. */
export const fixtureWorkspace = (id: string, name: string, order: number): NasWebWorkspace => ({ id, name, order, created_at: ago(5 * DAY) });
/** The fields of an agent's tab: it was last used `usedMin` minutes ago and so closes an hour after that, never while a helper works in it (`driving` carries the run). */
export function agentTab(usedMin: number, agent: string, driving?: { task: string; instruction: string; sinceMin?: number }): Partial<NasWebTab> {
  return {
    created_by: `agent:${agent}`,
    last_used_at: ago(usedMin * MIN),
    expires_at: ago(-(60 - usedMin) * MIN),
    ...(driving === undefined ? {} : { driving: { task: driving.task, since: ago((driving.sinceMin ?? 1) * MIN), instruction: driving.instruction } }),
  };
}

/** A fixture agent workspace: system-owned, named for its agent as Nas names it, shown only while `live`. */
export const fixtureAgentWorkspace = (id: string, agent: string, order: number, live: boolean): NasWebWorkspace => ({ id, name: agent, order, owner: { kind: "agent", agent_id: agent }, live, created_at: ago(3 * DAY) });
/** A fixture tab as the scenarios draw them: with the icon Nas serves for it, unless the test says otherwise. */
const tab = (id: string, workspace: string, order: number, pinned: boolean, title: string, url: string, extra: Partial<NasWebTab> = {}): NasWebTab =>
  fixtureTab(id, workspace, order, pinned, title, url, { favicon_url: `/web/tabs/${id}/favicon?v=1`, ...extra });
const workspace = fixtureWorkspace;

function standard(): NasWebTree {
  return {
    rev: 12,
    folders: [],
    workspaces: [
      workspace("w-bio", "School", 0),
      workspace("w-lit", "Literature", 1),
      workspace("w-personal", "Home", 2),
      workspace("w-applications", "Applications", 3),
      workspace("w-scratch", "Scratch", 4),
      fixtureAgentWorkspace("w-appmgr", "application-manager", 0, true),
      fixtureAgentWorkspace("w-finance", "finance-specialist", 1, true),
      fixtureAgentWorkspace("w-research", "research-specialist", 2, false),
    ],
    tabs: [
      tab("t1", "w-bio", 0, true, "Canvas · Biology 201", "https://canvas.example.edu/courses/201"),
      tab("t2", "w-bio", 1, true, "Gradebook", "https://canvas.example.edu/courses/201/grades"),
      tab("t12", "w-bio", 2, true, "Syllabus", "https://canvas.example.edu/courses/201/syllabus"),
      tab("t3", "w-bio", 0, false, "Cell respiration, a worked example", "https://khanacademy.example/bio/respiration"),
      tab("t4", "w-bio", 1, false, "Lab 4 handout (PDF)", "https://canvas.example.edu/files/lab4.pdf", { expires_at: ago(-(40 * MIN)) }),
      tab("t5", "w-bio", 2, false, "Mitochondria - Wikipedia", "https://en.wikipedia.org/wiki/Mitochondrion", { state: "frozen", snapshot_version: 3 }),
      tab("t6", "w-lit", 0, false, "The Waves, chapter 3", "https://archive.example/virginia-woolf/the-waves"),
      tab("t7", "w-personal", 0, true, "Inbox", "https://mail.example.com/u/0"),
      tab("t11", "w-personal", 1, true, "Calendar", "https://calendar.example.com/week"),
      tab("t8", "w-appmgr", 0, false, "Careers at Northwind", "https://careers.northwind.example/jobs/4821", agentTab(1, "application-manager", { task: "task/browser/4b7c10", instruction: "Fill in the work history and education sections from the resume, then stop before the final submit and tell me which fields the form asked for." })),
      fixtureTab("t10", "w-scratch", 0, false, "Reading list", "https://reading.example/list", { state: "frozen" }),
      tab("t9", "w-finance", 0, false, "Statements", "https://chase.example.com/accounts/statements", agentTab(0, "finance-specialist", { task: "task/browser/3f2a91", instruction: "Read only. Chase checking and Sapphire card: October statement, then the two pending charges and their merchants." })),
      tab("t13", "w-finance", 1, false, "Account activity", "https://chase.example.com/accounts/activity", { ...agentTab(23, "finance-specialist"), opened_by: "t9" }),
    ],
  };
}

/**
 * The School workspace with a terminal of each state (live, running a command, long output, reconnecting, gone, ended, refused, on an old box), and three agent workspaces: one holding a browser helper's page and a
 * terminal helper's shell together, and two more shells with the helper working (a second one, to interrupt) and asking. Terminal tab ids name what the mock socket does (`dev/mockPty.ts`).
 */
function terminals(): NasWebTree {
  const base = folders();
  const here = "w-bio";
  const shell = (id: string, workspace: string, order: number, title: string, extra: Partial<NasWebTab> & { terminal: NonNullable<NasWebTab["terminal"]> }): NasWebTab => ({ ...fixtureTab(id, workspace, order, false, title, "", { where: "box", ...extra }), kind: "terminal", terminal_id: `${id}-tmux`, expires_at: undefined });
  const cwd = "/var/home/ankur/projects/thaali";
  const helper = (id: string, workspace: string, agent: string, title: string, state: NonNullable<NonNullable<NasWebTab["terminal"]>["helper"]>, order = 1) =>
    shell(id, workspace, order, title, { ...agentTab(2, agent, state === "working" ? { task: `task/terminal/${id.slice(2)}`, instruction: title } : undefined), terminal: { alive: true, busy: state === "working", cwd, helper: state } });
  return {
    ...base,
    rev: 50,
    workspaces: [...base.workspaces.filter((w) => w.id !== "w-appmgr"), fixtureAgentWorkspace("w-appmgr", "application-manager", 3, true), fixtureAgentWorkspace("w-coding", "coding-manager", 4, true), fixtureAgentWorkspace("w-research", "research-specialist", 5, true)],
    tabs: [
      ...base.tabs.filter((t) => t.id !== "c3" && t.workspace_id !== "w-appmgr"),
      shell("pt-live", here, 20, "thaali", { terminal: { alive: true, busy: false, cwd } }),
      shell("pt-busy", here, 21, "build", { terminal: { alive: true, busy: true, command: "npm run build", cwd } }),
      shell("pt-long", here, 22, "logs", { terminal: { alive: true, busy: true, command: "journalctl -f", cwd: "/var/home/ankur" } }),
      shell("pt-reconnect", here, 23, "flaky link", { terminal: { alive: true, busy: false, cwd: "/var/home/ankur/flaky-link" } }),
      shell("pt-gone", here, 24, "old shell", { state: "gone", terminal: { alive: false, busy: false } }),
      shell("pt-ended", here, 25, "short-lived", { terminal: { alive: true, busy: false, cwd: "/var/home/ankur/short-lived" } }),
      shell("pt-failed", here, 26, "refused", { terminal: { alive: true, busy: false, cwd: "/var/home/ankur/refused" } }),
      shell("pt-unsupported", here, 27, "old box", { terminal: { alive: true, busy: false } }),
      tab("t8", "w-appmgr", 0, false, "Careers at Northwind", "https://careers.northwind.example/jobs/4821", agentTab(1, "application-manager", { task: "task/browser/4b7c10", instruction: "Fill in the work history and education sections." })),
      helper("t-c5728f", "w-appmgr", "application-manager", "Run the migration and check the row counts", "working"),
      helper("t-d1000001", "w-coding", "coding-manager", "Build the thaali release and read the failures", "working", 0),
      helper("t-e1000002", "w-research", "research-specialist", "Collect the benchmark logs into one folder", "asking", 0),
      helper("t-f1000003", "w-research", "research-specialist", "Tidy the Inbox", "idle", 1),
    ],
  };
}

/** The command bar's workspace: two pages, a file, a shell running something and one idle at its prompt, over the invented home of `COMMAND_PLACES`. */
function command(): NasWebTree {
  const here = "w-desk";
  const home = "/var/home/ankur";
  const shell = (id: string, order: number, cwd: string, command?: string): NasWebTab => ({ ...fixtureTab(id, here, order, false, "", "", { where: "box" }), kind: "terminal", terminal_id: `${id}-tmux`, expires_at: undefined, terminal: { alive: true, busy: command !== undefined, cwd, ...(command === undefined ? {} : { command }) } });
  return {
    rev: 3,
    folders: [],
    workspaces: [workspace(here, "Desk", 0)],
    tabs: [
      fixtureTab("k1", here, 0, false, "Install · Fernway docs", "https://docs.fernway.example/guide/install", { can_back: true }),
      fixtureTab("k2", here, 1, false, "Inbox · Harborpost", "https://mail.harborpost.example/inbox"),
      { ...fixtureTab("k3", here, 2, false, "App.tsx", "", { state: "frozen", where: "box" }), kind: "file", path: `file://${home}/Projects/lumen/src/App.tsx` },
      shell("k4", 3, `${home}/Projects/lumen`, "npm run dev"),
      shell("k5", 4, `${home}/Projects/tidepool`),
    ],
  };
}

/**
 * The Desk of the command bar's scenarios with composed tabs in it: a pinned one of three panes (a page, a file and a shell) that is away from its pinned arrangement, a temporary one of two pages, a full one
 * of four, and the ordinary tabs a drag or `:split` puts beside them.
 */
function composed(): NasWebTree {
  const base = command();
  const here = "w-desk";
  const home = "/var/home/ankur";
  const pane = (tab: NasWebTab, within: string, order: number, pinned: boolean): NasWebTab => {
    const { expires_at: _expires, ...rest } = tab;
    return { ...rest, composed_in: within, order, pinned, ...(pinned ? (tab.kind === "file" ? { pinned_path: tab.path, pinned_view: "edit" as const } : tab.kind === "terminal" ? { pinned_cwd: tab.terminal?.cwd } : { pinned_url: tab.url }) : {}) };
  };
  const whole = (id: string, order: number, pinned: boolean, name: string, layout: NasWebLayout, pinnedLayout?: NasWebLayout): NasWebTab => ({
    ...fixtureTab(id, here, order, pinned, "", "", { where: "box", state: "frozen" }),
    kind: "composed",
    name,
    layout,
    ...(pinned ? { pinned_layout: pinnedLayout ?? layout } : {}),
    ...(pinned ? { expires_at: undefined } : {}),
  });
  const page = (id: string, title: string, url: string) => fixtureTab(id, here, 0, false, title, url, { where: "local", state: "live" });
  const file = (id: string, path: string, title: string): NasWebTab => ({ ...fixtureTab(id, here, 0, false, title, "", { state: "frozen", where: "box" }), kind: "file", path: `file://${home}/${path}` });
  const shell = (id: string, cwd: string, command?: string): NasWebTab => ({ ...fixtureTab(id, here, 0, false, "", "", { where: "box" }), kind: "terminal", terminal_id: `${id}-tmux`, expires_at: undefined, terminal: { alive: true, busy: command !== undefined, cwd, ...(command === undefined ? {} : { command }) } });
  const three: NasWebLayout = { split: "row", sizes: [0.56, 0.44], children: [{ pane: "cp1" }, { split: "column", sizes: [0.5, 0.5], children: [{ pane: "cp2" }, { pane: "cp3" }] }] };
  return {
    ...base,
    rev: 5,
    tabs: [
      whole("cw1", 0, true, "Lumen", three, { split: "row", sizes: [0.5, 0.5], children: [{ pane: "cp1" }, { split: "column", sizes: [0.5, 0.5], children: [{ pane: "cp2" }, { pane: "cp3" }] }] }),
      pane(page("cp1", "Install · Fernway docs", "https://docs.fernway.example/guide/install"), "cw1", 0, true),
      pane(file("cp2", "Projects/lumen/src/App.tsx", "App.tsx"), "cw1", 1, true),
      pane(shell("cp3", `${home}/Projects/lumen`, "npm run dev"), "cw1", 2, true),
      ...base.tabs.map((tab) => (tab.kind === "web" ? { ...tab, where: "local" as const } : tab)),
      whole("cw2", 5, false, "Composed Tab", { split: "row", sizes: [0.5, 0.5], children: [{ pane: "cq1" }, { pane: "cq2" }] }),
      pane(page("cq1", "Tide tables · Harbor", "https://tides.harbor.example/today"), "cw2", 0, false),
      pane(page("cq2", "Inbox · Harborpost", "https://mail.harborpost.example/inbox"), "cw2", 1, false),
      whole("cw3", 6, false, "Four", { split: "row", sizes: [0.5, 0.5], children: [{ split: "column", sizes: [0.5, 0.5], children: [{ pane: "cr1" }, { pane: "cr2" }] }, { split: "column", sizes: [0.5, 0.5], children: [{ pane: "cr3" }, { pane: "cr4" }] }] }),
      pane(page("cr1", "Fernway docs", "https://docs.fernway.example/"), "cw3", 0, false),
      pane(shell("cr2", `${home}/Projects/tidepool`), "cw3", 1, false),
      pane(file("cr3", "Projects/lumen/README.md", "README.md"), "cw3", 2, false),
      pane(page("cr4", "Harborpost", "https://harborpost.example/"), "cw3", 3, false),
    ],
  };
}

/** The School workspace with a file tab of each kind of surface, a folder tab and one whose file is gone, at the workspace root. */
function files(): NasWebTree {
  const base = folders();
  const here = "w-bio";
  const file = (id: string, order: number, path: string, title: string): NasWebTab => ({ ...fixtureTab(id, here, order, false, title, "", { state: "frozen", where: "box" }), kind: "file", path });
  const home = "file:///var/home/ankur";
  return {
    ...base,
    tabs: [
      ...base.tabs,
      file("f1", 10, `${home}/projects/thaali/src/schedule.ts`, "schedule.ts"),
      file("f2", 11, `${home}/projects/dadi-notes.md`, "dadi-notes.md"),
      file("f3", 12, `${home}/Inbox/2026-11/receipt.png`, "receipt.png"),
      file("f4", 13, `${home}/Inbox/2026-11/notes.json`, "notes.json"),
      file("f5", 14, `${home}/projects/data/grades.csv`, "grades.csv"),
      file("f6", 15, `${home}/projects/data/capture.bin`, "capture.bin"),
      file("f7", 16, `${home}/msu/semester-5/cse-431/`, "cse-431"),
      file("f9", 18, `${home}/projects/dadi-notes.md`, "A file whose name is far longer than the room this sidebar gives it.md"),
      file("f10", 19, `${home}/projects/thaali/`, "thaali"),
      file("f11", 20, `${home}/projects/big/`, "big"),
      file("f12", 21, `${home}/projects/huge.log`, "huge.log"),
      { ...file("f14", 23, `${home}/projects/thaali/`, "thaali"), pinned: true, pinned_path: `${home}/projects/thaali/`, pinned_view: "edit" },
      { ...file("f15", 24, `${home}/projects/thaali/docs/notes.md`, "notes.md"), pinned: true, pinned_path: `${home}/projects/thaali/docs/notes.md`, pinned_view: "view", view_state: { mode: "view" } },
      file("f13", 22, `${home}/scratch/`, "scratch"),
      file("f8", 17, `${home}/msu/semester-5/cse-431/submissions/hw2.pdf`, "hw2.pdf"),
    ],
  };
}

/** The School workspace with its tabs in folders (every folder and every tab in one is pinned): one of each kind, an empty folder, a kind this version does not know and a long name. */
function folders(): NasWebTree {
  const base = standard();
  const here = "w-bio";
  const inFolder = (id: string, folder: string, order: number, kind: NasWebTab["kind"], title: string, extra: Partial<NasWebTab> = {}): NasWebTab => ({
    ...fixtureTab(id, here, order, true, title, "", { state: "frozen", where: "box" }),
    kind,
    folder_id: folder,
    ...extra,
  });
  const { favicon_url: _icon, ...web } = tab("c1", here, 0, true, "Lab 4 handout (PDF)", "https://canvas.example.edu/files/lab4.pdf", { pinned_url: "https://canvas.example.edu/files/lab4.pdf" });
  return {
    ...base,
    rev: 30,
    folders: [
      { id: "f-b0000001", workspace_id: here, name: "Course project", order: 3 },
      { id: "f-b0000002", workspace_id: here, name: "Scratch", order: 4 },
      { id: "f-b0000003", workspace_id: here, name: "Reading list with a name too long to fit the sidebar", order: 5 },
    ],
    tabs: [
      ...base.tabs.filter((t) => t.id !== "t4" && t.id !== "t5"),
      { ...web, folder_id: "f-b0000001", order: 0 },
      inFolder("c2", "f-b0000001", 1, "file", "notes.md", { path: "file:///var/home/ankur/School/Biology 201/notes.md", pinned_path: "file:///var/home/ankur/School/Biology 201/notes.md" }),
      inFolder("c3", "f-b0000001", 2, "terminal", "build", { state: "live", terminal_id: "term-1", pinned_cwd: "/var/home/ankur/School" }),
      inFolder("c4", "f-b0000001", 3, "session", "Research helper", { state: "live", task_kind: "browser", task_id: "task-42", driving: { task: "task/browser/c4", since: ago(MIN), instruction: "Find the lab schedule" } }),
      inFolder("c5", "f-b0000003", 0, "unsupported", "From the future"),
      inFolder("c6", "f-b0000003", 1, "file", "A file whose name is far longer than the room this sidebar gives it.md", { path: "file:///var/home/ankur/School/long.md", pinned_path: "file:///var/home/ankur/School/long.md" }),
      tab("c7", here, 1, false, "Mitochondria - Wikipedia", "https://en.wikipedia.org/wiki/Mitochondrion", { state: "frozen", snapshot_version: 3 }),
    ],
  };
}

function states(): NasWebTree {
  const base = standard();
  const here = "w-bio";
  const kinds: Array<[string, Partial<NasWebTab>]> = [
    ["Live page", {}],
    ["Frozen page", { state: "frozen" }],
    ["Waking page", { state: "waking" }],
    ["Crashed page", { state: "crashed" }],
    ["Loading page", { loading: true }],
    ["Closing in 12 minutes", { expires_at: ago(-12 * MIN) }],
    ["Just expired", { expires_at: ago(MIN) }],
    ["Pinned at its pin", { pinned: true, pinned_url: "https://example.com/7", url: "https://example.com/7" }],
    ["Pinned, gone elsewhere", { pinned: true, pinned_url: "https://docs.example.com/home", url: "https://example.com/somewhere/else/entirely" }],
    ["Near expiry, a long title that has to be cut short somewhere sensible", { expires_at: ago(-40 * MIN), created_by: "user" }],
  ];
  return {
    ...base,
    tabs: [...base.tabs.filter((t) => t.workspace_id !== here), ...kinds.map(([title, extra], index) => tab(`s${index}`, here, index, index < 2 && false, title, `https://example.com/${index}`, extra)), tab("github-mark", here, kinds.length, false, "dadi/thaali: GitHub", "https://github.com/dadi/thaali")],
  };
}

function many(): NasWebTree {
  const workspaces = Array.from({ length: 50 }, (_, i) => workspace(`w${i}`, i === 7 ? "A workspace named in a very long and unreasonable way for testing" : `Workspace ${i + 1}`, i));
  const tabs = workspaces.flatMap((w, i) => (i % 4 === 0 ? [tab(`m${i}a`, w.id, 0, true, `Pinned ${i}`, `https://site${i}.example.com`), tab(`m${i}b`, w.id, 0, false, `Page ${i}`, `https://site${i}.example.com/page`)] : []));
  return { rev: 40, workspaces, folders: [], tabs };
}

function agents(): NasWebTree {
  const names = ["finance", "career", "health", "school", "home", "travel", "networking", "legal", "research", "writing"];
  /** 56 agent workspaces; only the first 14 are marked live (12 hold a tab), so the list shows the 12 and the others are in the tree, unshown. */
  const agentWorkspaces = Array.from({ length: 56 }, (_, i) => fixtureAgentWorkspace(`a${i}`, `${names[i % names.length]}-specialist${i >= names.length ? `-${Math.floor(i / names.length)}` : ""}`, i, i < 14));
  const base = standard();
  return {
    rev: 60,
    folders: [],
    workspaces: [...base.workspaces.filter((w) => w.owner === undefined), ...agentWorkspaces],
    tabs: [...base.tabs.filter((t) => t.workspace_id !== "w-finance" && t.workspace_id !== "w-appmgr"), ...agentWorkspaces.slice(0, 12).map((w, i) => tab(`at${i}`, w.id, 0, false, `Task ${i + 1} page`, `https://site${i}.example.com/agent/${i}`, agentTab((i * 5) % 55, w.owner!.agent_id, i % 3 === 0 ? { task: `task/browser/a${i}`, instruction: `Check page ${i + 1} and report what it says.` } : undefined)))],
  };
}

/** The browsing tree a scenario starts with: the standard one unless the scenario is about something the sidebar draws differently. */
export function webTree(scenario: Scenario): NasWebTree {
  switch (scenario) {
    case "empty":
    case "web-empty":
      return { rev: 1, workspaces: [], folders: [], tabs: [] };
    case "web-fresh":
      return { rev: 3, workspaces: [workspace("w1", "New workspace", 0)], folders: [], tabs: [] };
    case "web-sparse":
      // Many workspaces and next to nothing loaded: thirteen with no tab, one with unloaded pages of this device, one with an unloaded page and a shell that is gone.
      return {
        rev: 4,
        folders: [],
        workspaces: Array.from({ length: 15 }, (_, i) => workspace(`w-s${i}`, i === 0 ? "Pages" : i === 1 ? "Shells" : `Empty ${i - 1}`, i)),
        tabs: [
          fixtureTab("ts1", "w-s0", 0, true, "Site One", "http://127.0.0.1:8765/index.html", { where: "local", state: "frozen" }),
          fixtureTab("ts2", "w-s0", 1, false, "Two", "http://127.0.0.1:8765/two.html", { where: "local", state: "frozen" }),
          fixtureTab("ts3", "w-s1", 0, false, "Three", "http://127.0.0.1:8765/three.html", { where: "local", state: "frozen" }),
          { ...fixtureTab("ts4", "w-s1", 1, false, "", "", { where: "box", state: "gone" }), kind: "terminal", terminal_id: "ts4-tmux", expires_at: undefined, terminal: { alive: false, busy: false, cwd: "/var/home/ankur" } },
        ],
      };
    case "web-no-agents": {
      const base = standard();
      return { ...base, workspaces: base.workspaces.map((w) => (w.owner === undefined ? w : { ...w, live: false })), tabs: base.tabs.filter((t) => t.workspace_id !== "w-appmgr" && t.workspace_id !== "w-finance") };
    }
    case "web-states":
      return states();
    case "many":
    case "web-many":
      return many();
    case "web-local":
      // Pointers for pages that run on this device (the local engine's end-to-end check serves them from 127.0.0.1:8765).
      return {
        rev: 2,
        folders: [],
        workspaces: [workspace("w-local", "On this device", 0), workspace("w-local2", "Second", 1)],
        tabs: [
          fixtureTab("tl1", "w-local", 0, true, "Site One", "http://127.0.0.1:8765/index.html", { where: "local", state: "frozen" }),
          fixtureTab("tl2", "w-local", 1, true, "Sign in", "http://127.0.0.1:8765/login.html", { where: "local", state: "frozen" }),
          fixtureTab("tl3", "w-local2", 0, true, "Two", "http://127.0.0.1:8765/two.html", { where: "local", state: "frozen" }),
        ],
      };
    case "web-viewer":
    case "web-busy":
      return standard();
    case "web-agents":
      return agents();
    case "web-folders":
      return folders();
    case "web-files":
      return files();
    case "web-command":
    case "web-command-far":
      return command();
    case "web-terminals":
      return terminals();
    case "web-composed":
      return composed();
    default:
      return standard();
  }
}
