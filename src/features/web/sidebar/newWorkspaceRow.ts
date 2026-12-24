/** The new workspace's card: nothing at rest, and while a name is chosen the card's id (minted when the plus was pressed, so the card is the workspace the moment it is committed) and its text. */
export type NewRow = { mode: "idle" } | { mode: "naming"; id: string; text: string };

/** What happens to the card: the plus opens it, the text changes, Enter is pressed, Escape is pressed, or focus or a press leaves it. */
export type NewRowEvent = { type: "open"; id: string } | { type: "type"; text: string } | { type: "submit" } | { type: "cancel" } | { type: "away" };

export const IDLE: NewRow = { mode: "idle" };

/** The name a card has when it is opened, selected for typing over, and the one it keeps when it is committed blank. */
export const DEFAULT_NAME = "New workspace";

/**
 * The card's one step: its next state, and the workspace to make when it was committed. Enter and leaving the card both commit what is in the field (blank becomes the default name): a
 * workspace you asked for with the plus is never lost to a stray click, and it can be renamed. Escape alone cancels, and the card goes with nothing made.
 */
export function stepNewRow(row: NewRow, event: NewRowEvent): { row: NewRow; create?: { id: string; name: string }; cancelled?: true } {
  switch (event.type) {
    case "open":
      return { row: row.mode === "idle" ? { mode: "naming", id: event.id, text: DEFAULT_NAME } : row };
    case "type":
      return { row: row.mode === "naming" ? { ...row, text: event.text } : row };
    case "submit":
    case "away":
      return row.mode === "naming" ? { row: IDLE, create: { id: row.id, name: row.text.trim() === "" ? DEFAULT_NAME : row.text.trim() } } : { row };
    case "cancel":
      return row.mode === "naming" ? { row: IDLE, cancelled: true } : { row };
  }
}
