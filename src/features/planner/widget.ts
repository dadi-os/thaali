/**
 * Planner widget logic: what leads the tile (the plan on now, the free stretch before the next one, a finished day or a day
 * with nothing in it), which plans and free stretches follow it, what is due, and how much of that the tile's height holds.
 * Nothing the tile leaves out sits behind a control: the Planner page is where the rest of the day lives.
 */
import type { Plan, Task } from "../../types/planner";
import { endOfDay, startOfDay } from "./dates";
import { closeDay, groupTasks } from "./tasks";

/** Heights in px the widget lays its parts out with; {@link fitWidget} fits them to the room the tile gives. */
export const H = {
  /** The lead with a progress line (a plan on now, or a free stretch since the last plan). */
  lead: 104,
  /** The lead with a progress line but no wash around it, for a tile too short for both the full lead and what is due. */
  leadCompact: 80,
  /** The lead with no progress line (before the first plan, a finished day, nothing planned). */
  leadQuiet: 66,
  /** The all-day line above the lead. */
  allDay: 26,
  /** One plan row, and the free line between two plans. */
  row: 34,
  free: 24,
  /** The gap between the lead, the plan rows and the due block. */
  section: 12,
  /** The due block's label row and one task row. */
  dueHead: 24,
  dueRow: 32,
} as const;

/** The least gap between two plans the widget names as free time, in minutes. */
export const FREE_MIN = 30;

/** The most plans the widget lists after the lead: now and the next few, never the whole day. */
export const MAX_ROWS = 5;

/** The most of today's due tasks the widget names one by one. */
export const MAX_DUE = 3;

/** Today's plans the widget reads: the timed ones, earliest first, and the all-day ones. Both overlap the day. */
export type WidgetDay = { timed: Plan[]; allDay: Plan[] };

/** What leads the tile. */
export type Lead =
  /** A plan is on now. */
  | { kind: "now"; plan: Plan }
  /** Nothing is on; `next` is the next plan today and `since` the end of the last one (null before the first). */
  | { kind: "free"; next: Plan; since: number | null }
  /** Every plan today has ended. */
  | { kind: "done" }
  /** No timed plan today. */
  | { kind: "nothing" };

/** One line under the lead: a plan, or the free stretch before the plan after it. */
export type WidgetRow = { kind: "plan"; plan: Plan; past: boolean } | { kind: "free"; minutes: number; before: string };

/** What is due: the tasks past due, the tasks that close today still open, and how many of today's are done. */
export type Due = { pastDue: Task[]; today: Task[]; doneToday: number; totalToday: number };

/** The tile as it is drawn: the all-day titles, the lead, the rows after it and the due block's rows. */
export type WidgetLayout = {
  allDay: Plan[];
  /** The plan that ended last, drawn receding above the lead; null when none has or there is no room. */
  earlier: Plan | null;
  lead: Lead;
  rows: WidgetRow[];
  /** The lead is drawn without its wash, to leave room for what is due. */
  compact: boolean;
  /** The tasks the due block names, past due first; empty when nothing is due. */
  dueTasks: Task[];
  /** Whether the due block is drawn: something is past due or closes today, or today's tasks are all done. */
  dueShown: boolean;
};

const startOf = (plan: Plan) => Date.parse(plan.start_at);
const endOf = (plan: Plan) => Date.parse(plan.end_at!);

/** The timed plans with a start and an end that overlap `day`, earliest first, and the all-day plans that touch it, one per title (a run of days repeats its title). */
export function widgetDay(plans: Plan[], day: Date): WidgetDay {
  const from = startOfDay(day).getTime();
  const to = endOfDay(day).getTime();
  const timed = plans.filter((plan) => !plan.all_day && plan.end_at !== null && startOf(plan) <= to && endOf(plan) > from).sort((a, b) => a.start_at.localeCompare(b.start_at));
  const allDay = plans
    .filter((plan) => plan.all_day && startOfDay(new Date(plan.start_at)).getTime() <= to && Date.parse(plan.end_at ?? plan.start_at) >= from)
    .filter((plan, index, list) => list.findIndex((other) => other.title === plan.title) === index);
  return { timed, allDay };
}

/** The plan on now (the latest to start of those not declined), else the free stretch to the next, else a finished or empty day. */
export function leadOf(timed: Plan[], now: Date): Lead {
  const at = now.getTime();
  const kept = timed.filter((plan) => plan.rsvp !== "no");
  const on = kept.filter((plan) => startOf(plan) <= at && at < endOf(plan));
  if (on.length > 0) return { kind: "now", plan: on[on.length - 1]! };
  const next = kept.find((plan) => startOf(plan) > at && startOf(plan) <= endOfDay(now).getTime());
  if (next !== undefined) {
    const ended = kept.filter((plan) => endOf(plan) <= at).map(endOf);
    return { kind: "free", next, since: ended.length === 0 ? null : Math.max(...ended) };
  }
  return kept.length === 0 && timed.length === 0 ? { kind: "nothing" } : { kind: "done" };
}

/** Today's due work from a day's task list: past due, open and closing today, and today's done count. */
export function dueOf(tasks: Task[], today: Date): Due {
  const groups = groupTasks(tasks, today);
  const isToday = (task: Task) => closeDay(task)?.getTime() === startOfDay(today).getTime();
  const todayOpen = groups.open.filter(isToday);
  const doneToday = groups.done.filter(isToday).length;
  return { pastDue: groups.pastDue, today: todayOpen, doneToday, totalToday: todayOpen.length + doneToday };
}

/** The plans after the lead: the ones still to come (and others on now), with the free stretches between them. */
function upcoming(timed: Plan[], lead: Lead, now: Date): WidgetRow[] {
  const at = now.getTime();
  const skip = lead.kind === "now" ? lead.plan.id : lead.kind === "free" ? lead.next.id : null;
  const rest = timed.filter((plan) => plan.id !== skip && endOf(plan) > at);
  const rows: WidgetRow[] = [];
  let reach = lead.kind === "now" ? endOf(lead.plan) : lead.kind === "free" ? endOf(lead.next) : at;
  for (const plan of rest) {
    const gap = Math.round((startOf(plan) - reach) / 60_000);
    if (plan.rsvp !== "no" && gap >= FREE_MIN && startOf(plan) > at) rows.push({ kind: "free", minutes: gap, before: plan.id });
    rows.push({ kind: "plan", plan, past: false });
    if (plan.rsvp !== "no") reach = Math.max(reach, endOf(plan));
  }
  return rows;
}

/**
 * What the tile draws in `capacity` px (`due` is "failed" when the day's tasks did not load: the due block says so in one line). The lead always; then the due block's past-due line and the first task due today,
 * so anything due is never left out; then the next plans in time order, up to {@link MAX_ROWS}; then the free stretches
 * between the listed plans; then the plan that just ended, receding above the lead; then more due tasks, up to {@link MAX_DUE}. A finished day lists its
 * last plans, receding, under "Done for today". Each part is added only while it fits, so the tile never scrolls.
 */
export function fitWidget(day: WidgetDay, due: Due | "failed" | null, now: Date, capacity: number): WidgetLayout {
  const lead = leadOf(day.timed, now);
  const quiet = lead.kind === "done" || lead.kind === "nothing" || (lead.kind === "free" && lead.since === null);
  const known = due === null || due === "failed" ? null : due;
  const pending = known === null ? [] : [...known.pastDue.slice(0, 1), ...known.today];
  const dueShown = due === "failed" || (known !== null && (pending.length > 0 || known.totalToday > 0));
  const dueTasks: Task[] = [];
  /** The past-due line and the first task due today are drawn before any plan row, so what is due is never left out. */
  const firstDue = known === null ? 0 : Math.min(pending.length, (known.pastDue.length > 0 ? 1 : 0) + (known.today.length > 0 ? 1 : 0));
  const dueMin = dueShown ? H.section + H.dueHead + Math.max(1, firstDue) * H.dueRow : 0;
  const allDayPx = day.allDay.length > 0 ? H.allDay : 0;
  const compact = !quiet && allDayPx + H.lead + dueMin > capacity;
  let used = (quiet ? H.leadQuiet : compact ? H.leadCompact : H.lead) + allDayPx;
  const fits = (px: number) => used + px <= capacity;
  const take = (px: number) => {
    used += px;
  };

  if (dueShown) {
    take(H.section + H.dueHead + (pending.length === 0 ? H.dueRow : 0));
    for (const task of pending.slice(0, firstDue)) {
      if (!fits(H.dueRow)) break;
      dueTasks.push(task);
      take(H.dueRow);
    }
  }

  const planRows: WidgetRow[] = [];
  const pool =
    lead.kind === "done"
      ? day.timed.slice(-MAX_ROWS).map((plan): WidgetRow => ({ kind: "plan", plan, past: true }))
      : upcoming(day.timed, lead, now);
  const candidates = pool.filter((row) => row.kind === "plan");
  for (const row of lead.kind === "done" ? [...candidates].reverse() : candidates) {
    const px = (planRows.length === 0 ? H.section : 0) + H.row;
    if (planRows.length >= MAX_ROWS || !fits(px)) break;
    planRows.push(row);
    take(px);
  }
  if (lead.kind === "done") planRows.reverse();

  const shownIds = new Set(planRows.flatMap((row) => (row.kind === "plan" ? [row.plan.id] : [])));
  const frees = new Map<string, WidgetRow>();
  for (const row of pool) {
    if (row.kind === "free" && shownIds.has(row.before) && fits(H.free)) {
      frees.set(row.before, row);
      take(H.free);
    }
  }
  let earlier: Plan | null = null;
  if (lead.kind === "now" || lead.kind === "free") {
    const ended = day.timed.filter((plan) => endOf(plan) <= now.getTime());
    const last = ended[ended.length - 1];
    if (last !== undefined && fits(H.row + H.section)) {
      earlier = last;
      take(H.row + H.section);
    }
  }

  for (const task of pending.slice(dueTasks.length, MAX_DUE)) {
    if (!fits(H.dueRow)) break;
    dueTasks.push(task);
    take(H.dueRow);
  }

  const rows = planRows.flatMap((row) => {
    const free = row.kind === "plan" ? frees.get(row.plan.id) : undefined;
    return free === undefined ? [row] : [free, row];
  });

  return { allDay: day.allDay, earlier, lead, compact, rows, dueTasks, dueShown };
}

/** One line recapping a finished day: "4 plans · 2 attended"; declined plans do not count. */
export function dayRecap(plans: Plan[]): string {
  const kept = plans.filter((plan) => plan.rsvp !== "no");
  if (kept.length === 0) return "";
  const attended = kept.filter((plan) => plan.attended === true).length;
  return `${kept.length} ${kept.length === 1 ? "plan" : "plans"}${attended === 0 ? "" : ` · ${attended} attended`}`;
}
