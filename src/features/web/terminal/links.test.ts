import { describe, expect, it } from "vitest";
import { findLinks } from "./links";

const at = (line: string) => findLinks(line).map((match) => [line.slice(match.start, match.end), match.link]);

describe("findLinks", () => {
  it("finds a page and leaves the sentence's punctuation out", () => {
    expect(at("see https://example.com/a?b=1, then go")).toEqual([["https://example.com/a?b=1", { kind: "web", url: "https://example.com/a?b=1" }]]);
    expect(at("(https://example.com/x)")).toEqual([["https://example.com/x", { kind: "web", url: "https://example.com/x" }]]);
  });

  it("keeps a closing bracket that belongs to the address", () => {
    expect(at("https://en.wikipedia.org/wiki/Foo_(bar)")[0]![0]).toBe("https://en.wikipedia.org/wiki/Foo_(bar)");
  });

  it("opens a path under the box home as a file and drops the line suffix", () => {
    expect(at("error in /var/home/ankur/projects/a.ts:12:3: bad")).toEqual([["/var/home/ankur/projects/a.ts:12:3", { kind: "file", path: "/var/home/ankur/projects/a.ts" }]]);
    expect(at("cd /var/home/ankur/Inbox/")[0]![1]).toEqual({ kind: "file", path: "/var/home/ankur/Inbox" });
  });

  it("does not link a path outside the home, a relative path or a path inside a word", () => {
    expect(at("cat /etc/hosts && ls ./src and a/var/home/ankur/x")).toEqual([]);
  });

  it("reads file:// and tab:// links", () => {
    expect(at("file:///var/home/ankur/a%20b.txt")).toEqual([["file:///var/home/ankur/a%20b.txt", { kind: "file", path: "/var/home/ankur/a b.txt" }]]);
    expect(at("tab://t-f68e203d.")).toEqual([["tab://t-f68e203d", { kind: "tab", id: "t-f68e203d" }]]);
  });

  it("finds several in order", () => {
    expect(findLinks("a https://x.dev b /var/home/ankur/c").map((match) => match.start)).toEqual([2, 18]);
  });
});
