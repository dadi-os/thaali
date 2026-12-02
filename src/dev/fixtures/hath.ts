import { encodeQuote, withQuote } from "../../shared/components/Thread/replyQuote";
import type {
  AgentDetail,
  AgentPresence,
  AgentRecord,
  AgentRunning,
  DurableMessage,
  HathEvent,
  HathHealth,
  JobLedger,
  ReminderList,
  Weekday,
  ThreadSummary,
} from "../../types/hath";
import type { Scenario } from "../scenario";
import { agentTasks } from "./tasks";
import { ago, DAY, HOUR, MIN } from "./time";

/** One agent of the tree: id, parent and the first line of its prompt. */
type AgentSeed = readonly [id: string, parent: string | null, role: string];

/**
 * The icon each fixture agent chose, as a key of the catalogue.
 */
const ICON_OF: Readonly<Record<string, string>> = {
  "career-manager": "briefcase",
  "networking-specialist": "handshake",
  "resume-specialist": "document",
  "recruiter-specialist": "envelope",
  "project-manager": "checklist",
  "dadi-project-manager": "rocket",
  "robostangs-manager": "gear",
  "coding-manager": "code",
  "browser-manager": "globe",
  "education-specialist": "graduation-cap",
  "cse-300-specialist": "book",
  "cse-335-specialist": "notebook",
  "schedule-specialist": "calendar",
  "health-specialist": "heart-pulse",
  "efficiency-specialist": "clock",
  "finance-specialist": "wallet",
  "iah-241-specialist-archive-1010": "palette",
  "application-manager-archive-1010": "inbox",
  "cse-431-specialist-archive-1011": "terminal",
};

/** The icons one-shot workers and the long-named agent chose, cycled by their number. */
const WORKER_ICONS = ["magnifier", "compass", "map", "globe", "cloud", "bug", "puzzle", "key", "star", "flag", "folder", "sparkles"] as const;

const TREE: readonly AgentSeed[] = [
  ["career-manager", null, "You run Ankur's job search: applications, networking, resumes and recruiters."],
  ["networking-specialist", "career-manager", "You own Ankur's LinkedIn and email outreach and keep the tracker."],
  ["resume-specialist", "career-manager", "You tailor Ankur's resume to each application and keep the claims honest."],
  ["recruiter-specialist", "career-manager", "You read recruiter mail and prepare Ankur's replies."],
  ["project-manager", null, "You keep Ankur's side projects moving and report what changed."],
  ["dadi-project-manager", "project-manager", "You run the dadi project: its repos, CI and releases."],
  ["robostangs-manager", "project-manager", "You run the Robostangs robotics team's software."],
  ["coding-manager", null, "You own the workspaces under ~/projects and build what other agents ask for."],
  ["browser-manager", null, "You keep the shared browser profiles signed in."],
  ["education-specialist", null, "You own Ankur's courses, deadlines and study plan."],
  ["cse-300-specialist", "education-specialist", "You own CSE 300: lectures, assignments and exam dates."],
  ["cse-335-specialist", "education-specialist", "You own CSE 335: lectures, assignments and exam dates."],
  ["schedule-specialist", null, "You build Ankur's weekly schedule from every domain's budget."],
  ["health-specialist", null, "You own sleep, gym and meals, and choose the gym days."],
  ["efficiency-specialist", null, "You review the day each night and schedule the recurring wakes."],
  ["finance-specialist", null, "You own Ankur's accounts: balances, charges, bills and budgets."],
  ["iah-241-specialist-archive-1010", "education-specialist", "Retired. You owned IAH 241 until the 2026-10-10 reset."],
  ["application-manager-archive-1010", "career-manager", "Retired. You managed applications until the 2026-10-10 reset."],
];

const LONG_ID = "application-wells-fargo-technology-summer-internship-software-engineering";

/** The prompt an agent has: its role line followed by the usual charter paragraphs. */
function systemPrompt(role: string): string {
  return [
    role,
    "",
    "## Who you work with",
    "- Ankur gives you jobs in this thread; every other agent reaches you by message.",
    "- Your manager is the agent above you in the tree; ask it before you touch another agent's domain.",
    "",
    "## How you work",
    "- Recall before you act on anything about Ankur's life, and ingest what you learn as you go.",
    "- Browser and terminal work goes to a helper task; you read what it reports.",
  ].join("\n");
}

/** The job ledger of an agent that is on a job, or null. Each one shows a state the sheet and the list draw differently. */
function ledgerFor(scenario: Scenario, id: string): JobLedger | null {
  const tasks = agentTasks(scenario, id).filter((t) => t.status !== "asleep");
  if (id === "finance-specialist") {
    return {
      job: 1175,
      requester: null,
      opened: { seq: 1175, at: ago(4 * MIN), content: "Check whether the two pending Chase charges are expected before Friday." },
      answer_by: ago(-1 * MIN),
      asks: [{ to: "schedule-specialist", seq: 902, answered_seq: 903 }, { to: "health-specialist", seq: 904, answered_seq: null }],
      helpers: tasks.map((t) => t.id),
      stored: ["Chase pending charges, October"],
      told: [],
      reminders: [ago(-20 * MIN)],
      stopped: null,
    };
  }
  if (id === "networking-specialist") {
    return {
      job: 2210,
      requester: "career-manager",
      opened: { seq: 2210, at: ago(26 * MIN), content: "Send this week's batch of LinkedIn connection requests and log each one in the tracker." },
      answer_by: null,
      asks: [],
      helpers: tasks.map((t) => t.id),
      stored: [],
      told: [{ seq: 2211, preview: "Picked up. Signing in to LinkedIn first." }],
      reminders: [ago(-12 * MIN)],
      stopped: null,
    };
  }
  if (id === "coding-manager") {
    return {
      job: 3301,
      requester: null,
      opened: { seq: 3301, at: ago(9 * MIN), content: "Build the fixture transport for thaali and run the type-check." },
      answer_by: ago(4 * MIN),
      asks: [],
      helpers: tasks.map((t) => t.id),
      stored: [],
      told: [],
      reminders: [],
      stopped: null,
    };
  }
  if (id === "efficiency-specialist") {
    return {
      job: 4402,
      requester: null,
      opened: { seq: 4402, at: ago(15 * MIN), content: "Nightly review. Recall today's entries and tell me what was missed." },
      answer_by: ago(10 * MIN),
      asks: [{ to: "health-specialist", seq: 4403, answered_seq: null }],
      helpers: [],
      stored: [],
      told: [],
      reminders: [],
      stopped: { at: ago(6 * MIN), by: "ankur" },
    };
  }
  return null;
}

/** An agent's `running` block: the ledger of its job. */
function runningFor(scenario: Scenario, id: string): AgentRunning {
  return { job: ledgerFor(scenario, id) };
}

/** The presence of the agent that works in the fixtures: the sentence a tool in flight gives. */
export const WORKING_ACTIVITY = "Reading piazza.com";

/** An agent's presence as Hath serves it: working, waiting on helpers and an agent, stopped, or idle, each with the sentence Hath words for it. */
function presenceFor(scenario: Scenario, id: string): AgentPresence {
  if (id === "finance-specialist" || id === "cse-335-specialist") {
    return { state: "working", activity: id === "finance-specialist" ? WORKING_ACTIVITY : "Searching the web for “CSE 335 syllabus fall 2026”", waiting_on: [], standing: null, since: ago(2 * MIN) };
  }
  if (id === "networking-specialist") {
    const asking = agentTasks(scenario, id).find((t) => t.status === "asking");
    return {
      state: "waiting",
      activity: "Waiting on a browser helper (linkedin.com) and career-manager",
      waiting_on: [
        { kind: "helper", task: asking?.id ?? "task/browser/d41e07", helper: "browser", status: asking?.status ?? "asking", host: "linkedin.com" },
        { kind: "agent", agent_id: "career-manager" },
      ],
      standing: null,
      since: ago(3 * MIN),
    };
  }
  if (id === "coding-manager") {
    return { state: "waiting", activity: "Waiting on a terminal helper", waiting_on: [{ kind: "helper", task: "task/terminal/c5728f", helper: "terminal", status: "working", host: null }], standing: null, since: ago(30_000) };
  }
  if (id === "efficiency-specialist") {
    return { state: "stopped", activity: null, waiting_on: [], standing: null, since: ago(6 * MIN) };
  }
  return { state: "idle", activity: null, waiting_on: [], standing: null, since: null };
}

/** The icon an agent chose: its own, or a worker's by number. */
function iconOf(id: string, i: number): string {
  const own = ICON_OF[id];
  return own !== undefined ? own : WORKER_ICONS[i % WORKER_ICONS.length]!;
}

function record(scenario: Scenario, [id, parent, role]: AgentSeed, i: number): AgentRecord {
  return {
    id,
    name: id,
    system_prompt: systemPrompt(role),
    parent_agent_id: parent,
    active: !id.includes("-archive-"),
    icon: iconOf(id, i),
    running: runningFor(scenario, id),
    presence: presenceFor(scenario, id),
    sessions: { tasks: agentTasks(scenario, id) },
    created_at: ago((40 - (i % 30)) * DAY),
    updated_at: ago((i % 9) * HOUR),
  };
}

/** Hath `GET /agents` for a scenario. */
export function agents(scenario: Scenario): AgentRecord[] {
  switch (scenario) {
    case "empty":
      return [];
    case "long": {
      const base = TREE.map((seed, i) => record(scenario, seed, i));
      const longSeed: AgentSeed = [LONG_ID, "career-manager", "You fill and submit this one application, then report the confirmation."];
      const archived: AgentSeed = ["cse-431-specialist-archive-1011", "education-specialist", "Retired. You owned CSE 431 until the reset."];
      return [...base, record(scenario, longSeed, 40), record(scenario, archived, 41)];
    }
    case "many": {
      const base = TREE.map((seed, i) => record(scenario, seed, i));
      const workers = Array.from({ length: 100 }, (_, i): AgentRecord => {
        const parent = TREE[(i % 12) + 1]![0];
        return record(scenario, [`browser-worker-${(i + 1).toString().padStart(3, "0")}`, parent, "One-shot worker for a single lookup."], i);
      });
      return [...base, ...workers];
    }
    default:
      return TREE.map((seed, i) => record(scenario, seed, i));
  }
}

/** Hath `GET /agents/:id`. */
export function agentDetail(scenario: Scenario, id: string): AgentDetail {
  const all = agents(scenario);
  const found = all.find((a) => a.id === id);
  if (!found) {
    throw new Error(`fixtures: no agent ${id}`);
  }
  return { ...found, children: all.filter((a) => a.parent_agent_id === id) };
}

/** Hath `GET /health`. */
export function health(): HathHealth {
  return { status: "ok", started_at: ago(7 * HOUR) };
}

const THREAD_AGENTS = [
  "finance-specialist",
  "networking-specialist",
  "schedule-specialist",
  "career-manager",
  "health-specialist",
  "efficiency-specialist",
  "coding-manager",
  "cse-300-specialist",
] as const;

const LAST_MESSAGES: Record<(typeof THREAD_AGENTS)[number], string> = {
  "finance-specialist": "Both pending charges are expected:\n- **$12.40** Spotify, renews on the 3rd\n- **$38.00** gym, monthly\n\nNothing else is due before Friday.",
  "networking-specialist": "Picked up. I'm sending this week's batch of connection requests now and will log each one in the tracker.",
  "schedule-specialist": "Thursday's gym block moves to 6:00 PM; the study block after it is unchanged.",
  "career-manager": "Two applications are ready for your yes: Northwind (SWE intern) and Contoso (data intern). Both resumes are tailored and in ~/career/resume/applications.",
  "health-specialist": "Gym days this week: Mon, Wed, Fri. Sleep averaged 7h 12m over the last seven nights.",
  "efficiency-specialist": "Nightly review done. Nothing marked Completed was missed; I carried one study block to tomorrow.",
  "coding-manager": "The type-check passed on thaali (0 errors). The build is still running.",
  "cse-300-specialist": "Quiz 2 is Thursday at 1:00 PM in room 1345. Chapters 5 and 6 are covered.",
};

/** Hath `GET /threads`: the human threads, newest first. */
export function threads(scenario: Scenario): ThreadSummary[] {
  if (scenario === "empty") {
    return [];
  }
  const rows = THREAD_AGENTS.map((agentId, i): ThreadSummary => ({
    agent_id: agentId,
    agent_name: agentId,
    last_message:
      scenario === "chat-rich" && agentId === "schedule-specialist"
        ? "Statement is up: https://secure.chase.com/web/auth/dashboard#/dashboard/documents/myAccounts/statements and the [budget sheet](https://docs.google.com/spreadsheets/d/1)."
        : scenario === "long" && i === 0 ? `${LAST_MESSAGES[agentId]}\n\n${"Statement detail line. ".repeat(160)}` : LAST_MESSAGES[agentId],
    last_at: ago((i * 37 + 4) * MIN),
    from_user: i === 1 || i === 6,
    unread: i === 0 ? 2 : i === 3 ? 1 : i === 4 ? 5 : 0,
    read_seq: i === 0 ? 1180 : null,
  }));
  return scenario === "many"
    ? Array.from({ length: 60 }, (_, i) => ({ ...rows[i % rows.length]!, agent_id: `${rows[i % rows.length]!.agent_id}-${i}`, agent_name: `${rows[i % rows.length]!.agent_name}-${i}` }))
    : rows;
}

/** Hath `GET /agents/:id/messages`: one thread, oldest first. */
export function messages(scenario: Scenario, agentId: string): DurableMessage[] {
  const row = (seq: number, fromUser: boolean, content: string, minutesAgo: number, extra: Partial<DurableMessage> = {}): DurableMessage => ({
    id: `00000000-0000-4000-8000-${seq.toString().padStart(12, "0")}`,
    seq,
    from_agent_id: fromUser ? null : agentId,
    to_agent_id: fromUser ? agentId : null,
    content,
    created_at: ago(minutesAgo * MIN),
    ...extra,
  });
  if (scenario === "empty" || (scenario === "chat-rich" && agentId === "efficiency-specialist")) {
    return [];
  }
  const rows: DurableMessage[] = [
    row(1175, true, "Check whether the two pending Chase charges are expected before Friday.", 52),
    row(1176, false, "Picked up. I'll read the October statement and compare against the budget.", 51, { status: null }),
    row(1178, true, "Retry the statement read; the first one timed out.", 30),
    row(1179, false, "Both pending charges are expected:\n- **$12.40** Spotify, renews on the 3rd\n- **$38.00** gym, monthly\n\nReceipt: [receipt.png](box:///var/home/dadi/Inbox/2026-11/receipt.png)", 8, { status: "done" }),
    row(1180, true, "Thanks", 6),
  ];
  if (agentId === "health-specialist") {
    rows.push(row(1181, false, "Your Thursday lecture moved to 4:00 PM, which collides with the gym block. Should I move gym to Friday morning, or keep Thursday and skip the evening study block?", 12, { status: "needs_input" }));
  }
  if (agentId === "cse-300-specialist") {
    rows.push(row(1181, false, "I can't open the CSE 300 course page: MSU's sign-in is asking for a passkey approval on your phone, and no one has approved it for 20 minutes. I'll retry once you do.", 20, { status: "blocked" }));
  }
  if (scenario === "chat-rich" && (agentId === "schedule-specialist" || agentId === "finance-specialist")) {
    return richThread(row);
  }
  if (scenario === "long") {
    rows.push(row(1181, false, `${"A long line of statement detail that wraps across the bubble. ".repeat(60)}\n\n\`\`\`\n${"x".repeat(240)}\n\`\`\``, 3, { status: "done" }));
  }
  return rows;
}

/** The `chat-rich` thread: a long conversation with links of every shape, a table and a heading, for judging the floating glass and inline links. */
function richThread(row: (seq: number, fromUser: boolean, content: string, minutesAgo: number, extra?: Partial<DurableMessage>) => DurableMessage): DurableMessage[] {
  const filler = [
    "Check the statement against the budget.",
    "Both pending charges are expected. The Spotify renewal lands on the 3rd and the gym is monthly, so nothing needs your attention before Friday.",
    "Can you also compare October with September?",
    "October ran $64 under September, mostly because the travel line is empty. I kept the comparison in the sheet so you can open it whenever.",
  ];
  const rows: DurableMessage[] = [];
  for (let i = 0; i < 22; i++) {
    rows.push(row(1100 + i, i % 2 === 0, filler[i % filler.length]!, 300 - i * 10));
  }
  rows.push(
    row(1130, true, "Send me the sources, and see [the Chase help page](https://www.chase.com/personal/support) too.", 60),
    row(
      1131,
      false,
      [
        "## Sources",
        "",
        "Start with [the October statement](https://secure.chase.com/web/auth/dashboard) and the [budget sheet](https://docs.google.com/spreadsheets/d/1), then read https://www.consumerfinance.gov/ask-cfpb/what-is-a-pending-transaction-en-1017/ for how pending charges settle.",
        "",
        "- [Spotify billing](https://www.spotify.com/account/subscription/)",
        "- Offline mirror: [archive](https://broken.invalid/archive) (this site has no favicon)",
        "- A relative [link](/local/path) and [mail](mailto:ankur@example.com) stay plain text",
        "",
        "| Source | Link |",
        "| --- | --- |",
        "| Statement | [chase.com](https://chase.com/statement) |",
        "| Sheet | https://docs.google.com/spreadsheets/d/1/edit#gid=0 |",
        "",
        "### Notes in [a heading link](https://example.com/notes)",
        "",
        "https://github.com/dadi-os/thaali/pull/1234/files?diff=split&w=1&utm_source=newsletter&utm_medium=email",
      ].join("\n"),
      55,
      { status: "done" },
    ),
    row(1132, true, "Thanks. Anything else to flag from https://example.com/a/very/long/path/that/keeps/going/and/going/forever/and/ever ?", 20),
    row(1133, false, `Nothing else. ${"The remaining items are in order and I have noted each in the tracker. ".repeat(6)}`, 8, { status: "done" }),
    row(1134, false, "Last check: all three subscriptions renewed at their usual prices and the pending charges cleared this morning.", 2, { status: "done" }),
    row(1135, true, withQuote("Both pending charges are expected. The Spotify renewal lands on the 3rd and the gym is monthly, so nothing needs your attention before Friday.", "Great, thank you"), 1.5),
    row(1136, true, withQuote(`Nothing else. ${"The remaining items are in order and I have noted each in the tracker. ".repeat(6)}`, "Can you move those notes into the budget sheet?\n\n> keep this as a quote\nand then continue"), 1.2),
    row(1137, false, withQuote("Last check: all three subscriptions renewed at their usual prices and the pending charges cleared this morning.", "Noted. I will check again on the 3rd when Spotify renews."), 1, { status: "done" }),
    row(1138, true, withQuote("An older message that is no longer loaded in this thread", "Following up on that one"), 0.8),
    row(1140, true, `[statement.pdf](box:///var/home/dadi/Inbox/2026-11/statement.pdf)\n${withQuote("Noted. I will check again on the 3rd when Spotify renews.", "Here is the October statement").trim()}`, 0.6),
    row(1139, true, encodeQuote("Noted. I will check again on the 3rd when Spotify renews.").trimEnd(), 0.5),
    row(1141, false, "Statement saved to Documents.", 0.4, { status: "done" }),
    row(1142, false, "Budget sheet updated with October.", 0.3, { status: "done" }),
    row(1143, false, "Nothing else is due this week.", 0.2, { status: "done" }),
    row(1144, false, ["The sheet's total cell, for the record:", "", "```ts", "const total = rows.reduce((sum, row) => sum + row.amount, 0);", "```", "", "| Month | Spent |", "| --- | --- |", "| September | $1,212 |", "| October | $1,148 |"].join("\n"), 0.1, { status: "done" }),
  );
  return rows;
}

/** The id of the reminder every fixture agent's scheduled wakes name. */
export const MORNING_CHECK = (agentId: string): string => `r0000000-0000-4000-8000-${agentId.length.toString().padStart(11, "0")}1`;
const WEEKLY_SUMMARY = (agentId: string): string => `r0000000-0000-4000-8000-${agentId.length.toString().padStart(11, "0")}2`;

/** Hath `GET /agents/:id/reminders`: the agent's reminders, one-shot and repeating, active and ended, next run first. */
export function reminders(agentId: string): ReminderList {
  type Reminder = ReminderList["reminders"][number];
  const reminder = (id: string, fields: Partial<Reminder> & Pick<Reminder, "note" | "next_run_at">): Reminder => ({
    id,
    agent_id: agentId,
    title: null,
    recurrence: null,
    runs: 0,
    job_id: null,
    last_run_at: null,
    last_job_id: null,
    active: true,
    created_at: ago(20 * DAY),
    ...fields,
  });
  const daily = (at: string[], days: Weekday[] | null = null): Reminder["recurrence"] => ({ kind: days === null ? "daily" : "weekly", at_local: at, days, every_minutes: null, max_runs: null });
  let list: Reminder[] = [];
  if (agentId === "finance-specialist") {
    list = [
      reminder("q0000000-0000-4000-8000-000000000001", { note: "Check the Chase charges settled", next_run_at: ago(-20 * MIN), job_id: "1175" }),
      reminder(MORNING_CHECK(agentId), { title: "Morning money check", note: "Read yesterday's charges and the pending ones, compare them with the budget, and message Ankur only if something is off.", recurrence: daily(["07:30"]), next_run_at: ago(-14 * HOUR), last_run_at: ago(10 * HOUR), runs: 19 }),
      reminder(WEEKLY_SUMMARY(agentId), { title: "Weekly spend summary", note: "Sum the week's spending by category and send Ankur one short message with the total and the biggest line.", recurrence: daily(["18:00"], ["sun"]), next_run_at: ago(-70 * HOUR), last_run_at: ago(98 * HOUR), runs: 3 }),
      reminder("q0000000-0000-4000-8000-000000000002", { title: "Statement retry", note: "Try the October statement again; the bank's site was down.", recurrence: { kind: "interval", at_local: null, days: null, every_minutes: 20, max_runs: 3 }, next_run_at: ago(-35 * MIN), job_id: "1175", runs: 1, last_run_at: ago(5 * MIN) }),
      reminder("q0000000-0000-4000-8000-000000000003", { title: "Old budget nudge", note: "Ended.", recurrence: daily(["09:00"]), next_run_at: ago(2 * DAY), active: false, runs: 4 }),
    ];
  } else if (agentId === "career-manager") {
    list = [reminder(MORNING_CHECK(agentId), { title: "Application sweep", note: "Read the recruiter mail the specialists flagged, update the tracker, and list what needs Ankur's yes.", recurrence: daily(["09:00", "13:00", "19:00"], ["mon", "tue", "wed", "thu", "fri"]), next_run_at: ago(-20 * HOUR), last_run_at: ago(4 * HOUR), runs: 41 })];
  } else if (agentId === "project-manager") {
    list = [
      reminder("q0000000-0000-4000-8000-000000000010", { note: "Ankur asked to work on his short-form post at 8 PM tonight (job from 4:05 PM). Message him once it is filmed.", next_run_at: ago(-4 * HOUR), job_id: "2201" }),
      ...Array.from({ length: 24 }, (_, i) =>
        reminder(`q0000000-0000-4000-8000-${String(100 + i).padStart(12, "0")}`, { title: `x-post-${i + 1}`, note: `Post item ${i + 1} from the approved batch, then log it.`, recurrence: daily([new Date(Date.parse(ago(-(5 + i) * HOUR))).toTimeString().slice(0, 5)]), next_run_at: ago(-(5 + i) * HOUR), runs: i }),
      ),
    ];
  }
  return { reminders: list.sort((a, b) => Date.parse(a.next_run_at) - Date.parse(b.next_run_at)) };
}

/** One step of the `thinking` scenario: Hath sends `event` this many ms after the stream opens (the script repeats). */
export type ScriptedEvent = { afterMs: number; event: HathEvent };

/** How long the `thinking` script runs before it starts again. */
export const THINKING_PERIOD_MS = 20_000;

/**
 * finance-specialist's run as the event stream tells it: a thought that grows by the second, a tool's sentence, the next step's thought, and the
 * end of the run, which clears it. Presences carry exactly what Hath's `presenceOf` would for each moment.
 */
export function thinkingScript(): ScriptedEvent[] {
  const agent_id = "finance-specialist";
  const wake_id = "live-wake";
  const working = (activity: string | null): AgentPresence => ({ state: "working", activity, waiting_on: [], standing: null, since: ago(2 * MIN) });
  const thought = (step: number, text: string): HathEvent => ({ type: "agent_thought", agent_id, wake_id, step, text, at: ago(0) });
  const presence = (value: AgentPresence): HathEvent => ({ type: "agent_presence", agent_id, presence: value, at: ago(0) });
  return [
    { afterMs: 0, event: { type: "wake_started", agent_id, wake_id, reason: { kind: "message", ref: null }, at: ago(0) } },
    { afterMs: 100, event: presence(working("Thinking")) },
    { afterMs: 1_200, event: thought(1, "The task is to check two pending Chase charges against what I expect before Friday.") },
    { afterMs: 3_000, event: thought(1, "…two pending Chase charges against what I expect before Friday. I should read the October statement first, then the budget sheet.") },
    { afterMs: 5_200, event: presence(working("Reading chase.com")) },
    { afterMs: 6_500, event: thought(2, "The statement lists Spotify at $12.40 and the gym at $38.00.") },
    { afterMs: 8_800, event: thought(2, "…Spotify at $12.40 and the gym at $38.00. Both match the budget lines, so neither is a surprise.") },
    { afterMs: 10_500, event: presence(working("Searching memory")) },
    { afterMs: 12_000, event: thought(3, "Ankur asked before Friday, so one short message with both charges is enough.") },
    { afterMs: 14_500, event: presence(working("Replying")) },
    { afterMs: 16_000, event: { type: "wake_ended", agent_id, wake_id, outcome: "yielded", at: ago(0) } },
    { afterMs: 16_100, event: presence({ state: "idle", activity: null, waiting_on: [], standing: null, since: null }) },
  ];
}
