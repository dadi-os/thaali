import { describe, expect, it } from "vitest";
import { fixtureTab } from "../../../dev/fixtures/web";
import type { AgentRecord } from "../../../types/hath";
import { layOut, linkCandidates, type LinkSources } from "./candidates";

const agent = (id: string, active = true) => ({ id, name: id, active, description: null }) as unknown as AgentRecord;
const page = (id: string, title: string, url: string, last: string) => ({ ...fixtureTab(id, "w", 0, false, title, url), last_used_at: last });
const HOME = "/var/home/ankur";
const CARD = `${HOME}/projects/thaali/src/components/Card.tsx`;

const sources: LinkSources = {
  agents: [agent("schedule-specialist"), agent("finance-specialist"), agent("old-one", false)],
  tabs: [
    page("t1", "Course schedule", "https://msu.example/cse-431/schedule", "2026-12-24T08:00:00Z"),
    page("t2", "Linear", "https://linear.app/", "2026-12-24T09:00:00Z"),
    page("blank", "", "about:blank", "2026-12-24T10:00:00Z"),
    { ...page("n1", "", "", "2026-12-24T12:00:00Z"), kind: "new" },
    { ...page("s1", "Helper", "", "2026-12-24T11:00:00Z"), kind: "session" },
    { ...page("term", "Terminal", "", "2026-12-23T00:00:00Z"), kind: "terminal" },
  ],
  entries: [],
};
const entries = [{ path: CARD, is_dir: false }, { path: `${HOME}/projects/thaali`, is_dir: true }, { path: `${HOME}/msu/hw (1).pdf`, is_dir: false }];
const keys = (query: string, more: Partial<LinkSources> = {}) => linkCandidates(query, { ...sources, ...more }).map((candidate) => candidate.key);

describe("linkCandidates", () => {
  it("lists every active agent, every tab that can be linked newest first, and the files, in groups", () => {
    const agents = Array.from({ length: 14 }, (_, index) => agent(`agent-${index}`));
    const rows = linkCandidates("", { ...sources, agents, entries });
    expect(rows.map((row) => row.group)).toEqual([...agents.map(() => "Agents"), "Tabs", "Tabs", "Tabs", "Files", "Files", "Files"]);
    expect(rows.slice(14, 17).map((row) => row.key)).toEqual(["tab:t2", "tab:t1", "tab:term"]);
  });

  it("never offers a retired agent, a new tab, a blank page or a helper's session", () => {
    for (const key of ["agent:old-one", "tab:n1", "tab:blank", "tab:s1"]) {
      expect(keys("")).not.toContain(key);
    }
    expect(keys("old")).toEqual([]);
  });

  it("lists every match, a matching agent and tab in sight of forty files", () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ path: `${HOME}/schedule-${index}.md`, is_dir: false }));
    const found = keys("sch", { entries: many });
    expect(found).toHaveLength(42);
    expect(found.slice(0, 6)).toEqual(expect.arrayContaining(["agent:schedule-specialist", "tab:t1"]));
  });

  it("marks what matched in the name", () => {
    expect(linkCandidates("sch", sources)[0]).toMatchObject({ key: "agent:schedule-specialist", at: [0, 1, 2] });
  });

  it("writes a plain Markdown link: agents by id, tabs by id, files and folders by path with a trailing slash for a folder", () => {
    const by = (key: string) => linkCandidates("", { ...sources, entries }).find((candidate) => candidate.key === key)!.markdown;
    expect(by("agent:finance-specialist")).toBe("[finance-specialist](agent://finance-specialist)");
    expect(by("tab:t2")).toBe("[Linear](tab://t2)");
    expect(by(`path:${CARD}`)).toBe(`[Card.tsx](file://${CARD})`);
    expect(by(`path:${HOME}/projects/thaali`)).toBe("[thaali](file:///var/home/ankur/projects/thaali/)");
    expect(by(`path:${HOME}/msu/hw (1).pdf`)).toBe("[hw (1).pdf](file:///var/home/ankur/msu/hw%20%281%29.pdf)");
  });

  it("offers a pasted web address as a website first, with parentheses kept from ending the link", () => {
    const [site] = linkCandidates("https://example.com/docs(v2)", sources);
    expect(site).toMatchObject({ label: "example.com", markdown: "[example.com](https://example.com/docs%28v2%29)", open: { kind: "website" } });
    expect(linkCandidates("example.com", sources)[0]!.markdown).toBe("[example.com](https://example.com)");
    expect(keys("zzqx")).toEqual([]);
  });
});

describe("linkCandidates set to a kind", () => {
  it("lists only files and folders for a file, only open pages and a typed address for the web, only open terminals for a shell", () => {
    expect(linkCandidates("", { ...sources, entries }, "file").map((row) => row.group)).toEqual(["Files", "Files", "Files"]);
    expect(linkCandidates("card", { ...sources, entries: [entries[0]!] }, "file").map((row) => row.key)).toEqual([`path:${CARD}`]);
    expect(linkCandidates("", { ...sources, entries }, "web").map((row) => row.key)).toEqual(["tab:t2", "tab:t1"]);
    expect(linkCandidates("example.com", sources, "web").map((row) => row.key)).toEqual(["website:https://example.com"]);
    expect(linkCandidates("", { ...sources, entries }, "shell").map((row) => row.key)).toEqual(["tab:term"]);
    expect(linkCandidates("sch", { ...sources, entries }, "shell")).toEqual([]);
  });
});

describe("layOut", () => {
  it("orders groups by their best row, shares the room among them, and lists what is left after, the endless group last", () => {
    const items = (name: string, count: number) => Array.from({ length: count }, (_, index) => ({ key: `${name}${index}` }));
    const rows = layOut([{ name: "Files", rank: 0, items: items("f", 5), endless: true }, { name: "Tabs", rank: 2, items: items("t", 4) }, { name: "Agents", rank: 1, items: items("a", 1) }], 6);
    expect(rows.map((row) => row.key)).toEqual(["f0", "f1", "f2", "a0", "t0", "t1", "t2", "t3", "f3", "f4"]);
    expect(rows[8]!.group).toBe("More files");
  });
});
