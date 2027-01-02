import { describe, expect, it, vi } from "vitest";
import { BOX_HOME } from "../../../../shared/lib/content/fileLink";
import { openDoc } from "../doc";
import { Session } from "./session";

const R = `${BOX_HOME}/projects/app`;

describe("Session", () => {
  it("opens the folders to the file it starts on", () => {
    const session = new Session(R, `${R}/src/lib/x.ts`);
    expect([...session.expanded]).toEqual(expect.arrayContaining([`${R}/src`, `${R}/src/lib`]));
  });

  it("shows every file as its text until it is turned over, file by file, and tells its listeners only of a change", () => {
    const session = new Session(R, `${R}/notes.md`);
    const heard = vi.fn();
    session.subscribe(heard);
    expect(session.viewOf(`${R}/notes.md`)).toBe("edit");
    session.setView(`${R}/notes.md`, "view");
    session.setView(`${R}/notes.md`, "view");
    expect(heard).toHaveBeenCalledTimes(1);
    expect([session.viewOf(`${R}/notes.md`), session.viewOf(`${R}/other.md`)]).toEqual(["view", "edit"]);
  });

  it("keeps a file's view through a rename and drops it with the file", () => {
    const session = new Session(R, `${R}/notes.md`);
    session.setView(`${R}/notes.md`, "view");
    session.moved(`${R}/notes.md`, `${R}/plan.md`);
    expect([session.viewOf(`${R}/notes.md`), session.viewOf(`${R}/plan.md`)]).toEqual(["edit", "view"]);
    session.forget(`${R}/plan.md`);
    expect(session.viewOf(`${R}/plan.md`)).toBe("edit");
  });

  it("walks a trail back and forward, and a new place drops what was ahead", () => {
    const session = new Session(R, `${R}/a`);
    session.look(`${R}/b`);
    session.look(`${R}/c`);
    session.go(-1);
    expect(session.current).toBe(`${R}/b`);
    session.look(`${R}/d`);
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
    session.look(`${R}/b`);
    expect(calls).toBeGreaterThan(0);
    expect(session.snapshot()).toBeGreaterThan(0);
  });

  it("carries the end of a line range in the reveal", () => {
    const session = new Session("/r", "/r/a");
    session.look("/r/a", { line: 40, endLine: 52 });
    expect(session.reveal).toMatchObject({ line: 40, endLine: 52 });
    session.look("/r/a", { line: 3 });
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
    session.look(`${R}/src`);
    expect(session.viewState()).toMatchObject({ open_files: [`${R}/a.md`], active: undefined });
    for (let i = 0; i < 80; i += 1) session.adopt(`${R}/${i}.md`, {} as never);
    session.look(`${R}/a.md`);
    expect(session.viewState().open_files).toHaveLength(50);
    expect(session.viewState().open_files).toContain(`${R}/a.md`);
  });

  it("keeps a saved document when the read it was opened from is offered again, and takes a newer read", () => {
    const session = new Session(R, `${R}/a.md`);
    const read = { text: "one", etag: "1" };
    session.adopt(`${R}/a.md`, openDoc(read));
    session.send(`${R}/a.md`, { type: "edited", dirty: true });
    session.send(`${R}/a.md`, { type: "saved", version: { text: "two", etag: "2" } });
    // Every render offers the first read again: the document stays at what was saved, so nothing follows the disk back over the buffer.
    expect(session.adopt(`${R}/a.md`, openDoc(read)).base.etag).toBe("2");
    expect(session.adopt(`${R}/a.md`, openDoc({ text: "three", etag: "3" })).base.etag).toBe("3");
  });

  it("moves with the tree: a folder becomes the root and the place, a file becomes the place, and the stage follows both", () => {
    const session = new Session(R, R);
    session.choose(`${R}/src/x.ts`);
    expect([session.root, session.place, session.current, session.selected]).toEqual([R, `${R}/src/x.ts`, `${R}/src/x.ts`, `${R}/src/x.ts`]);
    session.enter(`${R}/src`);
    expect([session.root, session.place, session.current]).toEqual([`${R}/src`, `${R}/src`, `${R}/src`]);
    session.enter(session.above!);
    expect([session.root, session.place, session.current]).toEqual([R, R, R]);
  });

  it("looks around on the stage without moving the tab or its tree", () => {
    const session = new Session(R, R);
    const open = [...session.expanded];
    session.look(`${R}/src`);
    session.look(`${R}/src/lib/deep`);
    session.look(`${R}/src/lib/deep/x.ts`);
    expect([session.root, session.place, session.selected, [...session.expanded]]).toEqual([R, R, R, open]);
    expect(session.current).toBe(`${R}/src/lib/deep/x.ts`);
    session.enter(R);
    expect(session.current).toBe(R);
  });

  it("selects a row without moving anything", () => {
    const session = new Session(R, R);
    session.select(`${R}/a.md`);
    expect([session.place, session.current, session.canBack]).toEqual([R, R, false]);
  });

  it("steps back through moves and looks, bringing the tree back with them", () => {
    const session = new Session(R, `${R}/a.md`);
    session.enter(`${R}/src`);
    session.look(`${R}/src/x.ts`);
    session.go(-1);
    expect([session.place, session.current]).toEqual([`${R}/src`, `${R}/src`]);
    session.go(-1);
    expect([session.root, session.place, session.current]).toEqual([R, `${R}/a.md`, `${R}/a.md`]);
    session.go(1);
    expect([session.root, session.place]).toEqual([`${R}/src`, `${R}/src`]);
  });

  it("goes to what a link names: into a folder, or to a file in the tree that holds it, else in its folder", () => {
    const session = new Session(`${R}/src`, `${R}/src/x.ts`);
    session.visit({ path: `${R}/docs/guide.md`, folder: false });
    expect([session.root, session.place]).toEqual([`${R}/docs`, `${R}/docs/guide.md`]);
    session.visit({ path: R, folder: true });
    session.visit({ path: `${R}/src/lib/y.ts`, folder: false });
    expect(session.root).toBe(R);
    session.visit({ path: `${R}/src/lib/y.ts`, folder: false }, `${R}/src/lib`);
    expect(session.root).toBe(`${R}/src/lib`);
  });

  it("leaves what was removed: the tab only when it was in it, else the stage alone", () => {
    const session = new Session(R, R);
    session.look(`${R}/src/x.ts`);
    session.removed(`${R}/src/x.ts`);
    expect([session.place, session.current]).toEqual([R, `${R}/src`]);
    session.choose(`${R}/a.md`);
    session.removed(`${R}/a.md`);
    expect([session.place, session.current]).toEqual([R, R]);
    session.enter(`${R}/src`);
    session.removed(`${R}/src`);
    expect([session.root, session.place]).toEqual([R, R]);
  });
});
