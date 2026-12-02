import type { Recurrence, Reminder, Weekday } from "../../../types/hath";
import { formatClock, formatDay, formatRelativeAge } from "../../../shared/lib/ux/time";

const ORDER: readonly Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const NAME: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

/** A reminder's days in words: `Daily`, `Weekdays`, `Weekends`, or the named days in week order. */
export function daysLabel(days: Weekday[] | null): string {
  if (days === null || days.length === 0 || days.length === ORDER.length) {
    return "Daily";
  }
  const kept = ORDER.filter((day) => days.includes(day));
  if (kept.join() === "mon,tue,wed,thu,fri") {
    return "Weekdays";
  }
  if (kept.join() === "sat,sun") {
    return "Weekends";
  }
  return kept.map((day) => NAME[day]).join(", ");
}

/** A set time, `HH:MM` in the box's zone, with its AM or PM mark: `07:30` reads `7:30 AM`. */
export function timeLabel(at: string): string {
  const [hour, minute] = at.split(":").map(Number);
  if (hour === undefined || minute === undefined || Number.isNaN(hour) || Number.isNaN(minute)) {
    throw new Error(`a reminder time is HH:MM, got ${at}`);
  }
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

/** An interval in words: `20 min`, `2 h`, `1 h 30 min`. */
function spanLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** The day a cadence ends, short: `Dec 20`, with the year only when it is not this year's. */
function untilLabel(iso: string, now: number): string {
  const date = new Date(iso);
  const year = date.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year }).format(date);
}

/**
 * How a reminder repeats, in plain words: `Once`; `Daily 9:20 AM, 1:10 PM, 7:40 PM`; `Weekdays 8:00 AM`; `Every 20 min`
 * (with its days when it keeps to some, `3 runs` when it stops after a number, and `until Dec 20` when it ends on a day).
 */
export function recurrenceWords(recurrence: Recurrence | null, now = Date.now()): string {
  if (recurrence === null) {
    return "Once";
  }
  const limit = recurrence.max_runs === null ? "" : `, ${recurrence.max_runs} ${recurrence.max_runs === 1 ? "run" : "runs"}`;
  const runs = recurrence.until == null ? limit : `${limit}, until ${untilLabel(recurrence.until, now)}`;
  if (recurrence.every_minutes !== null) {
    const days = recurrence.days === null ? "" : ` on ${daysLabel(recurrence.days)}`;
    return `Every ${spanLabel(recurrence.every_minutes)}${days}${runs}`;
  }
  const times = (recurrence.at_local ?? []).map(timeLabel).join(", ");
  return times === "" ? `Repeats${runs}` : `${daysLabel(recurrence.days)} ${times}${runs}`;
}

/** When a reminder fires next, nearest first: `in 4h · Tue 8:00 PM` within a week, else with the date. */
export function nextRunWords(iso: string, now: number): string {
  const days = (Date.parse(iso) - now) / 86_400_000;
  const when = days < 6 ? `${new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(new Date(iso))} ${formatClock(iso)}` : `${formatDay(iso)}, ${formatClock(iso)}`;
  return `${formatRelativeAge(iso, now)} · ${when}`;
}

/** What a reminder is called: its title, else the first line of its note. */
export function reminderName(reminder: Pick<Reminder, "title" | "note">): string {
  return reminder.title ?? reminder.note.split("\n").find((line) => line.trim() !== "")?.trim() ?? "Reminder";
}

/** The reminders Ankur can still act on, next run first: an ended one has nothing left to fire or cancel. */
export function activeReminders(reminders: Reminder[]): Reminder[] {
  return reminders.filter((reminder) => reminder.active).sort((a, b) => Date.parse(a.next_run_at) - Date.parse(b.next_run_at));
}
