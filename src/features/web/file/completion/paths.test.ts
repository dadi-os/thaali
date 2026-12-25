import { describe, expect, it } from "vitest";
import type { NasFileEntry } from "../../../../types/nas";
import { folderOf, pathBefore, pathOptions } from "./paths";

const entry = (name: string, kind: "file" | "folder"): NasFileEntry => ({ name, path: `/var/home/ankur/${name}`, kind, size: 0, modified: "", media_type: "" });

describe("pathBefore", () => {
  it("finds a relative path being typed inside a string or import", () => {
    expect(pathBefore(`import { x } from "./comp`, false)).toEqual({ from: 21, folder: "./", partial: "comp" });
    expect(pathBefore(`const a = require('../lib/ut`, false)).toEqual({ from: 26, folder: "../lib/", partial: "ut" });
    expect(pathBefore("open(`/var/home/ankur/", false)).toEqual({ from: 22, folder: "/var/home/ankur/", partial: "" });
  });

  it("ignores strings that are not paths, and code outside strings", () => {
    expect(pathBefore(`import react from "react`, false)).toBeNull();
    expect(pathBefore("const x = ./foo", false)).toBeNull();
    expect(pathBefore(`say("hello world`, false)).toBeNull();
  });

  it("reads the target of a Markdown link with any start", () => {
    expect(pathBefore("see [notes](notes/ide", true)).toEqual({ from: 18, folder: "notes/", partial: "ide" });
    expect(pathBefore("see [notes](", true)).toEqual({ from: 12, folder: "", partial: "" });
    expect(pathBefore("see [notes](a.md) and ", true)).toBeNull();
  });
});

describe("folderOf", () => {
  const file = "/var/home/ankur/projects/app/src/main.ts";
  it("resolves from the file's folder, the box home, and up", () => {
    expect(folderOf(file, "./")).toBe("/var/home/ankur/projects/app/src");
    expect(folderOf(file, "../lib/")).toBe("/var/home/ankur/projects/app/lib");
    expect(folderOf(file, "/projects/")).toBe("/var/home/ankur/projects");
    expect(folderOf(file, "~/Inbox/")).toBe("/var/home/ankur/Inbox");
    expect(folderOf(file, "")).toBe("/var/home/ankur/projects/app/src");
  });

  it("refuses to climb out of the box", () => {
    expect(folderOf("/var/home/ankur/a.md", "../../")).toBeNull();
    expect(folderOf("/var/home/ankur/a.md", "/../x/")).toBeNull();
  });
});

describe("pathOptions", () => {
  const entries = [entry("src", "folder"), entry("main.ts", "file"), entry(".env", "file")];
  it("marks folders with a slash, ranks them first and hides dotfiles until a dot is typed", () => {
    const options = pathOptions(entries, "");
    expect(options.map((option) => option.label)).toEqual(["src/", "main.ts"]);
    expect(options[0]!.boost!).toBeGreaterThan(options[1]!.boost!);
    expect(pathOptions(entries, ".").map((option) => option.label)).toContain(".env");
  });
});
