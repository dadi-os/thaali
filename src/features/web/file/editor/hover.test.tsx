import { describe, expect, it } from "vitest";
import { hoverable } from "./hover";
import { hoverParts } from "./HoverCard";

describe("a hover's parts", () => {
  it("are its signature, colored by the fence's language, and the words about it, without the rule a server draws between", () => {
    expect(hoverParts("```python\n(function) def add(\n    a: int\n) -> int\n```\n---\nAdds two numbers.", "py")).toEqual([
      { kind: "code", text: "(function) def add(\n    a: int\n) -> int", ext: "py" },
      { kind: "words", text: "Adds two numbers." },
    ]);
  });

  it("take the file's own grammar for a fence that names none, and keep words on either side of a block", () => {
    expect(hoverParts("Deprecated.\n\n```\nfunc F()\n```\n\nUse G.\n\n[pkg.go.dev](https://pkg.go.dev/x)", "go")).toEqual([
      { kind: "words", text: "Deprecated." },
      { kind: "code", text: "func F()", ext: "go" },
      { kind: "words", text: "Use G.\n\n[pkg.go.dev](https://pkg.go.dev/x)" },
    ]);
  });

  it("are words alone when nothing is fenced, and nothing for nothing", () => {
    expect(hoverParts("plain words", "ts")).toEqual([{ kind: "words", text: "plain words" }]);
    expect(hoverParts("```go\n```", "go")).toEqual([]);
  });
});

describe("what can be asked about", () => {
  it("is the kinds of file the box has a language server for", () => {
    expect(["ts", "TSX", "mjs", "py", "go"].every(hoverable)).toBe(true);
    expect(["md", "rs", "json", ""].some(hoverable)).toBe(false);
  });
});
