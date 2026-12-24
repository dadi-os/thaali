/**
 * What Ankur typed into a helper's shell while he had it, kept as the summary the helper is handed when he hands it back: the commands he ran, which are the point of it.
 */

/** Longest command, in characters, the summary quotes in full. */
const COMMAND_CHARS = 200;
/** Most commands and keys the summary lists before it counts the rest. */
const ITEMS = 30;

/** A command or a key, in the order Ankur did it. */
type Item = { kind: "command"; text: string } | { kind: "key"; name: string };

/** A running record of what was typed, from which the hand-back summary is written. */
export type Activity = {
  /** Takes what the terminal sent the shell: printable text, Enter (CR), Backspace (DEL), control characters and escape sequences. */
  typed: (data: string) => void;
  /** The summary of everything recorded since the last reset, as the helper is told it. */
  summary: () => string;
  /** Forgets everything recorded: a takeover starts from nothing. */
  reset: () => void;
};

/** Escape sequences worth naming: history recall. The other cursor keys only move within the line and are not recorded. */
const NAMED_SEQUENCES: Record<string, string> = { "\x1b[A": "Up", "\x1b[B": "Down", "\x1b[Z": "Shift-Tab" };

/** A command as the summary quotes it: cut at {@link COMMAND_CHARS} characters. */
function quoted(command: string): string {
  const chars = [...command];
  return `\`${chars.length > COMMAND_CHARS ? `${chars.slice(0, COMMAND_CHARS).join("")}…` : command}\``;
}

/** The control character `char` as a key name: `Ctrl-C` for 0x03. */
function controlName(char: string): string {
  return `Ctrl-${String.fromCharCode(char.charCodeAt(0) + 64)}`;
}

/**
 * The record of a takeover: each line typed and run, split at Enter, with the keys pressed by name between them. Backspace edits the line being typed;
 * Ctrl-C and Ctrl-U drop it. Text typed and not yet run is reported as such. Keys that only move the cursor are not recorded.
 */
export function createTerminalActivity(): Activity {
  let items: Item[] = [];
  let line = "";
  const run = () => {
    const command = line.trim();
    items.push(command === "" ? { kind: "key", name: "Enter" } : { kind: "command", text: command });
    line = "";
  };
  return {
    typed(data) {
      for (let at = 0; at < data.length; at += 1) {
        const char = data[at]!;
        if (char === "\x1b") {
          const sequence = Object.keys(NAMED_SEQUENCES).find((known) => data.startsWith(known, at));
          if (sequence !== undefined) {
            items.push({ kind: "key", name: NAMED_SEQUENCES[sequence]! });
            at += sequence.length - 1;
          } else {
            const csi = /^\x1b\[[0-9;?]*[ -/]*[@-~]|^\x1b[^[]/.exec(data.slice(at));
            at += (csi === null ? 1 : csi[0].length) - 1;
          }
        } else if (char === "\r" || char === "\n") {
          if (char === "\n" && data[at - 1] === "\r") {
            continue;
          }
          run();
        } else if (char === "\x7f" || char === "\b") {
          line = [...line].slice(0, -1).join("");
        } else if (char === "\t") {
          items.push({ kind: "key", name: "Tab" });
        } else if (char < " ") {
          const name = controlName(char);
          items.push({ kind: "key", name });
          if (name === "Ctrl-C" || name === "Ctrl-U") {
            line = "";
          }
        } else {
          line += char;
        }
      }
    },
    summary() {
      const shown = items.slice(0, ITEMS).map((item) => (item.kind === "command" ? quoted(item.text) : item.name));
      if (items.length > ITEMS) {
        shown.push(`and ${items.length - ITEMS} more`);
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
