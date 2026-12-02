import type { LogRecord } from "../../../types/hath";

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
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > TARGET_MAX ? `${oneLine.slice(0, TARGET_MAX - 1)}…` : oneLine;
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
