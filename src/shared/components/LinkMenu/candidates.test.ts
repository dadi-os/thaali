import { describe, expect, it } from "vitest";
import { fixtureTab } from "../../../dev/fixtures/web";
import type { AgentRecord } from "../../../types/hath";
import { linkCandidates, type LinkSources } from "./candidates";

const agent = (id: string, name: string, active = true) => ({ id, name, active, description: null }) as AgentRecord;
const page = (id: string, title: string, url: string, last: string) => ({ ...fixtureTab(id, "w", 0, false, title, url), last_used_at: last });
const HOME = "/var/home/ankur";

const sources: LinkSources = {
  agents: [agent("schedule-specialist", "schedule-specialist"), agent("finance-specialist", "finance-specialist"), agent("old-one", "old-one", false)],
  tabs: [
    page("t1", "Course schedule", "https://msu.example/cse-431/schedule", "2026-12-24T08:00:00Z"),
    page("t2", "Linear", "https://linear.app/", "2026-12-24T09:00:00Z"),
    page("blank", "", "about:blank", "2026-12-24T10:00:00Z"),
    { ...page("s1", "Helper", "", "2026-12-24T11:00:00Z"), kind: "session" },
    { ...page("term", "Terminal", "", "2026-12-23T00:00:00Z"), kind: "terminal" },
  ],
  entries: [
    { path: `${HOME}/projects/thaali/src/components/Card.tsx`, is_dir: false },
    { path: `${HOME}/projects/thaali`, is_dir: true },
    { path: `${HOME}/msu/semester-5/cse-431/hw (1).pdf`, is_dir: false },
  ],
};

const keys = (query: string) => linkCandidates(query, sources).map((candidate) => candidate.key);

describe("linkCandidates", () => {
  it("offers a few active agents, open tabs newest first and the newest files before anything is typed", () => {
    expect(keys("")).toEqual(["agent:schedule-specialist", "agent:finance-specialist", "tab:t2", "tab:t1", "tab:term", `path:${HOME}/projects/thaali/src/components/Card.tsx`, `path:${HOME}/projects/thaali`, `path:${HOME}/msu/semester-5/cse-431/hw (1).pdf`]);
  });

  it("never offers a retired agent, a blank page or a helper's session", () => {
    expect(keys("")).not.toContain("agent:old-one");
    expect(keys("old")).toEqual([]);
    expect(keys("")).not.toContain("tab:blank");
    expect(keys("")).not.toContain("tab:s1");
  });

  it("narrows by subsequence across agents, tabs and files, and marks what matched", () => {
    expect(keys("card")).toEqual([`path:${HOME}/projects/thaali/src/components/Card.tsx`]);
    const [first] = linkCandidates("sch", sources);
    expect(first!.key).toBe("agent:schedule-specialist");
    expect(first!.at).toEqual([0, 1, 2]);
    expect(keys("sch")).toContain("tab:t1");
  });

  it("writes a plain Markdown link: agents by id, tabs by id, files and folders by path with a trailing slash for a folder", () => {
    const by = (query: string, key: string) => linkCandidates(query, sources).find((candidate) => candidate.key === key)!.markdown;
    expect(by("fin", "agent:finance-specialist")).toBe("[finance-specialist](agent://finance-specialist)");
    expect(by("linear", "tab:t2")).toBe("[Linear](tab://t2)");
    expect(by("card", `path:${HOME}/projects/thaali/src/components/Card.tsx`)).toBe("[Card.tsx](file:///var/home/ankur/projects/thaali/src/components/Card.tsx)");
    expect(by("thaali", `path:${HOME}/projects/thaali`)).toBe("[thaali](file:///var/home/ankur/projects/thaali/)");
    expect(by("hw", `path:${HOME}/msu/semester-5/cse-431/hw (1).pdf`)).toBe("[hw (1).pdf](file:///var/home/ankur/msu/semester-5/cse-431/hw%20%281%29.pdf)");
  });

  it("offers a pasted web address as a website first, with parentheses kept from ending the link", () => {
    const [site] = linkCandidates("https://example.com/docs(v2)", sources);
    expect(site).toMatchObject({ kind: "website", label: "example.com", markdown: "[example.com](https://example.com/docs%28v2%29)" });
    expect(linkCandidates("example.com", sources)[0]!.markdown).toBe("[example.com](https://example.com)");
    expect(keys("zzqx")).toEqual([]);
  });
});
