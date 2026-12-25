import { describe, expect, it } from "vitest";
import { taskActions } from "./actions";

describe("helper task actions", () => {
  it("offers Copy task id only; a click on the row opens the live view", () => {
    expect(taskActions("task/browser/3f2a91").map((row) => (row === "separator" ? row : row.label))).toEqual(["Copy task id"]);
  });
});
