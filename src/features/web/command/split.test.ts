import { describe, expect, it } from "vitest";
import { takeSplit } from "./grammar";

const aliases = [
  ["split", null],
  ["sp", null],
  ["beside", null],
  ["left", "left"],
  ["right", "right"],
  ["up", "up"],
  ["down", "down"],
] as const;

describe("takeSplit", () => {
  it.each(aliases)("reads :%s once a space follows it", (verb, side) => {
    expect(takeSplit(`:${verb} `)).toEqual({ side, rest: "" });
    expect(takeSplit(`:${verb} :shell ~/x`)).toEqual({ side, rest: ":shell ~/x" });
    expect(takeSplit(`:${verb}`)).toBeNull();
  });

  it("reads the command in any case", () => {
    expect(takeSplit(":SPLIT notes")).toEqual({ side: null, rest: "notes" });
  });

  it("does not match a prefix or a longer word", () => {
    expect([":spl ", ":splitx ", ":lef ", ":downs "].map(takeSplit)).toEqual([null, null, null, null]);
  });

  it("is only a command at the start of the field", () => {
    expect(takeSplit("a :split b")).toBeNull();
    expect(takeSplit(" :split b")).toBeNull();
    expect(takeSplit(":shell ~/x")).toBeNull();
  });
});
