import { describe, expect, it } from "vitest";
import { webTree } from "../../../dev/fixtures/web";
import { AGENT_KEEP_MS, TEMPORARY_KEEP_MS, expiryOf, shortAddress, tabCard, workspaceTip } from "./tips";

const tree = webTree("normal");
const tab = (id: string) => tree.tabs.find((t) => t.id === id)!;
const workspace = (id: string) => tree.workspaces.find((w) => w.id === id)!;
const now = Date.now();

describe("tooltip content", () => {
  it("shortens an address to what is read", () => {
    expect(shortAddress("https://www.example.com/")).toBe("example.com");
    expect(shortAddress("https://canvas.example.edu/courses/201?x=1")).toBe("canvas.example.edu/courses/201?x=1");
  });

  const lines = (t: ReturnType<typeof tab>) => tabCard(t, { now }).lines.map((l) => `${l.label}: ${l.value}`);
  const base = { ...tab("t4"), pinned: false, pinned_url: undefined, created_by: "user", driving: undefined, state: "live" as const, where: "box" as const, last_used_at: new Date(now - 5 * 60_000).toISOString(), expires_at: new Date(now + 18 * 3_600_000).toISOString() };

  it("names the page and its host", () => {
    expect(tabCard(tab("t7"), { now })).toMatchObject({ title: "mail.example.com", host: "mail.example.com/u/0" });
    expect(lines(tab("t7"))[0]).toBe("Page: Inbox");
  });

  it("says a terminal is loaded or unloaded, and what a loaded one is running", () => {
    const shell = { ...base, kind: "terminal" as const, title: "", terminal: { alive: true, busy: false, cwd: "/var/home/ankur" } };
    expect(lines(shell)).toContain("State: Loaded");
    expect(lines({ ...shell, terminal: { ...shell.terminal, busy: true, command: "npm run dev" } })).toEqual(expect.arrayContaining(["State: Loaded", "Running: npm run dev"]));
    const unloaded = lines({ ...shell, state: "gone", terminal: { alive: false, busy: false } });
    expect(unloaded).toContain("State: Unloaded");
    expect(unloaded.some((line) => line.startsWith("Running"))).toBe(false);
  });

  it("follows the rule table: state, then what keeps or closes it, then home, then when", () => {
    expect(lines(base)).toEqual(["Page: Lab 4 handout (PDF)", "State: Loaded", "Deletes: in 18 h", "Last used: 5 min ago"]);
    expect(lines({ ...base, state: "frozen" })[1]).toBe("State: Unloaded");
    expect(lines({ ...base, state: "crashed" })[1]).toBe("State: Crashed");
    expect(lines({ ...base, state: "waking" })[1]).toBe("State: Waking up");
    expect(lines({ ...base, expires_at: undefined })).toEqual(["Page: Lab 4 handout (PDF)", "State: Loaded", "Last used: 5 min ago"]);
    expect(lines({ ...base, expires_at: new Date(now - 1).toISOString() })[2]).toBe("Deletes: now");
  });

  it("says Pinned, with its bookmark only when the tab has left it", () => {
    const pinned = { ...base, pinned: true, url: "https://www.canvas.example.edu/courses/201", pinned_url: "https://www.canvas.example.edu/courses/201" };
    expect(lines(pinned)).toEqual(["Page: Lab 4 handout (PDF)", "State: Loaded", "Pinned: Stays open", "Last used: 5 min ago"]);
    expect(lines({ ...pinned, url: "https://elsewhere.example/page" })).toContain("Home: canvas.example.edu/courses/201");
  });

  it("says an agent's tab closes an hour after use, and that a helper is working while one is", () => {
    const agent = { ...base, created_by: "agent:finance", expires_at: new Date(now + 90 * 60_000).toISOString() };
    expect(lines(agent)[2]).toBe("Deletes: in 1 h 30 min");
    expect(lines({ ...agent, driving: { task: "task/browser/r", since: "2026-12-01T00:00:00Z", instruction: "x" } })[2]).toBe("Helper: Working");
  });

  it("says Last opened for a tab the engine opened here, and never memory or processor", () => {
    const local = { ...base, where: "local" as const, last_opened_at: new Date(now - 2 * 60_000).toISOString() };
    expect(lines(local).pop()).toBe("Last opened: 2 min ago");
    expect(JSON.stringify(tabCard(local, { now }))).not.toMatch(/memory|processor|cpu/i);
  });

  it("says what a workspace holds without a count on its row", () => {
    expect(workspaceTip(tree, workspace("w-bio"))).toEqual(["School", "6 tabs", "3 pinned"]);
    expect(workspaceTip(tree, workspace("w-scratch"))).toEqual(["Scratch", "1 tab"]);
  });

  it("says only what an agent workspace holds, with no sentence about taking over", () => {
    expect(workspaceTip(tree, workspace("w-appmgr"))).toEqual(["application-manager", "1 tab"]);
  });
});

describe("expiry", () => {
  const base = { ...tab("t4"), pinned: false, created_by: "user", driving: undefined };
  const at = (msLeft: number, extra = {}) => expiryOf({ ...base, expires_at: new Date(now + msLeft).toISOString(), ...extra }, now);
  it("counts what is left, down to nothing", () => {
    expect(at(TEMPORARY_KEEP_MS)).toMatchObject({ kind: "temporary", left: TEMPORARY_KEEP_MS });
    expect(at(-5)?.left).toBe(0);
    expect(at(AGENT_KEEP_MS / 4, { created_by: "agent:finance" })).toMatchObject({ kind: "agent", left: AGENT_KEEP_MS / 4 });
  });
  it("has none for a pinned tab or one a helper works in", () => {
    expect(at(1000, { pinned: true })).toBeNull();
    expect(at(1000, { driving: { task: "task/browser/r", since: "2026-12-01T00:00:00Z", instruction: "x" } })).toBeNull();
  });
});
