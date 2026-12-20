import { describe, expect, it } from "vitest";
import { classifyAddress } from "./address";

describe("classifyAddress", () => {
  const cases: Array<[string, "url" | "search" | null, string?]> = [
    ["", null],
    ["   ", null],
    ["msu", "search", "https://www.google.com/search?q=msu"],
    ["what is x", "search", "https://www.google.com/search?q=what%20is%20x"],
    ["foo.bar baz", "search"],
    ["msu.edu", "url", "https://msu.edu"],
    ["https://msu.edu/a?b=1", "url", "https://msu.edu/a?b=1"],
    ["http://x", "url", "http://x"],
    ["localhost", "url", "http://localhost"],
    ["localhost:3000", "url", "http://localhost:3000"],
    ["localhost:3000/a", "url", "http://localhost:3000/a"],
    ["127.0.0.1:8080", "url", "http://127.0.0.1:8080"],
    ["192.168.1.1", "url", "http://192.168.1.1"],
    ["nas.dadi", "url", "http://nas.dadi"],
    ["hath.dadi/health", "url", "http://hath.dadi/health"],
    ["/Users/ankur/page.html", "url", "file:///Users/ankur/page.html"],
    ["C:\\Users\\a\\p.html", "url", "file:///C:/Users/a/p.html"],
    ["about:blank", "url", "about:blank"],
    ["mailto:a@b.co", "url", "mailto:a@b.co"],
    ["c++ templates", "search"],
    ["1.5", "search"],
  ];
  it.each(cases)("%j", (text, kind, url) => {
    const got = classifyAddress(text);
    expect(got === null ? null : got.kind).toBe(kind);
    if (url !== undefined) {
      expect(got?.url).toBe(url);
    }
  });

  it("sends a search to the chosen engine", () => {
    expect(classifyAddress("cats & dogs", "duckduckgo")?.url).toBe("https://duckduckgo.com/?q=cats%20%26%20dogs");
  });
});

import { nextEditText } from "./address";

describe("address field focus", () => {
  it("opens on the chord and closes on the chord again", () => {
    expect(nextEditText(null, "chord", "https://a.example/")).toBe("https://a.example/");
    expect(nextEditText("https://a.example/", "chord", "https://a.example/")).toBeNull();
    expect(nextEditText("typed", "chord", "https://a.example/")).toBeNull();
  });

  it("returns to the display on a press elsewhere or Escape, discarding what was typed", () => {
    expect(nextEditText("typed", "away", "x")).toBeNull();
    expect(nextEditText("", "away", "x")).toBeNull();
    expect(nextEditText("typed", "escape", "x")).toBeNull();
    expect(nextEditText(null, "away", "x")).toBeNull();
  });
});
