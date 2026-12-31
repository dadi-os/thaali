import { describe, expect, it, vi } from "vitest";

const fetched = vi.fn();
vi.mock("../../../shared/desktop/http", () => ({ getJson: (...a: unknown[]) => fetched(...a) }));

import { fixtureTab } from "../../../dev/fixtures/web";
import { fetchSuggestions, parseSuggestions, searchUrl, suggestionList, SUGGEST_URL } from "./suggest";

describe("address suggestions", () => {
  it("reads the endpoint's answer and ignores anything else", () => {
    expect(parseSuggestions(["rice", ["rice cooker", "rice recipe", 3, ""]])).toEqual(["rice cooker", "rice recipe"]);
    expect(parseSuggestions({ no: 1 })).toEqual([]);
    expect(parseSuggestions(["q"])).toEqual([]);
  });

  it("asks the public endpoint with the text encoded, and treats a failure as nothing", async () => {
    fetched.mockResolvedValueOnce(["a b", ["a bc"]]);
    expect(await fetchSuggestions("a b")).toEqual(["a bc"]);
    expect(fetched.mock.calls[0]![0]).toBe(`${SUGGEST_URL}a%20b`);
    fetched.mockRejectedValueOnce(new Error("offline"));
    expect(await fetchSuggestions("x")).toEqual([]);
    fetched.mockResolvedValueOnce(null);
    expect(await fetchSuggestions("x")).toEqual([]);
  });

  it("lists matching tabs (pinned first) before suggestions, never the current tab or the typed text", () => {
    const tabs = [fixtureTab("a", "w", 0, false, "Rice recipes", "https://food.example/rice"), fixtureTab("b", "w", 1, true, "Rice board", "https://board.example/"), fixtureTab("me", "w", 2, false, "Rice here", "https://x.example/")];
    const list = suggestionList("rice", tabs, "me", ["rice", "rice cooker"]);
    expect(list.map((s) => (s.kind === "tab" ? `tab:${s.tab}` : `search:${s.text}`))).toEqual(["tab:b", "tab:a", "search:rice cooker"]);
  });

  it("sends a chosen suggestion to the engine's results", () => {
    expect(searchUrl("rice cooker", "google")).toBe("https://www.google.com/search?q=rice%20cooker");
  });
});
