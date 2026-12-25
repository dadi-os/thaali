import { describe, expect, it, vi } from "vitest";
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

  it("opens the folder something new is named in, and lets a landed row glow for a moment", () => {
    vi.useFakeTimers();
    const session = new Session(R, `${R}/a`);
    session.name({ kind: "create", folder: `${R}/src`, type: "folder" });
    expect(session.expanded.has(`${R}/src`)).toBe(true);
    session.land(`${R}/src/New folder`);
    expect(session.landed).toBe(`${R}/src/New folder`);
    vi.advanceTimersByTime(2_000);
    expect(session.landed).toBeNull();
    vi.useRealTimers();
  });

  it("names the file on show to the box only once it is open, and never a folder", () => {
    const session = new Session(R, `${R}/a.md`);
    expect(session.viewState()).toMatchObject({ open_files: [], active: undefined });
    session.adopt(`${R}/a.md`, {} as never);
    expect(session.viewState()).toMatchObject({ open_files: [`${R}/a.md`], active: `${R}/a.md` });
    session.show(`${R}/src`);
    expect(session.viewState()).toMatchObject({ open_files: [`${R}/a.md`], active: undefined });
    for (let i = 0; i < 80; i += 1) session.adopt(`${R}/${i}.md`, {} as never);
    session.show(`${R}/a.md`);
    expect(session.viewState().open_files).toHaveLength(50);
    expect(session.viewState().open_files).toContain(`${R}/a.md`);
  });

  it("goes into a folder, which becomes the root, and Back comes out to the tree there was", () => {
    const session = new Session(R, `${R}/a.md`);
    session.enter(`${R}/src`);
    expect([session.root, session.current]).toEqual([`${R}/src`, `${R}/src`]);
    session.show(`${R}/src/x.ts`);
    expect(session.go(-1)).toBe(true);
    expect(session.go(-1)).toBe(true);
    expect([session.root, session.current]).toEqual([R, `${R}/a.md`]);
    expect(session.go(1)).toBe(true);
    expect(session.root).toBe(`${R}/src`);
  });

  it("moves the tree to a place outside it: into a folder, or to the folder that holds a file", () => {
    const session = new Session(`${R}/src`, `${R}/src/x.ts`);
    session.visit({ path: `${R}/docs/guide.md`, folder: false });
    expect(session.root).toBe(`${R}/docs`);
    session.visit({ path: R, folder: true });
    expect([session.root, session.current]).toEqual([R, R]);
    session.visit({ path: `${R}/src`, folder: true });
    expect(session.root).toBe(R);
  });
});
