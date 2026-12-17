import type { NasWebGroup, NasWebTab, NasWebTabState, NasWebTree, NasWebWorkspace } from "../../types/nas";
import type { Scenario } from "../scenario";
import { ago, DAY, HOUR, MIN } from "./time";

const TIME_LEFT_MS = 36 * HOUR;

/** A fixture tab: live, signed in nowhere, with 36 hours less two to live unless pinned. */
export function fixtureTab(id: string, workspace: string, order: number, pinned: boolean, title: string, url: string, extra: Partial<NasWebTab> = {}): NasWebTab {
  return {
    id,
    workspace_id: workspace,
    pinned,
    favorite: false,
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
    ...(pinned ? {} : { expires_at: ago(-(TIME_LEFT_MS - 2 * HOUR)) }),
    created_at: ago(3 * DAY),
    last_active_at: ago(2 * HOUR),
    attached: [],
    ...extra,
  };
}

const group = (id: string, name: string, order: number): NasWebGroup => ({ id, name, order });
/** A fixture workspace; `look` gives it the icon and colour Nas may send. */
export const fixtureWorkspace = (id: string, group_id: string | null, name: string, order: number, look: { icon?: string; color?: string } = {}): NasWebWorkspace => ({ id, group_id, name, order, created_at: ago(5 * DAY), ...look });
/** A fixture tab as the scenarios draw them: with the icon Nas serves for it, unless the page is blank or the test says otherwise. */
const tab = (id: string, workspace: string, order: number, pinned: boolean, title: string, url: string, extra: Partial<NasWebTab> = {}): NasWebTab =>
  fixtureTab(id, workspace, order, pinned, title, url, url === "about:blank" ? extra : { favicon_url: `/web/tabs/${id}/favicon?v=1`, ...extra });
const workspace = fixtureWorkspace;
/** The same tab as a favorite. */
const favorite = (made: NasWebTab): NasWebTab => ({ ...made, pinned: true, favorite: true, expires_at: undefined });

function standard(): NasWebTree {
  return {
    rev: 12,
    groups: [group("g-school", "School", 0), group("g-work", "Work", 1), group("g-agents", "Agents", 2)],
    workspaces: [
      workspace("w-bio", "g-school", "Biology 201", 0, { icon: "🧬", color: "green" }),
      workspace("w-lit", "g-school", "Literature", 1, { icon: "book", color: "orange" }),
      workspace("w-personal", "g-work", "Personal", 0, { icon: "home", color: "blue" }),
      workspace("w-applications", "g-work", "Applications", 1, { icon: "briefcase", color: "purple" }),
      workspace("w-finance", "g-agents", "finance-specialist", 0, { icon: "bot", color: "gray" }),
      workspace("w-scratch", null, "Scratch", 0),
    ],
    favorites: ["t1", "t7", "t11"],
    tabs: [
      favorite(tab("t1", "w-bio", 0, true, "Canvas · Biology 201", "https://canvas.example.edu/courses/201")),
      tab("t2", "w-bio", 1, true, "Gradebook", "https://canvas.example.edu/courses/201/grades"),
      tab("t12", "w-bio", 2, true, "Syllabus", "https://canvas.example.edu/courses/201/syllabus"),
      tab("t3", "w-bio", 0, false, "Cell respiration, a worked example", "https://khanacademy.example/bio/respiration"),
      tab("t4", "w-bio", 1, false, "Lab 4 handout (PDF)", "https://canvas.example.edu/files/lab4.pdf", { expires_at: ago(-(40 * MIN)) }),
      tab("t5", "w-bio", 2, false, "Mitochondria - Wikipedia", "https://en.wikipedia.org/wiki/Mitochondrion", { state: "frozen", snapshot_version: 3 }),
      tab("t6", "w-lit", 0, false, "The Waves, chapter 3", "https://archive.example/virginia-woolf/the-waves"),
      favorite(tab("t7", "w-personal", 0, true, "Inbox", "https://mail.example.com/u/0")),
      favorite(tab("t11", "w-personal", 1, true, "Calendar", "https://calendar.example.com/week")),
      tab("t8", "w-applications", 0, false, "Careers at Northwind", "https://careers.northwind.example/jobs/4821", {
        attached: [{ task: "task/browser/3f2a91", status: "working" }],
      }),
      tab("t10", "w-scratch", 0, false, "New tab", "about:blank"),
      tab("t9", "w-finance", 0, false, "Statements", "https://chase.example.com/accounts/statements", { attached: [{ task: "task/browser/3f2a91", status: "paused" }] }),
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
    ["A task working here", { attached: [{ task: "task/browser/aa11", status: "working" }] }],
    ["A task asking its agent", { attached: [{ task: "task/browser/aa12", status: "asking" }] }],
    ["A task you are driving", { attached: [{ task: "task/browser/aa13", status: "paused" }] }],
  ];
  return {
    ...base,
    tabs: [...base.tabs.filter((t) => t.workspace_id !== here), ...kinds.map(([title, extra], index) => tab(`s${index}`, here, index, index < 2 && false, title, `https://example.com/${index}`, extra))],
  };
}

function many(): NasWebTree {
  const groups = Array.from({ length: 10 }, (_, i) => group(`g${i}`, i === 3 ? "A group with a name long enough that it cannot possibly fit the sidebar" : `Group ${i + 1}`, i));
  const workspaces = Array.from({ length: 50 }, (_, i) => workspace(`w${i}`, `g${i % 10}`, i === 7 ? "A workspace named in a very long and unreasonable way for testing" : `Workspace ${i + 1}`, Math.floor(i / 10)));
  const tabs = workspaces.flatMap((w, i) => (i % 4 === 0 ? [tab(`m${i}a`, w.id, 0, true, `Pinned ${i}`, `https://site${i}.example.com`), tab(`m${i}b`, w.id, 0, false, `Page ${i}`, `https://site${i}.example.com/page`)] : []));
  return { rev: 40, groups, workspaces, tabs, favorites: [] };
}

function agents(): NasWebTree {
  const names = ["finance", "career", "health", "school", "home", "travel", "networking", "legal", "research", "writing"];
  const agentWorkspaces = Array.from({ length: 56 }, (_, i) => workspace(`a${i}`, "g-agents", `${names[i % names.length]}-specialist${i >= names.length ? `-${Math.floor(i / names.length)}` : ""}`, i));
  const status = ["working", "paused", "idle", "asking", "asleep", "stopped"] as const;
  const base = standard();
  return {
    rev: 60,
    favorites: base.favorites,
    groups: base.groups,
    workspaces: [...base.workspaces.filter((w) => w.group_id !== "g-agents"), ...agentWorkspaces],
    tabs: [...base.tabs.filter((t) => t.workspace_id !== "w-finance"), ...agentWorkspaces.slice(0, 12).map((w, i) => tab(`at${i}`, w.id, 0, false, `Task ${i + 1} page`, `https://example.com/agent/${i}`, { attached: [{ task: `task/browser/${i}`, status: status[i % status.length]! }] }))],
  };
}

/** The browsing tree a scenario starts with: the standard one unless the scenario is about something the sidebar draws differently. */
export function webTree(scenario: Scenario): NasWebTree {
  switch (scenario) {
    case "empty":
    case "web-empty":
      return { rev: 1, groups: [], workspaces: [], tabs: [], favorites: [] };
    case "web-fresh":
      return { rev: 3, groups: [group("g1", "Browsing", 0)], workspaces: [workspace("w1", "g1", "New workspace", 0)], tabs: [], favorites: [] };
    case "web-states":
      return states();
    case "many":
    case "web-many":
      return many();
    case "web-viewer":
    case "web-busy":
      return standard();
    case "web-agents":
      return agents();
    default:
      return standard();
  }
}
