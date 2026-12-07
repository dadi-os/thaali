import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { isMeshOnline, planner } from "../../shared/api";
import { StateView } from "../../shared/states/ModuleState";
import { Icon } from "../../shared/ui/Icon";
import { Skeleton } from "../../shared/ui/Skeleton";
import { Truncate } from "../../shared/ui/Truncate";
import { useConnection } from "../../shared/hooks/useConnection";
import { useModuleState } from "../../shared/hooks/useModuleState";
import { formatClock } from "../../shared/lib/ux/time";
import { EASE, FADE, SLOWER_S } from "../../shared/motion";
import { tileNotice } from "../home/notice";
import { Tile, type TileGeometry } from "../home/Tile";
import { useContextActions } from "../../shared/interaction/contextMenu";
import type { Plan, Task } from "../../types/planner";
import { meetingLink } from "./meeting";
import { factsTitle, placeLine, planFacts } from "./planFacts";
import { keptBy } from "./plans";
import { useOwnerAgent } from "./taskActions";
import { usePlanActions } from "./planActions";
import { useTaskActions } from "./taskActions";
import { useTaskTick } from "./useTaskTick";
import { addDays, dateKey, startOfDay } from "./dates";
import { dayTasksKey } from "./tasks";
import { HATCH, planLook } from "./planLook";
import { coarse, dayWord, duration } from "./phrases";
import { nextPlanId, timeState } from "./timeState";
import { dayRecap, dueOf, fitWidget, H, widgetDay, type Due, type Lead, type WidgetLayout } from "./widget";

/** How often the widget re-reads the clock: the words move each minute, the progress line moves continuously. */
const TICK_MS = 60_000;
/** Width of the time column: "10:20 AM" in 13 px tabular figures. */
const TIME_COL = 64;
/** A row arriving, leaving or moving up as the day advances: a slow glide, never a jump. */
const GLIDE = { ...FADE, layout: "position" as const, transition: { ...FADE.transition, layout: { duration: SLOWER_S, ease: EASE } } };

function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** "10:20 AM – 11:40 AM", naming the day of an end or a start on another day: "11:30 PM yesterday – 12:45 AM". */
function rangeOf(plan: Plan, now: Date): string {
  const today = startOfDay(now).getTime();
  const on = (iso: string) => {
    const at = new Date(iso);
    return startOfDay(at).getTime() === today ? formatClock(iso) : `${formatClock(iso)} ${dayWord(at, now)}`;
  };
  return `${on(plan.start_at)} – ${on(plan.end_at!)}`;
}

function VideoMark({ plan }: { plan: Plan }) {
  return meetingLink(plan) === null ? null : (
    <span role="img" aria-label="Video call" title="Video call" className="flex flex-none text-ink-muted">
      <Icon name="video" size={13} />
    </span>
  );
}

/**
 * A line that fills from a start to an end instant. It runs as one linear CSS animation set up when it mounts (a negative
 * delay places it at now), so it moves continuously without the minute tick restarting it; under Reduced Motion the
 * animation is off and the inline scale, re-read each minute, holds it still at the minute.
 */
function Progress({ from, to, now }: { from: number; to: number; now: Date }) {
  const [mounted] = useState(() => Date.now());
  const span = Math.max(1, to - from);
  const fraction = Math.min(1, Math.max(0, (now.getTime() - from) / span));
  return (
    <span aria-hidden="true" className="planner-progress">
      <span className="planner-progress__fill" style={{ transform: `scaleX(${fraction})`, animationDuration: `${span}ms`, animationDelay: `${from - mounted}ms` }} />
    </span>
  );
}

/** The live mark beside the lead: a sage dot with a ring that breathes out while a plan is on, an open ring while free. */
function LiveDot({ on }: { on: boolean }) {
  return <span aria-hidden="true" className={`planner-live ${on ? "planner-live--on" : ""}`} />;
}

type LeadProps = { lead: Lead; now: Date; plans: Plan[]; wide: boolean; compact: boolean };

/** What is happening now: the plan on now with the time left, or the free stretch to the next plan, or how the day stands. */
function LeadBlock({ lead, now, plans, wide, compact }: LeadProps) {
  const actionsFor = usePlanActions();
  const agent = useOwnerAgent(lead.kind === "now" ? lead.plan.owner : "manual");
  const subject = lead.kind === "now" ? lead.plan : lead.kind === "free" ? lead.next : null;
  const context = useContextActions(() => (subject === null ? [] : actionsFor(subject)));
  let label: string;
  let title: ReactNode;
  let right: string | null = null;
  let detail: ReactNode;
  let progress: ReactNode = null;
  if (lead.kind === "now") {
    const { plan } = lead;
    const place = placeLine(plan);
    label = "Now";
    title = (
      <>
        <Truncate text={plan.title} className="text-[17px] leading-[26px] font-semibold tracking-[-0.015em]" />
        <VideoMark plan={plan} />
      </>
    );
    right = `${duration(Date.parse(plan.end_at!) - now.getTime())} left`;
    detail = [rangeOf(plan, now), wide ? place : null, wide ? (agent?.name ?? keptBy(plan.owner)) : null].filter((part) => part !== null).join(" · ");
    progress = <Progress key={plan.id} from={Date.parse(plan.start_at)} to={Date.parse(plan.end_at!)} now={now} />;
  } else if (lead.kind === "free") {
    const { next, since } = lead;
    const left = Date.parse(next.start_at) - now.getTime();
    label = since === null ? "Up next" : "Free";
    title = <Truncate text={since === null ? next.title : `Until ${formatClock(next.start_at)}`} className="text-[17px] leading-[26px] font-semibold tracking-[-0.015em]" />;
    right = since === null ? `in ${coarse(left)}` : duration(left);
    detail = since === null ? rangeOf(next, now) : `then ${next.title}`;
    progress = since === null ? null : <Progress key={`${since}-${next.id}`} from={since} to={Date.parse(next.start_at)} now={now} />;
  } else if (lead.kind === "done") {
    label = "Today";
    title = <span className="text-[17px] leading-[26px] font-semibold tracking-[-0.015em]">Done for today</span>;
    detail = dayRecap(plans);
  } else {
    label = "Today";
    title = <span className="text-[17px] leading-[26px] font-semibold tracking-[-0.015em]">Nothing planned</span>;
    detail = "A free day";
  }
  return (
    <div {...(subject === null ? {} : { ...context, tabIndex: 0, "data-plan": subject.id })} className={`planner-lead ui-trans flex flex-none flex-col ${progress === null || compact ? "" : "planner-lead--live"}`} style={{ height: progress === null ? H.leadQuiet : compact ? H.leadCompact : H.lead }}>
      <span className="ui-label flex items-center gap-2">
        {lead.kind === "now" || lead.kind === "free" ? <LiveDot on={lead.kind === "now"} /> : null}
        {label}
      </span>
      <span className="mt-1.5 flex min-w-0 items-baseline gap-3">
        <span className="flex min-w-0 flex-1 items-center gap-2">{title}</span>
        {right === null ? null : <span className="flex-none text-[14px] text-sage-text tabular-nums">{right}</span>}
      </span>
      <Truncate text={typeof detail === "string" ? detail : ""} className="text-[13px] leading-5 text-ink-muted tabular-nums" />
      {progress}
    </div>
  );
}

type PlanLineProps = { plan: Plan; now: Date; nextId: string | null; wide: boolean };

/** One plan after the lead (or the one that just ended, receding): its start, its title and the one fact that matters for it. */
export function PlanLine({ plan, now, nextId, wide }: PlanLineProps) {
  const actionsFor = usePlanActions();
  const context = useContextActions(() => actionsFor(plan));
  const state = timeState(plan, now, nextId);
  const look = planLook(plan, state);
  const recedes = (state === "past" && look.kind !== "unanswered") || look.kind === "declined";
  const tinted = look.kind === "attended" || look.kind === "missed" || look.kind === "declined";
  let fact: ReactNode = null;
  if (look.kind === "declined") fact = <span className="text-ink-ghost">{look.caption}</span>;
  else if (look.kind === "attended")
    fact = (
      <span className="flex items-center gap-1 text-sage-text">
        <Icon name="check" size={12} />
        Attended
      </span>
    );
  else if (look.kind === "missed") fact = <span style={{ color: "var(--late-ink)" }}>Didn’t attend</span>;
  else if (state === "now") fact = <span className="text-sage-text">Now</span>;
  else if (state === "next") fact = <span className="text-sage-text tabular-nums">{`in ${coarse(Date.parse(plan.start_at) - now.getTime())}`}</span>;
  const startsEarlier = Date.parse(plan.start_at) < startOfDay(now).getTime();
  const agent = useOwnerAgent(plan.owner);
  const facts = planFacts(plan, agent?.name ?? keptBy(plan.owner));
  const where = wide && state !== "past" ? placeLine(plan) : null;
  return (
    <div data-plan={plan.id} data-look={look.kind} title={facts.length === 0 ? undefined : `${plan.title} · ${factsTitle(facts)}`} tabIndex={0} {...context} className={`planner-line ui-trans ui-hover-fill flex flex-none items-center gap-3 rounded-[10px] px-3 ${recedes ? "opacity-55" : ""}`} style={{ height: H.row, ...(tinted ? { background: look.hatched ? `${HATCH}, ${look.fill}` : look.fill } : {}) }}>
      <span className="flex-none text-[13px] text-ink-muted tabular-nums" style={{ width: TIME_COL }}>
        {startsEarlier ? "Overnight" : formatClock(plan.start_at)}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <Truncate text={plan.title} className={`text-[15px] ${state === "past" ? "" : "font-medium"}`} />
        <VideoMark plan={plan} />
      </span>
      {where === null ? null : <span className="max-w-[48%] flex-none truncate text-[13px] text-ink-muted">{where}</span>}
      {fact === null ? null : <span className="max-w-[45%] flex-none truncate text-right text-[13px]">{fact}</span>}
    </div>
  );
}

/**
 * One line of the due block on the plans' grid: when it closes (or Past due) where a plan's start goes, then its title. Several
 * past-due tasks share one line naming the oldest close; right-click offers Show in Planner, where each task has its own actions.
 * A single task is ticked or messaged from right-click.
 */
function DueLine({ task, pastDue, now }: { task: Task; pastDue: number; now: Date }) {
  const tick = useTaskTick();
  const actionsFor = useTaskActions(tick);
  const navigate = useNavigate();
  const late = task.past_due || (task.closes_at !== null && Date.parse(task.closes_at) < startOfDay(now).getTime());
  const batch = late && pastDue > 1;
  const context = useContextActions(() => (batch ? [{ id: "open-planner", label: "Show in Planner", detail: "Tick or message each past-due task there", icon: "list", run: () => navigate("/planner?view=day") }] : actionsFor(task)));
  const title = batch ? `${pastDue} tasks, the oldest due ${dayWord(new Date(task.closes_at!), now)}` : task.title;
  return (
    <div tabIndex={0} {...context} className="planner-line ui-trans ui-hover-fill flex flex-none items-center gap-3 rounded-[10px] px-3" style={{ height: H.dueRow }}>
      <span className={`flex-none text-[13px] tabular-nums ${late ? "font-medium text-[var(--late-ink)]" : "text-ink-muted"}`} style={{ width: TIME_COL }}>
        {late ? "Past due" : formatClock(task.closes_at!)}
      </span>
      <Truncate text={title} className="min-w-0 flex-1 text-[14px]" />
    </div>
  );
}

type BodyProps = { layout: WidgetLayout; due: Due | "failed" | null; plans: Plan[]; now: Date; geometry: TileGeometry };

/** The tile's body: the all-day line, the plan that just ended, the lead, the plans after it, and what is due at the foot. */
function Body({ layout, due, plans, now, geometry }: BodyProps) {
  const wide = geometry.iw >= 420;
  const nextId = nextPlanId(plans, now);
  const known = due === null || due === "failed" ? null : due;
  const doneAll = known !== null && known.totalToday > 0 && known.today.length === 0 && known.pastDue.length === 0;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {layout.allDay.length > 0 ? (
        <div className="flex flex-none items-center gap-3 px-3 text-[13px]" style={{ height: H.allDay }}>
          <span className="flex-none text-ink-muted" style={{ width: TIME_COL }}>
            All day
          </span>
          <Truncate text={layout.allDay.map((plan) => plan.title).join(" · ")} className="min-w-0 flex-1 font-medium text-ink" />
        </div>
      ) : null}
      <AnimatePresence initial={false} mode="popLayout">
        {layout.earlier === null ? null : (
          <motion.div key={layout.earlier.id} {...GLIDE} style={{ marginBottom: H.section }}>
            <PlanLine plan={layout.earlier} now={now} nextId={nextId} wide={wide} />
          </motion.div>
        )}
        <motion.div key={`lead-${layout.lead.kind}-${layout.lead.kind === "now" ? layout.lead.plan.id : layout.lead.kind === "free" ? layout.lead.next.id : ""}`} {...GLIDE}>
          <LeadBlock lead={layout.lead} now={now} plans={plans} wide={wide} compact={layout.compact} />
        </motion.div>
        {layout.rows.map((row, i) => (
          <motion.div key={row.plan.id} {...GLIDE} style={i === 0 ? { marginTop: H.section } : undefined}>
            <PlanLine plan={row.plan} now={now} nextId={nextId} wide={wide} />
          </motion.div>
        ))}
      </AnimatePresence>
      {layout.dueShown ? (
        <div className="mt-auto flex flex-none flex-col" style={{ paddingTop: H.section }}>
          <div className="flex items-center justify-between gap-3 px-3" style={{ height: H.dueHead }}>
            <span className="ui-label" style={known !== null && known.pastDue.length > 0 ? { color: "var(--late-ink)" } : undefined}>
              Due
            </span>
            {known !== null && known.totalToday > 0 ? <span className="text-[13px] text-ink-muted tabular-nums">{`${known.doneToday} of ${known.totalToday} done today`}</span> : null}
          </div>
          {due === "failed" ? (
            <div role="alert" className="flex flex-none items-center gap-3 px-3 text-[14px] text-error" style={{ height: H.dueRow }}>
              <span className="flex flex-none" style={{ width: TIME_COL }}>
                <Icon name="alert" size={14} />
              </span>
              <Truncate text="Today’s tasks didn’t load · POST /planner/tasks" className="min-w-0 flex-1" />
            </div>
          ) : doneAll ? (
            <div className="flex flex-none items-center gap-3 px-3 text-[14px] text-sage-text" style={{ height: H.dueRow }}>
              <span className="flex flex-none" style={{ width: TIME_COL }}>
                <Icon name="check" size={14} />
              </span>
              All of today’s tasks are done
            </div>
          ) : (
            layout.dueTasks.map((task) => <DueLine key={task.id} task={task} pastDue={known?.pastDue.length ?? 0} now={now} />)
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Home's Planner widget. It answers at a glance what is happening now, what is next and whether anything is due, with
 * nothing behind a control: a lead (the plan on now with the time left and a line that fills as it runs, or the free
 * stretch before the next plan), the next few plans, the plan that just ended receding
 * above, and what is due at the foot. How much of each it shows is fitted to the tile's height (see `fitWidget`); the
 * Planner page holds the rest. Right-click a plan for its actions, a due task to tick it. The tile opens the Day view.
 */
export function PlannerWidget({ order }: { order: number }) {
  const { state: connection } = useConnection();
  const now = useNow(TICK_MS);
  const today = startOfDay(now);
  const online = isMeshOnline(connection);
  const query = useQuery({
    queryKey: ["yaad", "planner", "plans", "tile", dateKey(today)],
    queryFn: async () => (await planner.plans({ from: today.toISOString(), to: addDays(today, 1).toISOString() })).items,
    enabled: online,
  });
  const tasks = useQuery({ queryKey: dayTasksKey(today), queryFn: async () => (await planner.tasks({ on: dateKey(today) })).items, enabled: online });
  const state = useModuleState(query, () => false);
  const day = state.kind === "ready" ? widgetDay(state.data, today) : { timed: [], allDay: [] };
  const due = tasks.data !== undefined ? dueOf(tasks.data, today) : tasks.isError ? ("failed" as const) : null;
  const left = day.timed.filter((plan) => plan.rsvp !== "no" && Date.parse(plan.end_at!) > now.getTime()).length;
  const kept = day.timed.filter((plan) => plan.rsvp !== "no").length;
  const empty = day.timed.length === 0 && day.allDay.length === 0 && due !== "failed" && (due === null || (due.pastDue.length === 0 && due.totalToday === 0));
  return (
    <Tile
      area="planner"
      title="Planner"
      to="/planner?view=day"
      order={order}
      summary={state.kind !== "ready" || kept === 0 ? undefined : left === 0 ? `${kept} ${kept === 1 ? "plan" : "plans"} today` : `${left} of ${kept} left today`}
      loading={state.kind === "loading"}
      notice={tileNotice(state, { name: "Yaad", request: "POST /planner/plans", empty: ["No plans today", "Plans appear here as agents schedule them."] }, () => void query.refetch())}
      skeleton={(g) => (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex flex-none flex-col gap-2.5" style={{ height: H.lead }}>
            <Skeleton width={56} height={12} />
            <Skeleton width="62%" height={22} />
            <Skeleton width="40%" height={14} />
          </div>
          {Array.from({ length: Math.max(1, Math.min(4, Math.floor((g.bh - H.lead - H.section) / H.row))) }, (_, i) => (
            <div key={i} className="flex flex-none items-center gap-3" style={{ height: H.row, marginTop: i === 0 ? H.section : 0 }}>
              <Skeleton width={TIME_COL - 8} height={13} />
              <Skeleton width={`${58 - (i % 3) * 12}%`} height={15} />
            </div>
          ))}
        </div>
      )}
    >
      {(g) =>
        empty ? (
          <StateView dense={g.bh < 220} kind="empty" title="No plans today" detail="Plans appear here as agents schedule them." />
        ) : (
          <Body layout={fitWidget(day, due, now, g.bh)} due={due} plans={day.timed} now={now} geometry={g} />
        )
      }
    </Tile>
  );
}
