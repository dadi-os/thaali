/**
 * What Ankur did while he controlled a helper's terminal, kept as the summary the helper is handed when he returns
 * it: the commands he ran, which are the point of it.
 */

/** One thing Ankur did in a terminal, as the pane's key handler sees it. */
export type TerminalActivity =
  | { type: "text"; text: string }
  | { type: "enter" }
  | { type: "backspace" }
  /** A key or chord by name, such as `Ctrl-C` or `Up`. */
  | { type: "key"; name: string };

/** A running record of what Ankur did, from which the hand-back summary is written. */
export type Activity<E> = {
  record: (event: E) => void;
  /** The summary of everything recorded since the last reset, as the helper is told it. */
  summary: () => string;
  /** Forgets everything recorded: a takeover starts from nothing. */
  reset: () => void;
};

/** Longest command, in characters, the terminal summary quotes in full. */
const COMMAND_CHARS = 200;
/** Most commands and keys the terminal summary lists before it counts the rest. */
const TERMINAL_ITEMS = 30;

/** The fields of a keyboard event that name a key for a summary. */
type KeyFields = { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean };

/** A key as the summaries name it: `Up` for ArrowUp, `Ctrl-C` for Ctrl+c, `Shift-Tab`; the text of a printable key is never named. */
export function keyName({ key, ctrlKey, altKey, metaKey }: KeyFields, shiftKey = false): string {
  const base = key.startsWith("Arrow") ? key.slice(5) : key === " " ? "Space" : key.length === 1 ? key.toUpperCase() : key;
  const prefix = `${ctrlKey ? "Ctrl-" : ""}${altKey ? "Alt-" : ""}${metaKey ? "Cmd-" : ""}${shiftKey && key.length > 1 ? "Shift-" : ""}`;
  return `${prefix}${base}`;
}

/** A command or a key, in the order Ankur did it. */
type TerminalItem = { kind: "command"; text: string } | { kind: "key"; name: string };

/** A command as the summary quotes it: cut at {@link COMMAND_CHARS} characters. */
function quoted(command: string): string {
  const chars = [...command];
  return `\`${chars.length > COMMAND_CHARS ? `${chars.slice(0, COMMAND_CHARS).join("")}…` : command}\``;
}

/**
 * The record of a terminal takeover: each line he typed and ran, split at Enter, with the keys he pressed by name between
 * them. Backspace edits the line being typed; Ctrl-C and Ctrl-U drop it. Text typed and not yet run is reported as such.
 * Keys that only move the cursor are not recorded.
 */
export function createTerminalActivity(): Activity<TerminalActivity> {
  let items: TerminalItem[] = [];
  let line = "";
  function run(): void {
    const command = line.trim();
    items.push(command === "" ? { kind: "key", name: "Enter" } : { kind: "command", text: command });
    line = "";
  }
  return {
    record(event) {
      if (event.type === "text") {
        for (const ch of event.text.replace(/\r\n?/g, "\n")) {
          if (ch === "\n") {
            run();
          } else {
            line += ch;
          }
        }
      } else if (event.type === "enter") {
        run();
      } else if (event.type === "backspace") {
        line = [...line].slice(0, -1).join("");
      } else {
        items.push({ kind: "key", name: event.name });
        if (event.name === "Ctrl-C" || event.name === "Ctrl-U") {
          line = "";
        }
      }
    },
    summary() {
      const shown = items.slice(0, TERMINAL_ITEMS).map((item) => (item.kind === "command" ? quoted(item.text) : item.name));
      if (items.length > TERMINAL_ITEMS) {
        shown.push(`and ${items.length - TERMINAL_ITEMS} more`);
      }
      const pending = line.trim() === "" ? null : `typed ${quoted(line.trim())} without running it`;
      if (shown.length === 0 && pending === null) {
        return "Ankur took over this terminal but typed nothing.";
      }
      const ran = shown.length === 0 ? "" : ` and ran: ${shown.join(", ")}`;
      if (pending === null) {
        return `Ankur took over this terminal${ran}.`;
      }
      return shown.length === 0 ? `Ankur took over this terminal and ${pending}.` : `Ankur took over this terminal${ran}, then ${pending}.`;
    },
    reset() {
      items = [];
      line = "";
    },
  };
}
