/** Local calendar helpers. Weeks start Monday. */

/** Minutes on the local clock, independent of elapsed time across a daylight saving change. */
export function wallMinutes(at: Date): number {
  return at.getHours() * 60 + at.getMinutes() + at.getSeconds() / 60;
}

/** Local midnight for `d`. */
export function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

/** Local end-of-day (23:59:59.999) for `d`. */
export function endOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(23, 59, 59, 999);
  return out;
}

/** Add `n` calendar days (local). */
export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

/** Monday 00:00 of the week containing `d`. */
export function startOfWeek(d: Date): Date {
  const day = startOfDay(d);
  const weekday = (day.getDay() + 6) % 7;
  return addDays(day, -weekday);
}

/** First day of the month containing `d`. */
export function startOfMonth(d: Date): Date {
  return startOfDay(new Date(d.getFullYear(), d.getMonth(), 1));
}

/** Last moment of the month containing `d`. */
export function endOfMonth(d: Date): Date {
  return endOfDay(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

/** True when `a` and `b` fall on the same local calendar day. */
export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** True when `a` and `b` fall in the same local calendar month. */
export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

/** Seven local days Mon–Sun for the week containing `anchor`. */
export function weekDays(anchor: Date): Date[] {
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** ISO bounds for Yaad `occurred_from` / `occurred_to` queries. */
export function toIsoBounds(from: Date, to: Date): {
  occurred_from: string;
  occurred_to: string;
} {
  return {
    occurred_from: from.toISOString(),
    occurred_to: to.toISOString(),
  };
}

/** Compact local day (e.g. "Fri, Oct 3"). */
export function formatDayShort(d: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);
}

/** Countdown from `now` to a later `at`: "in 12m", "in 2h 10m", then whole days. */
export function formatUntil(now: Date, at: Date): string {
  const minutes = Math.max(0, Math.round((at.getTime() - now.getTime()) / 60_000));
  if (minutes < 60) {
    return `in ${minutes}m`;
  }
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `in ${h}h` : `in ${h}h ${m}m`;
  }
  const days = Math.round((startOfDay(at).getTime() - startOfDay(now).getTime()) / 86_400_000);
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(days, "day");
}
/** The local calendar date of `d` as `YYYY-MM-DD`, the form Yaad's task requests and `opens_on` use. */
export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The local midnight a `YYYY-MM-DD` key names; throws on anything else. */
export function parseDateKey(key: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (match === null) {
    throw new Error(`Invalid date ${key}`);
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}
