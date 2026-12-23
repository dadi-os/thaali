/** The "New workspace" row: a button at rest, a text field while a name is typed. */
export type NewRow = { mode: "idle" } | { mode: "typing"; text: string; hint: string | null };

/** What happens to the row: it is opened, the text changes, Enter is pressed, Escape is pressed, or focus or a press leaves it. */
export type NewRowEvent = { type: "open" } | { type: "type"; text: string } | { type: "submit" } | { type: "cancel" } | { type: "away" };

export const IDLE: NewRow = { mode: "idle" };

/** The hint shown when Enter is pressed over nothing. */
export const EMPTY_NAME_HINT = "Give it a name";

/**
 * The row's one step: its next state, and the name to create when Enter was pressed over a real one. An empty or blank name is refused with a hint and the field stays;
 * Escape and leaving the row both put it away, whatever was typed, so nothing is created by accident.
 */
export function stepNewRow(row: NewRow, event: NewRowEvent): { row: NewRow; create?: string } {
  switch (event.type) {
    case "open":
      return { row: row.mode === "idle" ? { mode: "typing", text: "", hint: null } : row };
    case "type":
      return { row: row.mode === "typing" ? { mode: "typing", text: event.text, hint: null } : row };
    case "submit": {
      if (row.mode !== "typing") return { row };
      const name = row.text.trim();
      return name === "" ? { row: { ...row, hint: EMPTY_NAME_HINT } } : { row: IDLE, create: name };
    }
    case "cancel":
    case "away":
      return { row: IDLE };
  }
}
