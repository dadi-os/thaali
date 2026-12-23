import { describe, expect, it } from "vitest";
import { webTree } from "../../dev/fixtures/web";
import { AGENT_KEEP_MS, TEMPORARY_KEEP_MS, expiryOf, fillOf, shortAddress, tabCard, workspaceTip } from "./tips";

const tree = webTree("normal");
const tab = (id: string) => tree.tabs.find((t) => t.id === id)!;
const workspace = (id: string) => tree.workspaces.find((w) => w.id === id)!;
const now = Date.now();

describe("tooltip content", () => {
  it("shortens an address to what is read", () => {
    expect(shortAddress("https://www.example.com/")).toBe("example.com");
    expect(shortAddress("https://canvas.example.edu/courses/201?x=1")).toBe("canvas.example.edu/courses/201?x=1");
  });

  it("names the page and its host, and says where a tab of another workspace lives", () => {
    const inbox = tab("t7");
    expect(tabCard(inbox, { now, workspace: workspace("w-personal"), shownWorkspace: "w-personal" })).toMatchObject({ title: "Inbox", host: "mail.example.com/u/0" });
    expect(tabCard(inbox, { now, workspace: workspace("w-personal"), shownWorkspace: "w-personal" }).workspace).toBeUndefined();
    expect(tabCard(inbox, { now, workspace: workspace("w-personal"), shownWorkspace: "w-bio" }).workspace).toBe("Personal");
  });

  it("gives a temporary tab a draining countdown and a pinned tab none", () => {
    expect(tabCard(tab("t4"), { now, workspace: workspace("w-bio"), shownWorkspace: "w-bio" }).expiry).toMatchObject({ kind: "temporary" });
    expect(tabCard(tab("t1"), { now, workspace: workspace("w-bio"), shownWorkspace: "w-bio" })).toMatchObject({ tier: "pinned", expiry: null });
    expect(tabCard(tab("t5"), { now, workspace: workspace("w-bio"), shownWorkspace: "w-bio" }).state).toBe("unloaded");
  });

  it("marks a pinned tab that has left its bookmark with the bookmark", () => {
    const away = { ...tab("t1"), url: "https://elsewhere.example/page", pinned_url: "https://www.canvas.example.edu/courses/201" };
    expect(tabCard(away, { now, workspace: workspace("w-bio"), shownWorkspace: "w-bio" }).pinnedTo).toBe("canvas.example.edu/courses/201");
    expect(tabCard({ ...away, url: away.pinned_url }, { now, workspace: workspace("w-bio"), shownWorkspace: "w-bio" }).pinnedTo).toBeUndefined();
  });

  it("says what a workspace holds without a count on its row", () => {
    expect(workspaceTip(tree, workspace("w-bio"))).toEqual(["Biology 201", "6 tabs", "3 pinned"]);
    expect(workspaceTip(tree, workspace("w-scratch"))).toEqual(["Scratch", "1 tab"]);
  });

  it("says only what an agent workspace holds, with no sentence about taking over", () => {
    expect(workspaceTip(tree, workspace("w-appmgr"))).toEqual(["application-manager", "1 tab"]);
  });

  it("puts an agent tab's owner and helper on its card, and its hour as the bar", () => {
    const working = tabCard(tab("t8"), { now, workspace: workspace("w-appmgr"), shownWorkspace: "w-appmgr" });
    expect(working).toMatchObject({ tier: "agent", owner: "application-manager", expiry: null });
    expect(working.helper).toMatch(/^Fill in the work history/);
    expect(tabCard(tab("t13"), { now, workspace: workspace("w-finance"), shownWorkspace: "w-finance" }).expiry).toMatchObject({ kind: "agent" });
  });
});

describe("expiry bar", () => {
  const base = { ...tab("t4"), pinned: false, created_by: "user", driving: undefined };
  const at = (msLeft: number, extra = {}) => expiryOf({ ...base, expires_at: new Date(now + msLeft).toISOString(), ...extra }, now);
  it("is full just after use and drains to nothing over the keep", () => {
    expect(at(TEMPORARY_KEEP_MS)?.share).toBe(1);
    expect(at(TEMPORARY_KEEP_MS / 2)?.share).toBeCloseTo(0.5);
    expect(at(-5)?.share).toBe(0);
  });
  it("measures an agent's tab against its hour", () => {
    expect(at(AGENT_KEEP_MS / 4, { created_by: "agent:finance" })).toMatchObject({ kind: "agent", share: 0.25 });
  });
  it("has none for a pinned tab or one a helper works in", () => {
    expect(at(1000, { pinned: true })).toBeNull();
    expect(at(1000, { driving: { task: "task/browser/r", since: "2026-12-01T00:00:00Z", instruction: "x" } })).toBeNull();
  });
  it("fills a usage measure against its budget, clamped", () => {
    expect(fillOf(150, 300)).toBe(0.5);
    expect(fillOf(900, 300)).toBe(1);
    expect(fillOf(1, 0)).toBe(0);
  });
});
