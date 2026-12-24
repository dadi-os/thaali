import { describe, expect, it } from "vitest";
import { LATEX_COMMANDS, LATEX_ENVIRONMENTS } from "./commands";

describe("LaTeX commands", () => {
  it("are all backslash commands with no duplicates", () => {
    const labels = [...LATEX_COMMANDS, ...LATEX_ENVIRONMENTS].map((option) => option.label);
    expect(labels.every((label) => label.startsWith("\\"))).toBe(true);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("close an environment with its own end", () => {
    const itemize = LATEX_ENVIRONMENTS.find((option) => option.label === "\\begin{itemize}")!;
    expect(itemize.apply).toBe("\\begin{itemize}\n\t\n\\end{itemize}");
  });
});
