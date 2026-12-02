import { describe, expect, it } from "vitest";
import { callTarget, compactTokens, inputFields, middleCut, prettyJson, rawContent, runSpanWords, runTokens, yieldCalls } from "./words";

describe("callTarget", () => {
  it("prefers the keys that name a target and cuts long text", () => {
    expect(callTarget({ id: "task/browser/4fa9b970", message: "Read only..." })).toBe("task/browser/4fa9b970");
    expect(callTarget({ path: "~/finance/budget.md", content: "x" })).toBe("~/finance/budget.md");
    expect(callTarget({ instruction: "x".repeat(200) })).toHaveLength(72);
  });

  it("cuts in the middle, so a long path keeps its start and its name", () => {
    expect(middleCut("Projects/Marketing Plan/drafts/2026/q4/X Plan.md", 30)).toBe("Projects/Marketi…/q4/X Plan.md");
    expect(middleCut("short", 30)).toBe("short");
  });

  it("lists an input's fields in order, structure as JSON, and gives up on anything but an object", () => {
    expect(inputFields({ path: "a.md", limit: 20, opts: { deep: true } })).toEqual([
      { key: "path", value: "a.md", structured: false },
      { key: "limit", value: "20", structured: false },
      { key: "opts", value: '{\n  "deep": true\n}', structured: true },
    ]);
    expect(inputFields(["a"])).toBeNull();
    expect(inputFields("text")).toBeNull();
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

describe("run words", () => {
  it("says a token count short, rounding to what reads", () => {
    expect(compactTokens(640)).toBe("640");
    expect(compactTokens(2_400)).toBe("2.4k");
    expect(compactTokens(9_000)).toBe("9k");
    expect(compactTokens(24_310)).toBe("24k");
    expect(compactTokens(312_600)).toBe("313k");
    expect(compactTokens(999_600)).toBe("1M");
    expect(compactTokens(1_240_000)).toBe("1.2M");
  });

  it("counts every token the run's calls processed", () => {
    expect(runTokens({ calls: 7, input_tokens: 52, output_tokens: 6200, cache_write: 18_000, cache_read: 240_000 })).toBe(264_252);
  });

  it("says how long a run took in seconds, minutes, then hours and minutes", () => {
    expect(runSpanWords(40_000)).toBe("40s");
    expect(runSpanWords(3 * 60_000)).toBe("3 min");
    expect(runSpanWords(65 * 60_000)).toBe("1 h 5 min");
    expect(runSpanWords(120 * 60_000)).toBe("2 h");
  });
});

describe("yieldCalls", () => {
  it("counts the logged yield calls of a run's turns", () => {
    const usage = { input_tokens: 0, output_tokens: 0, cache_write: 0, cache_read: 0 };
    const call = (name: string, logged: boolean) => ({ id: name, name, input: {}, log_id: logged ? "l" : null, result: logged ? { content: "", is_error: false, truncated: false, chars: 0 } : null });
    expect(
      yieldCalls([
        { ord: 0, at: "2026-12-01T20:00:00Z", type: "turn", usage, thinking: null, text: null, calls: [call("read_file", true), call("yield", true)] },
        { ord: 1, at: "2026-12-01T20:00:01Z", type: "turn", usage, thinking: null, text: null, calls: [call("yield", false)] },
      ]),
    ).toBe(1);
  });
});
