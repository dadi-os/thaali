import { describe, expect, it } from "vitest";
import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import { addressOf, boxPath, hereOf, kindNamed, kindsBegun, planFor, takeVerb, tilde, unquote, type Here } from "./grammar";

const here = (kind: Here["kind"], more: Partial<Here> = {}): Here => ({ id: "t", kind, busy: false, mine: true, ...more });

describe("the bar's commands", () => {
  it("sets the kind once the command is followed by a space, and leaves the rest as the text", () => {
    expect(takeVerb(":shell resume")).toEqual({ mode: "shell", rest: "resume" });
    expect(takeVerb(":web can pigs fly")).toEqual({ mode: "web", rest: "can pigs fly" });
    expect(takeVerb(":file ")).toEqual({ mode: "file", rest: "" });
    expect(takeVerb(":shell")).toBeNull();
    expect(takeVerb("resume :shell x")).toBeNull();
  });

  it("answers to every name a kind had before, and to an unambiguous beginning", () => {
    for (const verb of ["term", "sh", "terminal", "shell"]) expect(kindNamed(verb)).toBe("shell");
    for (const verb of ["folder", "dir", "mkdir", "e", "edit", "touch", "file"]) expect(kindNamed(verb)).toBe("file");
    for (const verb of ["web", "page", "browser", "site"]) expect(kindNamed(verb)).toBe("web");
    expect(takeVerb(":sh x")?.mode).toBe("shell");
    expect(takeVerb(":fi x")?.mode).toBe("file");
    expect(takeVerb(":zz x")).toBeNull();
    expect(kindsBegun("")).toEqual(["web", "file", "shell"]);
    expect(kindsBegun("s")).toEqual(["shell"]);
  });
});

describe("paths as he types them", () => {
  it("reads ~, a path under the home and a pasted shell path as one place in the box", () => {
    expect(boxPath("~")).toBe(BOX_HOME);
    expect(boxPath("~/Projects/lumen")).toBe(`${BOX_HOME}/Projects/lumen`);
    expect(boxPath(`${BOX_HOME}/Inbox`)).toBe(`${BOX_HOME}/Inbox`);
    expect(boxPath("/Inbox")).toBe(`${BOX_HOME}/Inbox`);
    expect(boxPath("resume")).toBeNull();
    expect(unquote("'~/School/Semester 5'")).toBe("~/School/Semester 5");
    expect(unquote("~/School/Semester\\ 5/BIO\\ 210")).toBe("~/School/Semester 5/BIO 210");
    expect(boxPath('"~/School/Semester 5"')).toBe(`${BOX_HOME}/School/Semester 5`);
    expect(tilde(`${BOX_HOME}/Projects`)).toBe("~/Projects");
    expect(tilde(BOX_HOME)).toBe("~");
  });
});

describe("what a tab's bar holds when pressed", () => {
  it("is the page's address, the file's path (a folder's ends in a slash), the shell's whole folder", () => {
    expect(addressOf({ kind: "web", url: "https://docs.fernway.example/guide" })).toBe("https://docs.fernway.example/guide");
    expect(addressOf({ kind: "web", url: "about:blank" })).toBe("");
    expect(addressOf({ kind: "terminal", url: "", terminal: { alive: true, busy: false, cwd: `${BOX_HOME}/Projects/tidepool` } })).toBe("~/Projects/tidepool");
    expect(addressOf({ kind: "file", url: "", path: `file://${BOX_HOME}/Projects/lumen/src/App.tsx` })).toBe("~/Projects/lumen/src/App.tsx");
    expect(addressOf({ kind: "file", url: "", path: `file://${BOX_HOME}/Projects/lumen/` })).toBe("~/Projects/lumen/");
  });
});

describe("replace or beside", () => {
  it("lets a new tab become anything", () => {
    for (const kind of ["web", "file", "shell"] as const) expect(planFor(kind, here("new"))).toBe("become");
  });

  it("changes the same kind in place, and opens any other kind beside", () => {
    expect(planFor("web", here("web"))).toBe("inplace");
    expect(planFor("file", here("file"))).toBe("inplace");
    expect(planFor("web", here("shell"))).toBe("beside");
    expect(planFor("shell", here("web"))).toBe("beside");
    expect(planFor("file", here("other"))).toBe("beside");
  });

  it("sends cd to a shell at its prompt, and never types into one that is running something", () => {
    expect(planFor("shell", here("shell"))).toBe("cd");
    expect(planFor("shell", here("shell", { busy: true }))).toBe("beside-busy");
  });

  it("only ever opens beside an agent's tab", () => {
    expect(planFor("shell", here("shell", { mine: false }))).toBe("beside");
    expect(planFor("web", here("new", { mine: false }))).toBe("beside");
  });

  it("reads a tab as the bar's kind", () => {
    expect(hereOf({ id: "a", kind: "terminal", where: "box", state: "live", terminal: { alive: true, busy: true } }, true)).toEqual({ id: "a", kind: "shell", busy: true, mine: true });
    expect(hereOf({ id: "a", kind: "session", where: "box", state: "live" }, false).kind).toBe("other");
    expect(hereOf({ id: "a", kind: "new", where: "box", state: "frozen" }, true).kind).toBe("new");
  });
});
