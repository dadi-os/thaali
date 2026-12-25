import { describe, expect, it } from "vitest";
import { finderQuery, rankPlaces } from "./ranking";

const root = "/var/home/ankur/projects/thaali";
const at = (rel: string) => `${root}/${rel}`;
const order = (paths: string[], typed: string, scope = root) => rankPlaces(paths, typed, root, scope).map((found) => found.path.slice(root.length + 1));

describe("finderQuery", () => {
  it("brings the address's own forms down to the part under the root", () => {
    expect(finderQuery(root, "thaali/src/co")).toBe("src/co");
    expect(finderQuery(root, "thaali")).toBe("");
    expect(finderQuery(root, `${root}/src/App`)).toBe("src/App");
    expect(finderQuery(root, "~/projects/thaali/src")).toBe("src");
    expect(finderQuery(root, "card")).toBe("card");
  });
});

describe("rankPlaces", () => {
  it("puts places under the current folder before places outside it, even when those match better", () => {
    const ranked = rankPlaces([at("docs/card.md"), at("src/lib/cards-old.ts")], "card", root, at("src"));
    expect(ranked.map((one) => one.path)).toEqual([at("src/lib/cards-old.ts"), at("docs/card.md")]);
    expect(ranked[0]!.downstream).toBe(true);
  });

  it("ranks a match in the name above one only in the folders above it", () => {
    expect(order([at("card/index.ts"), at("ui/Card.tsx")], "card")).toEqual(["ui/Card.tsx", "card/index.ts"]);
  });

  it("gives a tie to the shorter path", () => {
    expect(order([at("a/b/c/notes.md"), at("a/notes.md")], "notes.md")).toEqual(["a/notes.md", "a/b/c/notes.md"]);
  });

  it("reaches a typed path's place, written as the address reads", () => {
    expect(order([at("scripts/convert.sh"), at("src/components/Card.tsx"), at("src/components")], "thaali/src/co")[0]).toBe("src/components");
  });

  it("keeps the given order (recents first) with nothing typed, and drops what does not match", () => {
    expect(order([at("z.ts"), at("a.ts")], " ")).toEqual(["z.ts", "a.ts"]);
    expect(order([at("z.ts")], "qqq")).toEqual([]);
  });
});
