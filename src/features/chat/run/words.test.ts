import { describe, expect, it } from "vitest";
import { callTarget, prettyJson, rawContent } from "./words";

describe("callTarget", () => {
  it("prefers the keys that name a target and cuts long text", () => {
    expect(callTarget({ id: "task/browser/4fa9b970", message: "Read only..." })).toBe("task/browser/4fa9b970");
    expect(callTarget({ path: "~/finance/budget.md", content: "x" })).toBe("~/finance/budget.md");
    expect(callTarget({ instruction: "x".repeat(200) })).toHaveLength(72);
  });

  it("falls to the first text value, and is empty when there is none", () => {
    expect(callTarget({ flag: true, other: "hello" })).toBe("hello");
    expect(callTarget({})).toBe("");
    expect(callTarget(null)).toBe("");
  });
});

describe("tool text", () => {
  it("indents JSON and leaves other text and unfinished JSON as received", () => {
    expect(prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyJson("plain")).toBe("plain");
    expect(prettyJson('{"a":')).toBe('{"a":');
    expect(prettyJson({ b: 2 })).toBe('{\n  "b": 2\n}');
  });

  it("reads a raw row's content, or the whole payload when it has no text", () => {
    expect(rawContent({ payload: { content: "full text" } })).toBe("full text");
    expect(rawContent({ payload: { name: "x" } })).toBe('{\n  "name": "x"\n}');
  });
});
