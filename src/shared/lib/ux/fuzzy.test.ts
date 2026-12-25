import { describe, expect, it } from "vitest";
import { matchName } from "./fuzzy";

const rank = (typed: string, name: string, where?: string) => matchName(typed, name, where)?.rank ?? null;

describe("matchName", () => {
  it("ranks the whole name, its start, a word in it, a run in it, then its letters or its place", () => {
    expect(["Resume", "resume.pdf", "Resume-2026", "old resume", "presumed.md", "rxesxume"].map((name) => rank("resume", name))).toEqual([0, 0, 1, 2, 3, 4]);
    expect(rank("resume", "notes.md", "~/Documents/Resume")).toBe(4);
  });

  it("needs every word, in the name or where it lives, and marks those in the name", () => {
    expect(matchName("resume tracker", "TRACKER.md", "~/Documents/Resume")).toEqual({ rank: 4, at: [0, 1, 2, 3, 4, 5, 6] });
    expect(rank("resume zebra", "TRACKER.md", "~/Documents/Resume")).toBeNull();
  });

  it("reads a path by its last part, and a leading slash or ~ as nothing", () => {
    expect(rank("/resume", "Resume/", "~/Documents")).toBe(0);
    expect(rank("~/doc/res", "Resume/", "~/Documents")).toBe(1);
  });

  it("allows letters in a short stretch, never a scatter, and marks a word's start before a run inside another", () => {
    expect(matchName("crd", "Card.tsx")?.at).toEqual([0, 2, 3]);
    expect(rank("term", "the semester plan of record")).toBeNull();
    expect(matchName("car", "scar car")?.at).toEqual([5, 6, 7]);
    expect(rank("  ", "anything")).toBeNull();
  });
});
