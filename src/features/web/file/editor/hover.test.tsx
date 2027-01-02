// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { HoverCardView, hoverParts } from "./HoverCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

describe("a hover card's way to the definition", () => {
  const target = (path: string) => ({ path, range: { start: { line: 7, character: 16 }, end: { line: 7, character: 20 } } });
  const drawn = (props: Pick<Parameters<typeof HoverCardView>[0], "path" | "definition" | "trouble" | "onGo">) => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    act(() => root.render(<HoverCardView contents="words" ext="ts" {...props} />));
    return host.querySelector("button");
  };

  it("is a row naming the other file and line, which goes there", () => {
    const onGo = vi.fn();
    const row = drawn({ path: "/home/dadi/app/src/App.tsx", definition: target("/home/dadi/app/src/schedule.ts"), trouble: false, onGo });
    expect(row?.textContent).toBe("Go to definitionschedule.ts:8");
    act(() => row?.click());
    expect(onGo).toHaveBeenCalledWith(target("/home/dadi/app/src/schedule.ts"));
  });

  it("names only the line in the file itself, and is absent when the box named no definition or could not be asked", () => {
    expect(drawn({ path: "/a.ts", definition: target("/a.ts"), trouble: false, onGo: () => undefined })?.textContent).toBe("Go to definitionLine 8");
    expect(drawn({ path: "/a.ts", definition: null, trouble: false, onGo: () => undefined })).toBeNull();
    expect(drawn({ path: "/a.ts", definition: target("/a.ts"), trouble: true, onGo: () => undefined })).toBeNull();
  });
});
