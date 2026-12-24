import { describe, expect, it } from "vitest";
import { BOX_HOME } from "../../../../shared/lib/content/fileLink";
import { Session } from "./session";

const R = `${BOX_HOME}/projects/app`;

describe("Session", () => {
  it("opens the folders to the file it starts on", () => {
    const session = new Session(R, `${R}/src/lib/x.ts`);
    expect([...session.expanded]).toEqual(expect.arrayContaining([`${R}/src`, `${R}/src/lib`]));
  });

  it("walks a trail back and forward, and a new place drops what was ahead", () => {
    const session = new Session(R, `${R}/a`);
    session.show(`${R}/b`);
    session.show(`${R}/c`);
    session.go(-1);
    expect(session.current).toBe(`${R}/b`);
    session.show(`${R}/d`);
    session.go(1);
    expect(session.current).toBe(`${R}/d`);
    session.go(-1);
    session.go(-1);
    expect(session.current).toBe(`${R}/a`);
  });

  it("notifies when the place changes", () => {
    const session = new Session(R, `${R}/a`);
    let calls = 0;
    session.subscribe(() => (calls += 1));
    session.show(`${R}/b`);
    expect(calls).toBeGreaterThan(0);
    expect(session.snapshot()).toBeGreaterThan(0);
  });

  it("carries the end of a line range in the reveal", () => {
    const session = new Session("/r", "/r/a");
    session.show("/r/a", { line: 40, endLine: 52 });
    expect(session.reveal).toMatchObject({ line: 40, endLine: 52 });
    session.show("/r/a", { line: 3 });
    expect(session.reveal?.endLine).toBeUndefined();
  });
});
