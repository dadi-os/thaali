import { describe, expect, it } from "vitest";
import { EMPTY_NAME_HINT, IDLE, stepNewRow, type NewRow, type NewRowEvent } from "./newWorkspaceRow";

const run = (events: NewRowEvent[], from: NewRow = IDLE) => events.reduce((state, event) => ({ ...stepNewRow(state.row, event) }), { row: from } as { row: NewRow; create?: string });

describe("the new workspace row", () => {
  it("opens into an empty field and creates the trimmed name on Enter", () => {
    expect(run([{ type: "open" }]).row).toEqual({ mode: "typing", text: "", hint: null });
    expect(run([{ type: "open" }, { type: "type", text: "  Taxes " }, { type: "submit" }])).toEqual({ row: IDLE, create: "Taxes" });
  });
  it("refuses an empty or blank name with a hint and stays open, and typing clears the hint", () => {
    const refused = run([{ type: "open" }, { type: "type", text: "   " }, { type: "submit" }]);
    expect(refused).toEqual({ row: { mode: "typing", text: "   ", hint: EMPTY_NAME_HINT } });
    expect(stepNewRow(refused.row, { type: "type", text: "a" }).row).toEqual({ mode: "typing", text: "a", hint: null });
  });
  it("cancels on Escape and on leaving, with or without text, and never creates", () => {
    for (const leave of ["cancel", "away"] as const) {
      expect(run([{ type: "open" }, { type: "type", text: "half" }, { type: leave }])).toEqual({ row: IDLE });
      expect(run([{ type: "open" }, { type: leave }])).toEqual({ row: IDLE });
    }
  });
  it("ignores typing and Enter while at rest", () => {
    expect(run([{ type: "type", text: "x" }, { type: "submit" }])).toEqual({ row: IDLE });
  });
});
