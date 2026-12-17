import { isReport, type ReportKind, type ThreadMessage, type WorkBlock } from "../../../types/hath";

/** What woke a block of work, read from its first entry, when no thread message sits directly above it. */
export type Wake = { kind: "reminder"; title: string | null } | { kind: "agent"; from: string } | { kind: "report"; report: ReportKind; content: string };

/**
 * Why the agent started working: a reminder firing, another agent's message, or one of Hath's reports, as the block's first entry. A block
 * directly under Ankur's own message was woken by it (`afterUser`), and one whose first entries are on an older page is not known yet; both are null.
 */
export function wakeOf(block: WorkBlock, afterUser: boolean): Wake | null {
  const first = block.entries[0];
  if (afterUser || first === undefined || first.ord !== 0 || first.type !== "message") {
    return null;
  }
  const message: ThreadMessage = first.message;
  if (message.kind === "reminder") {
    return { kind: "reminder", title: cleanTitle(message.reminder_title) };
  }
  if (isReport(message.kind)) {
    return { kind: "report", report: message.kind, content: message.content };
  }
  return message.from_agent_id === null ? null : { kind: "agent", from: message.from_agent_id };
}

function cleanTitle(title: string | null | undefined): string | null {
  const plain = title?.trim() ?? "";
  return plain === "" ? null : plain;
}

/** The reminder marker's words: its title, or "Reminder" when it has none. */
export function reminderWords(wake: Extract<Wake, { kind: "reminder" }>): string {
  return wake.title ?? "Reminder";
}

/** What each of hath's reports is called in the thread, in plain words. */
export const REPORT_WORDS: Record<ReportKind, string> = {
  helper_result: "Helper reported",
  tool_result: "Tool result",
  watch: "Wait timed out",
  failure: "Stopped",
};

/** The muted red a failure reads in: its words only, never a fill, badge or icon. */
export const FAILURE_TINT = { color: "color-mix(in srgb, var(--error) 62%, var(--ink-ghost))" } as const;

/** Whether a block's cause is a failure report. */
export const isFailureWake = (wake: Wake | null): boolean => wake?.kind === "report" && wake.report === "failure";

/** The reason a failure report gives, cut to its first line (the whole of it is in the block, under its pill). */
export function failureReason(content: string): string {
  const line = content.split("\n")[0]!.trim();
  return line.length > 120 ? `${line.slice(0, 119).trimEnd()}…` : line;
}

/**
 * The words of the cause line that sits directly above a block's pill, and only there: a reminder's title ("Pay rent"), "Woken by
 * statement-helper" for another agent's message, "Helper reported" or "Wait timed out" for Hath's reports, and "Stopped: <reason>" for a failure. Null when nothing needs saying: the block
 * follows Ankur's own message, which is its own cause, or its start is not read yet. See "Wake-cause line" in the README.
 */
export function wakeHeader(wake: Wake | null): string | null {
  if (wake === null) return null;
  if (wake.kind === "report") {
    return wake.report === "failure" ? `${REPORT_WORDS.failure}: ${failureReason(wake.content)}` : REPORT_WORDS[wake.report];
  }
  return wake.kind === "reminder" ? reminderWords(wake) : `Woken by ${wake.from}`;
}
