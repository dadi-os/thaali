import type { LogRecord, RunEntry, RunUsage } from "../../../types/hath";

/** Input keys that name what a tool call acts on, most telling first. */
const TARGET_KEYS = ["url", "path", "file_path", "id", "to", "to_agent_id", "query", "command", "name", "instruction", "message", "content"];

/** The longest a call's target is drawn before it is cut, in characters. */
const TARGET_MAX = 72;

/** What a tool call acts on, read from its input: the first of the well-known keys with text, else the first text value, else empty. */
export function callTarget(input: unknown): string {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return "";
  }
  const fields = input as Record<string, unknown>;
  const key = TARGET_KEYS.find((candidate) => typeof fields[candidate] === "string" && fields[candidate] !== "");
  const text = key === undefined ? Object.values(fields).find((value): value is string => typeof value === "string" && value !== "") : (fields[key] as string);
  if (text === undefined) {
    return "";
  }
  return middleCut(text.replace(/\s+/g, " ").trim(), TARGET_MAX);
}

/** Text cut to `max` characters in its middle, so a path or URL keeps both its start and its name: `Marketing/…/X Plan.md`. */
export function middleCut(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const head = Math.ceil((max - 1) * 0.55);
  return `${text.slice(0, head)}…${text.slice(text.length - (max - 1 - head))}`;
}

/**
 * A tool input or result as display text: structures and JSON text indented, any other text as it is.
 * A result cut at the server cap may be unfinished JSON; it is shown as received.
 */
export function prettyJson(value: unknown): string {
  if (typeof value !== "string") {
    return JSON.stringify(value, null, 2);
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return value;
  }
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return value;
  }
}

/** The text of a raw `tool_result` log row: its `content` when it has text, else the whole payload as JSON. */
export function rawContent(log: Pick<LogRecord, "payload">): string {
  const { content } = log.payload;
  return typeof content === "string" ? content : JSON.stringify(log.payload, null, 2);
}

/** A token count, short: `640`, `2.4k`, `24k`, `1.2M`. */
export function compactTokens(count: number): string {
  if (count < 1000) {
    return String(count);
  }
  if (count < 999_500) {
    const thousands = count / 1000;
    return thousands < 9.95 ? `${thousands.toFixed(1).replace(/\.0$/, "")}k` : `${Math.round(thousands)}k`;
  }
  const millions = count / 1_000_000;
  return millions < 9.95 ? `${millions.toFixed(1).replace(/\.0$/, "")}M` : `${Math.round(millions)}M`;
}

/**
 * Every token a run's model calls processed: what they read fresh, read from cache and wrote to cache, and what they wrote.
 * It is the run's whole volume, the figure the provider counts, so one run reads against another the way their usage does.
 */
export function runTokens(usage: RunUsage): number {
  return usage.input_tokens + usage.output_tokens + usage.cache_write + usage.cache_read;
}

/** How long a run took, in the thread's words: `40s`, `3 min`, `1 h 5 min`. */
export function runSpanWords(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** One argument of a tool call as its opened row lists it: the key, the value as text, and whether that text is structure (JSON). */
export type InputField = { key: string; value: string; structured: boolean };

/** A tool call's input as key and value rows, in its own order; null when it is not an object of fields (draw it as JSON). */
export function inputFields(input: unknown): InputField[] | null {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }
  return Object.entries(input as Record<string, unknown>).map(([key, value]) =>
    value !== null && typeof value === "object" ? { key, value: JSON.stringify(value, null, 2), structured: true } : { key, value: String(value), structured: false },
  );
}

/** The tool that ends an agent's turn: the end marker of its calls, not work, so the thread neither draws nor counts it. */
export const YIELD_TOOL = "yield";

/** How many of a run's logged tool calls were `yield`, from its loaded entries. */
export function yieldCalls(entries: RunEntry[]): number {
  return entries.reduce((sum, entry) => sum + (entry.type === "turn" ? entry.calls.filter((call) => call.name === YIELD_TOOL && call.result !== null).length : 0), 0);
}
