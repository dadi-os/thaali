import { describe, expect, it } from "vitest";
import type { Plan, Task } from "../../types/planner";
import { dayRecap, dueOf, fitWidget, H, leadOf, widgetDay, type WidgetLayout } from "./widget";

const day = new Date(2026, 10, 18);
const t = (h: number, m = 0) => new Date(2026, 10, 18, h, m).toISOString();
const at = (h: number, m = 0) => new Date(2026, 10, 18, h, m);

function plan(id: string, start: string, end: string | null, over: Partial<Plan> = {}): Plan {
  return { id, title: id, body: null, rsvp: "yes", start_at: start, end_at: end, all_day: false, time_zone: null, attended: null, place: null, hub: null, owner: "manual", notes: [], ...over };
}

function task(id: string, closes: string | null, over: Partial<Task> = {}): Task {
  return { id, title: id, body: null, opens_on: null, closes_at: closes, done: false, verified_at: null, created_at: t(0), updated_at: t(0), past_due: false, hub: null, owner: "manual", ...over };
}

const busy = Array.from({ length: 12 }, (_, i) => plan(`p${i}`, t(8 + i, 0), t(8 + i, 50)));
const ids = (layout: WidgetLayout) => layout.rows.map((row) => (row.kind === "plan" ? row.plan.id : `free:${row.minutes}`));

/** The px the drawn layout takes, as the component draws it. */
function height(layout: WidgetLayout): number {
  const live = layout.lead.kind === "now" || (layout.lead.kind === "free" && layout.lead.since !== null);
  let px = (live ? (layout.compact ? H.leadCompact : H.lead) : H.leadQuiet) + (layout.allDay.length > 0 ? H.allDay : 0);
  if (layout.earlier !== null) px += H.row + H.section;
  const plans = layout.rows.filter((row) => row.kind === "plan").length;
  px += plans * H.row + (plans > 0 ? H.section : 0) + (layout.rows.length - plans) * H.free;
  if (layout.dueShown) px += H.section + H.dueHead + Math.max(1, layout.dueTasks.length) * H.dueRow;
  return px;
}

describe("the widget's day", () => {
  it("keeps timed plans that overlap the day, and all-day plans once per title", () => {
    const yesterday = new Date(2026, 10, 17, 23, 0).toISOString();
    const plans = [plan("a", t(9), t(10)), plan("no-end", t(11), null), plan("night", yesterday, t(1)), plan("fair", t(0), t(23, 59), { all_day: true }), plan("fair-2", t(0), t(23, 59), { all_day: true, title: "fair" })];
    const out = widgetDay(plans, day);
    expect(out.timed.map((p) => p.id)).toEqual(["night", "a"]);
    expect(out.allDay.map((p) => p.id)).toEqual(["fair"]);
  });
});

describe("the lead", () => {
  it("is the plan on now, else the free stretch to the next plan, else a finished or empty day", () => {
    const plans = [plan("a", t(9), t(10)), plan("b", t(11), t(12))];
    expect(leadOf(plans, at(9, 30))).toEqual({ kind: "now", plan: plans[0] });
    expect(leadOf(plans, at(10, 30))).toEqual({ kind: "free", next: plans[1], since: Date.parse(t(10)) });
    expect(leadOf(plans, at(7))).toEqual({ kind: "free", next: plans[0], since: null });
    expect(leadOf(plans, at(13))).toEqual({ kind: "done" });
    expect(leadOf([], at(13))).toEqual({ kind: "nothing" });
  });

  it("is never a declined plan", () => {
    const plans = [plan("skip", t(9), t(10), { rsvp: "no" }), plan("b", t(11), t(12))];
    expect(leadOf(plans, at(9, 30))).toMatchObject({ kind: "free", next: { id: "b" } });
  });
});

describe("what is due", () => {
  it("splits past due, open today and today's done count; later closes are not due", () => {
    const tasks = [task("late", t(-30), { past_due: true }), task("today", t(17)), task("done", t(12), { done: true }), task("friday", new Date(2026, 10, 20, 17).toISOString()), task("someday", null)];
    const due = dueOf(tasks, day);
    expect(due.pastDue.map((x) => x.id)).toEqual(["late"]);
    expect(due.today.map((x) => x.id)).toEqual(["today"]);
    expect([due.doneToday, due.totalToday]).toEqual([1, 2]);
  });
});

describe("fitting the tile", () => {
  const due = dueOf([task("late", t(-30), { past_due: true }), task("old", t(-50), { past_due: true }), task("a", t(17)), task("b", t(18)), task("c", t(20))], day);

  it("never takes more height than the tile has, at any size or time", () => {
    for (const capacity of [120, 180, 240, 320, 420, 560, 800]) {
      for (const hour of [6, 9, 12, 13.5, 21]) {
        const now = at(Math.floor(hour), (hour % 1) * 60);
        const layout = fitWidget({ timed: busy, allDay: [] }, due, now, capacity);
        if (capacity >= H.lead + H.section + H.dueHead + 2 * H.dueRow) expect(height(layout)).toBeLessThanOrEqual(capacity);
      }
    }
  });

  it("names what is due before listing plans: the past-due line and the first task due today", () => {
    const layout = fitWidget({ timed: busy, allDay: [] }, due, at(12, 20), H.lead + H.section + H.dueHead + 2 * H.dueRow + H.section + H.row);
    expect(layout.dueTasks.map((x) => x.id)).toEqual(["old", "a"]);
    expect(ids(layout)).toEqual(["p5"]);
  });

  it("shows the plan on now and the next few, never the whole day, with nothing counted behind a control", () => {
    const layout = fitWidget({ timed: busy, allDay: [] }, null, at(12, 20), 2000);
    expect(layout.lead).toMatchObject({ kind: "now", plan: { id: "p4" } });
    expect(ids(layout)).toEqual(["p5", "p6", "p7", "p8", "p9"]);
    expect(layout.earlier?.id).toBe("p3");
  });

  it("names the free stretch between listed plans and between the lead and the first", () => {
    const plans = [plan("a", t(9), t(10)), plan("b", t(11), t(12)), plan("c", t(12, 10), t(13))];
    const layout = fitWidget({ timed: plans, allDay: [] }, null, at(9, 30), 600);
    expect(ids(layout)).toEqual(["free:60", "b", "c"]);
  });

  it("draws the lead without its wash when the tile is too short for it and what is due", () => {
    const short = fitWidget({ timed: busy, allDay: [] }, due, at(12, 20), H.leadCompact + H.section + H.dueHead + 2 * H.dueRow);
    expect(short.compact).toBe(true);
    expect(short.dueTasks).toHaveLength(2);
    expect(fitWidget({ timed: busy, allDay: [] }, due, at(12, 20), 600).compact).toBe(false);
  });

  it("recaps a finished day with its latest plans", () => {
    const layout = fitWidget({ timed: busy, allDay: [] }, null, at(22), H.leadQuiet + H.section + 3 * H.row);
    expect(layout.lead).toEqual({ kind: "done" });
    expect(ids(layout)).toEqual(["p9", "p10", "p11"]);
  });

  it("says the tasks failed to load in the due block", () => {
    const layout = fitWidget({ timed: busy, allDay: [] }, "failed", at(12, 20), 600);
    expect(layout.dueShown).toBe(true);
    expect(layout.dueTasks).toEqual([]);
  });
});

describe("day recap", () => {
  it("recaps what was planned and attended, leaving out declined plans", () => {
    const plans = [plan("a", t(9), t(10), { attended: true }), plan("b", t(11), t(12)), plan("c", t(13), t(14), { rsvp: "no" })];
    expect(dayRecap(plans)).toBe("2 plans · 1 attended");
    expect(dayRecap([plan("a", t(9), t(10))])).toBe("1 plan");
    expect(dayRecap([])).toBe("");
  });
});
