import type { ThreadMessage, WorkBlock } from "../../../types/hath";

/** What woke a block of work, read from its first entry, when no thread message sits directly above it. */
export type Wake = { kind: "reminder"; title: string | null } | { kind: "agent"; from: string } | { kind: "notice" };

/**
 * Why the agent started working: a reminder firing, another agent's message, or Hath's notice, as the block's first entry. A block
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
  if (message.kind === "notice") {
    return { kind: "notice" };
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

/**
 * The words of the cause line that sits directly above a block's pill, and only there: a reminder's title ("Pay rent"), "Woken by
 * statement-helper" for another agent's message, "Woken by Hath" for Hath's notice. Null when nothing needs saying: the block
 * follows Ankur's own message, which is its own cause, or its start is not read yet. See "Wake-cause line" in the README.
 */
export function wakeHeader(wake: Wake | null): string | null {
  if (wake === null) return null;
  return wake.kind === "reminder" ? reminderWords(wake) : wake.kind === "agent" ? `Woken by ${wake.from}` : "Woken by Hath";
}
