import { describe, expect, it } from "vitest";
import { ancestorsOf, BOX_HOME, fileHref, fileMarkdownLink, lineAnchor, parentPath, parseFileHref, parseLineAnchor } from "./fileLink";

describe("box links", () => {
  it("round-trips paths with spaces, parentheses and other characters that need encoding", () => {
    for (const path of [`${BOX_HOME}/msu/hw3.pdf`, `${BOX_HOME}/Inbox/2026-11/my notes (2).md`, `${BOX_HOME}/a b/c&d/é #1.txt`]) {
      const href = fileHref(path, false);
      expect(href).not.toMatch(/[ ()]/);
      expect(parseFileHref(href)).toEqual({ path, folder: false });
    }
  });

  it("marks a folder with a trailing slash that parses back as a folder", () => {
    const href = fileHref(`${BOX_HOME}/msu/semester 5`, true);
    expect(href.endsWith("/")).toBe(true);
    expect(parseFileHref(href)).toEqual({ path: `${BOX_HOME}/msu/semester 5`, folder: true });
  });

  it("writes the scheme with an empty host so the path stays absolute", () => {
    expect(fileHref(`${BOX_HOME}/x.md`, false)).toBe("file:///var/home/ankur/x.md");
  });

  it("refuses anything that is not an absolute box path or that climbs out of it", () => {
    expect(parseFileHref("https://example.com/a")).toBeNull();
    expect(parseFileHref("file://relative/path")).toBeNull();
    expect(parseFileHref("file:///var/home/ankur/../../etc/passwd")).toBeNull();
    expect(parseFileHref("file:///var/home/ankur/%2E%2E/x")).toBeNull();
    expect(parseFileHref("file:///bad%zzescape")).toBeNull();
  });

  it("finds the folder above a path and every folder down to it", () => {
    expect(parentPath(`${BOX_HOME}/msu/a.md`)).toBe(`${BOX_HOME}/msu`);
    expect(parentPath(BOX_HOME)).toBe(BOX_HOME);
    expect(ancestorsOf(`${BOX_HOME}/msu/semester-5/a.md`)).toEqual([BOX_HOME, `${BOX_HOME}/msu`, `${BOX_HOME}/msu/semester-5`]);
  });
});

describe("line anchors", () => {
  it("writes one line as #L40 and a range as #L40-L52", () => {
    expect(lineAnchor({ from: 40, to: 40 })).toBe("#L40");
    expect(lineAnchor({ from: 40, to: 52 })).toBe("#L40-L52");
  });

  it("reads them back, putting a backwards range in order and refusing anything else", () => {
    expect(parseLineAnchor("L40")).toEqual({ from: 40, to: 40 });
    expect(parseLineAnchor("L52-L40")).toEqual({ from: 40, to: 52 });
    for (const anchor of ["", "L0", "L-3", "40", "L40-52", "L4x", "l40", "L40-L"]) {
      expect(parseLineAnchor(anchor)).toBeNull();
    }
  });

  it("carries the range through a file link and its Markdown form", () => {
    const path = `${BOX_HOME}/projects/a b/Card (2).tsx`;
    const href = fileHref(path, false, { from: 40, to: 52 });
    expect(href).toBe("file:///var/home/ankur/projects/a%20b/Card%20%282%29.tsx#L40-L52");
    expect(parseFileHref(href)).toEqual({ path, folder: false, line: { from: 40, to: 52 } });
    expect(fileMarkdownLink(path, false, { from: 7, to: 7 })).toBe("[Card (2).tsx:7](file:///var/home/ankur/projects/a%20b/Card%20%282%29.tsx#L7)");
    expect(fileMarkdownLink(path, false, { from: 40, to: 52 })).toContain("[Card (2).tsx:40-52]");
  });

  it("ignores a bad anchor, and a folder never carries one", () => {
    expect(parseFileHref("file:///var/home/ankur/a.ts#top")).toEqual({ path: "/var/home/ankur/a.ts", folder: false });
    expect(fileHref(`${BOX_HOME}/a`, true, { from: 1, to: 2 })).toBe("file:///var/home/ankur/a/");
    expect(parseFileHref("file:///var/home/ankur/a/#L3")).toEqual({ path: "/var/home/ankur/a", folder: true });
  });
});
