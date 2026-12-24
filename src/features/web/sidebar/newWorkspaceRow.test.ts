import { describe, expect, it } from "vitest";
import { DEFAULT_NAME, IDLE, stepNewRow, type NewRow, type NewRowEvent } from "./newWorkspaceRow";

const run = (events: NewRowEvent[], from: NewRow = IDLE) => events.reduce((state, event) => ({ ...stepNewRow(state.row, event) }), { row: from } as ReturnType<typeof stepNewRow>);
const open: NewRowEvent = { type: "open", id: "pending-1" };

describe("the new workspace card", () => {
  it("opens with the default name to type over and makes the trimmed name on Enter", () => {
    expect(run([open]).row).toEqual({ mode: "naming", id: "pending-1", text: DEFAULT_NAME });
    expect(run([open, { type: "type", text: "  Taxes " }, { type: "submit" }])).toEqual({ row: IDLE, create: { id: "pending-1", name: "Taxes" } });
  });
  it("makes the default name when Enter or leaving finds the field blank or untouched", () => {
    expect(run([open, { type: "type", text: "   " }, { type: "submit" }]).create).toEqual({ id: "pending-1", name: DEFAULT_NAME });
    expect(run([open, { type: "submit" }]).create).toEqual({ id: "pending-1", name: DEFAULT_NAME });
  });
  it("keeps what was typed when focus or a press leaves the card", () => {
    expect(run([open, { type: "type", text: "Taxes" }, { type: "away" }])).toEqual({ row: IDLE, create: { id: "pending-1", name: "Taxes" } });
  });
  it("cancels on Escape alone and makes nothing", () => {
    expect(run([open, { type: "type", text: "half" }, { type: "cancel" }])).toEqual({ row: IDLE, cancelled: true });
  });
  it("ignores everything but opening while at rest, and a second open while naming", () => {
    expect(run([{ type: "type", text: "x" }, { type: "submit" }, { type: "cancel" }, { type: "away" }])).toEqual({ row: IDLE });
    expect(run([open, { type: "open", id: "pending-2" }]).row).toMatchObject({ id: "pending-1" });
  });
});
