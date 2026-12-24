import { describe, expect, it } from "vitest";
import { agentHref, parseAgentHref } from "./agentLink";

describe("agent links", () => {
  it("round-trips an id, encoding what a link target cannot carry", () => {
    expect(agentHref("finance-specialist")).toBe("agent://finance-specialist");
    expect(agentHref("agent-é")).toBe("agent://agent-%C3%A9");
    expect(parseAgentHref(agentHref("agent-é"))).toBe("agent-é");
    expect(parseAgentHref("agent://finance-specialist")).toBe("finance-specialist");
  });

  it("reads nothing from another scheme, an empty id, a path or a broken escape", () => {
    for (const href of ["tab://x", "file:///a", "agent://", "agent://a/b", "agent://a?b", "agent://%E0%A4%A", "https://agent://x"]) {
      expect(parseAgentHref(href)).toBeNull();
    }
  });
});
